import { z } from "zod";
import { canCreateBrandOrTheme, getUserType, normalizeRole } from "@/lib/auth/roles";
import { clientBrandCreationDecisionV1 } from "@/lib/auth/client-brand-self-service";
import { check, digest, messages, Refusal, type Actor, type Draft, type Grant } from "./contract";
import { studies, studyAccess } from "./studies";
import { surveys } from "./surveys";
import { reads } from "./material";
import { authorizeReview, reviews } from "./reviews";
import { allowedQueryActor, queries } from "./query";
import { insights, enabled as insightsEnabled } from "./insights/tools";
import { editorial } from "./editorial";

const registry = Object.freeze({ ...insights, ...studies, ...queries, ...surveys, ...reads, ...editorial, ...reviews });
type Tool = keyof typeof registry;
const names = Object.keys(registry) as [Tool, ...Tool[]];
const call = z.object({ herramienta: z.enum(names), entrada: z.unknown() }).strict();
const common = { version: z.literal(1), seq: z.number().int().positive(), paso: z.number().int().positive(),
  herramienta: z.enum(names), titulo: z.string() };
export const screenEvent = z.object({ ...common, tipo: z.enum(["step", "form", "sheet"]),
  estado: z.enum(["working", "done", "failed", "paused"]), resultado: z.unknown().optional() }).strict();
type Event = z.infer<typeof screenEvent>;
type Response = { estado: "done"; resultado: unknown; eventos: Event[] };
type Receipt = { link?: string; huella: string; permiso: string; microUsd: 0; result: Response };

export const toolsEnabled = () => typeof window === "undefined" && process.env.NOISIA_AGENT_TOOLS_ENABLED === "true";
export function catalog(actor?: Actor) {
  return toolsEnabled() ? names.filter(n => (!Object.hasOwn(studies,n)||studyAccess(actor,n)) && (n==="estudio.leer" || !Object.hasOwn(insights,n) || insightsEnabled()) && (n !== "consulta.ejecutar" || allowedQueryActor(actor))).map(nombre => {
    const { title, permission, event, writes, entrada, conciso, detallado, costMicroUsd } = registry[nombre];
    return { nombre, title, permission, event, writes, entrada, conciso, detallado, costMicroUsd };
  }) : [];
}
const appActor = async () => (await (await import("@/lib/auth/session")).getAuthenticatedAppUser())?.appUser ?? null;
type Server = { actor?: () => Promise<Actor | null>; access: (actor: Actor, thread: string) => Promise<Grant | null> };

export function authorize(actor: Actor, grant: Grant | null, draft: Draft, tool: Tool): asserts grant is Grant {
  const role = normalizeRole(actor.primaryRole);
  const spec = registry[tool];
  check(actor.status === "active" && role && getUserType(role) === actor.userType && grant &&
    grant.thread === draft.thread && grant.actorId === actor.id && grant.organizationId === draft.organizationId, "sin_acceso");
  if (Object.hasOwn(studies,tool) && !(tool==="estudio.leer" && grant.insight && !grant.study)) check(grant.study && studyAccess(actor,tool),"sin_acceso");
  if (tool === "consulta.ejecutar") check(allowedQueryActor(actor), "sin_acceso");
  if (actor.userType === "client") {
    check(actor.organizationId === draft.organizationId && grant.shared, "sin_acceso");
    if (spec.writes || spec.permission === "material") check(actor.primaryRole === "client_admin", "sin_acceso");
    if (spec.permission === "send") check(clientBrandCreationDecisionV1(actor).allowed, "sin_acceso");
  } else check(canCreateBrandOrTheme(role), "sin_acceso");
  if (spec.writes) check(grant.edit, "sin_acceso");
}

/**
 * One dispatch context, owned by the server. The transport supplies a fresh, actor-specific
 * grant and visible resources inside each turn. No HTTP handler, provider or paid worker is wired.
 * A persistent transport must lock the draft, send and receipt together before leaving simulation.
 */
export function toolConversation(draft: Draft, server: Server) {
  const ledger = new Map<string, Receipt>();
  const sequences = new Map<string, number>();
  let queue = Promise.resolve();
  async function dispatch(eventKey: string, raw: unknown) {
    let failure: ((message: string) => Event[]) | undefined;
    try {
      check(toolsEnabled(), "sin_acceso");
      const actor = await (server.actor ?? appActor)();
      check(actor && actor.status === "active", "sin_acceso");
      const { herramienta, entrada } = call.parse(raw);
      const grant = await server.access(actor, draft.thread);
      authorize(actor, grant, draft, herramienta);
      authorizeReview(actor, grant, draft, herramienta);
      // Ask Noisia already uses this name for the typed report reader.
      // The grant (never a model argument) selects its distinct schema.
      const spec = herramienta==="estudio.leer" && grant.insight && !grant.study
        ? insights["estudio.leer"] : registry[herramienta];
      const parsed = spec.entrada.parse(entrada);
      const insight = Object.hasOwn(insights,herramienta);
      const survey = !insight && herramienta.startsWith("datos.");
      const key = digest([draft.thread, actor.id, z.string().trim().min(1).max(200).parse(eventKey), herramienta]);
      const permiso = digest([actor.id, actor.primaryRole, actor.userType, actor.organizationId, grant.epoch, grant.review?.brand, grant.review?.link, grant.materials.map(m => [m.title, m.version, m.mayQuote]), grant.directory]);
      const query = Object.hasOwn(studies,herramienta) || insight || herramienta === "consulta.ejecutar";
      const huella = digest(survey ? [grant.survey?.workspace, grant.survey?.brand, parsed]
        : query ? [draft.monitoring, grant.query?.workspace, grant.query?.brand, parsed] : parsed);
      const saved = ledger.get(key);
      if (saved) {
        if (herramienta === "brief.compartir_revision") {
          check(grant.review?.mayShare && actor.userType === "noisia_internal" &&
            draft.reviews?.links.some(link => link.hash === saved.link && Number.isFinite(link.expiresAt) && link.expiresAt > Date.now()), "sin_acceso");
        }
        check(saved.permiso === permiso, "sin_acceso");
        check(saved.huella === huella, "revision_cambio");
        // Survey reads must see withdrawals. Writes resume using the scoped durable checkpoints.
        if (!survey && !query) return structuredClone(saved.result);
      }
      const copy = structuredClone(draft);
      const tick = draft.reviews?.tick;
      const revision = draft.revision;
      const seq = sequences.get(permiso) ?? 0;
      const base = { version: 1, herramienta, paso: seq + 1, titulo: spec.title };
      const event = (offset: number, tipo: Event["tipo"], estado: Event["estado"], resultado?: unknown) =>
        screenEvent.parse({ ...base, seq: seq + offset, estado, tipo, resultado });
      const eventos = [event(1, "step", "working")];
      failure = message => {
        sequences.set(permiso, seq + 2);
        return [eventos[0]!, event(2, "step", "failed", { mensaje: message })];
      };
      const { full, short } = await spec.invoke({ actor, grant, draft: copy, client: actor.userType === "client" }, parsed);
      check(revision === draft.revision && tick === draft.reviews?.tick, "revision_cambio");
      if (actor.userType === "client") {
        // The per-tool schemas above already remove metadata. Reject embedded internal references too.
        check(!/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}/iu.test(JSON.stringify(full)), "sin_acceso");
      }
      if (spec.event !== "step") eventos.push(event(2, spec.event, "done", short));
      eventos.push(event(eventos.length + 1, "step", "done", short));
      const result: Response = { estado: "done", resultado: parsed.modo === "conciso" ? short : full, eventos };
      if (spec.writes && !survey) {
        Object.assign(draft, copy);
        if (!copy.submission) delete draft.submission;
      }
      sequences.set(permiso, seq + eventos.length);
      ledger.set(key, { link: herramienta === "brief.compartir_revision" && "enlace" in full ? digest(full.enlace) : undefined, huella, permiso, microUsd: spec.costMicroUsd, result: survey || query ? { estado: "done", resultado: null, eventos: [] } : result });
      return structuredClone(result);
    } catch (error) {
      const code = error instanceof Refusal ? error.code : error instanceof z.ZodError ? "entrada_invalida" : "estado_incierto";
      return { estado: "failed" as const, codigo: code, mensaje: messages[code], eventos: failure?.(messages[code]) ?? [] };
    }
  }
  return {
    // Keys are assigned by the server, outside of model arguments.
    run(eventKey: string, raw: unknown) {
      const pending = queue.then(() => dispatch(eventKey, raw));
      queue = pending.then(() => undefined, () => undefined);
      return pending;
    },
    // Private accounting only. Never passed to the model or serialized into a screen event.
    accounting: () => Array.from(ledger, ([key, { microUsd, huella }]) => ({ key, microUsd, huella }))
  };
}

export const simulatedConversation = toolConversation;

// Server adapter for a link fragment. Resolve the person and grant anew for every render.
// Only this response may feed HTML or hydration. No draft, credentials, evidence or prior messages.
export async function sharedBriefResponse(draft: Draft, server: Server, fragment: string) {
  const reader = simulatedConversation(draft, {
    actor: server.actor,
    async access(actor, thread) {
      const grant = await server.access(actor, thread);
      if (actor.userType !== "client" || !grant?.review || !/^#brief=[\w-]{43}$/u.test(fragment)) return null;
      return { ...grant, review: { ...grant.review, link: fragment } };
    }
  });
  const result = await reader.run("open", { herramienta: "brief.leer", entrada: { encargo: draft.brief, modo: "detallado" } });
  const headers = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };
  if (result.estado === "failed" && result.codigo === "enlace_caducado")
    return Response.json({ error: result.mensaje }, { status: 410, headers });
  return result.estado === "done" ? Response.json(result.resultado, { headers })
    : Response.json({ error: "unavailable" }, { status: 404, headers });
}
