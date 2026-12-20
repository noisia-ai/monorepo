import { blocking, reviewCurrent } from "./reviewer";
import { runStudyDataTool } from "../study-data/run";
import { ledger, type Unit } from "@noisia/db/study-book/composition-units";
import { revisionStore, type Scope } from "@noisia/db/study-book/composition-revisions";
import { studyJournal } from "@noisia/db/study-agent";
import { trackUpload } from "@noisia/db/agent-platform";
import { digest, type Actor } from "../agent-tools/contract";
import { managedTurn, turnReceipt } from "../agent-tools/managed-turn";
import { sessionSpec, managedClient, managedSettings, managedTransport } from "../agent-tools/managed-transport";
import { sandboxPermission } from "../agent-tools/sandbox";
import { datasetSchema } from "../study-spec/dataset";
import { approvalMode, type ApprovalStep, type Rule } from "../study-spec/theme";
import { studyRules } from "../study-style";
import type { StudyDataContext } from "../study-data/scope";
import { composerEnabled, composerTools } from "./catalog";
import { runTool, scope, sources, type Draft } from "./compose";
import { blocked, inspect } from "./gates";
import { visualChecks } from "./render";
import { studyDocumentSchema, type StudyDocument } from "../study-spec/layers";
import type { Pool } from "pg";

type Stage = { name: string; eta: number; prompt: string; approval?: ApprovalStep };
export function sequence(d?: Draft): Stage[] {
  return [
    {
      name: "plan",
      eta: 300,
      prompt: "Consulta estudio.plan, identifica preguntas y pruebas. Guarda el plan.",
      approval: "plan",
    },
    {
      name: "hallazgos",
      eta: 600,
      prompt: "Lee menciones, contrasta motivos en ambas direcciones, guarda hallazgos y las tres frases.",
      approval: "tres_frases",
    },
    { name: "apertura", eta: 420, prompt: "Compón portada, índice, respuestas, vista de conjunto y marco." },
    ...(d?.plan.chapters ?? []).map((c) => ({
      name: "capitulo-" + c.id,
      eta: 480,
      prompt: "Compón sólo el capítulo " + c.id + ". Usa su atributo chapter y sus pruebas.",
    })),
    { name: "cierre", eta: 300, prompt: "Cierra el argumento con decisiones y método." },
    {
      name: "revision",
      eta: 600,
      prompt:
        "Mira cada lámina en print y read. Revisa forma, texto y cifras. Corrige los hallazgos. Las historias vendrán después.",
    },
    {
      name: "lista",
      eta: 180,
      prompt: "Propón la lista de historias desde la página revisada.",
      approval: "historias",
    },
    {
      name: "historias",
      eta: 480,
      prompt: "Guarda las historias aprobadas y mira todas las escenas. Corrige bloqueos.",
    },
    {
      name: "listo",
      eta: 120,
      prompt: "Corre todas las compuertas. Prepara la edición para la persona. No publiques ni compartas.",
    },
  ];
}
export function nextStage(rows: Pick<Unit, "name" | "status">[], d?: Draft) {
  return sequence(d).find((st) => !rows.some((r) => r.name === st.name && r.status === "done"));
}
export function prompts(rules: Rule[]) {
  return rules.filter((r) => r.status === "aprobada" && r.check.kind === "prompt").map((r) => r.text);
}
export function permits(name: string, unit: string) {
  const stage: Record<string, string[]> = {
    "plan.proponer": ["plan"],
    "hallazgos.guardar": ["hallazgos"],
    "pagina.guardar": ["apertura", "capitulo", "cierre", "revision"],
    "historias.lista": ["lista"],
    "historias.guardar": ["historias"],
    "reglas.proponer": [],
    "correccion.anotar": [],
  };
  return (
    !name.startsWith("exploracion.") && (!Object.hasOwn(stage, name) || stage[name]!.includes(unit.split("-")[0]!))
  );
}
export function complete(u: Pick<Unit, "name" | "revision">, revision: number, d?: Draft) {
  if (!d) return false;
  switch (u.name) {
    case "plan":
      return !!d.plan.chapters.length;
    case "hallazgos":
      return !!d.findings;
    case "lista":
      return !!d.story_list;
    case "historias":
      return !!d.stories && !d.stale?.length;
    case "revision":
    case "listo":
      return true;
    default:
      return u.name.startsWith("capitulo-")
        ? d.page.slides.some((s) => s.chapter === u.name.slice(9))
        : revision > u.revision && !!d.page.slides.length;
  }
}
export function context(database: Pool, s: Scope, actor: Actor, locale: Unit["language"]): StudyDataContext {
  if (!s.team || actor.id !== s.actor) throw Error("study_forbidden");
  return {
    actor,
    database,
    locale,
    scope: {
      workspaceId: s.workspace,
      organizationId: s.organization,
      brandId: s.brand,
      studyId: s.study,
      actorId: s.actor,
    },
  };
}
export function tableFiles(rows: { snapshot: unknown }[]) {
  return rows.map(({ snapshot }) => {
    const { ref, columns, rows } = datasetSchema.parse(snapshot);
    return new File(
      [
        JSON.stringify({
          ref,
          columns,
          rows: rows.map((row) =>
            columns.map((col) => {
              const v = row[col.name];
              return typeof v === "object" ? (v?.l ?? null) : v;
            }),
          ),
        }),
      ],
      ref + ".json",
      { type: "application/json" },
    );
  });
}
function transport(
  db: Pool,
  ctx: StudyDataContext,
  u: Unit,
  settings: ReturnType<typeof managedSettings>,
  storage: ReturnType<typeof studyJournal>,
) {
  const client = managedClient(),
    s = scope(ctx);
  const spec = sessionSpec({ ...settings, cents: Number(u.reserved) / 10000 });
  const mount = process.env.NOISIA_STUDY_SANDBOX_DATA === "mount";
  const files: string[] = [];
  const api = managedTransport(client, spec, async () => {
    if (!mount) return [];
    await runStudyDataTool("estudio.motivos", { estudio: "actual" }, { ...ctx, turn: digest([u.key, "mount"]) });
    const resources = [];
    for (const file of tableFiles(await ledger(db, s).tables())) {
      const upload = await client.beta.files.upload({ file });
      try {
        await trackUpload(db, upload.id);
      } catch {
        await client.beta.files.delete(upload.id);
        throw Error("upload_unavailable");
      }
      files.push(upload.id);
      resources.push({ type: "file" as const, file_id: upload.id, mount_path: "/" + file.name });
    }
    return resources;
  });
  return {
    ...api,
    async create() {
      const remote = await api.create();
      try {
        for (const file of files) await trackUpload(db, file, remote);
      } catch {
        await storage.orphan(remote);
        throw Error("upload_unavailable");
      }
      return remote;
    },
  };
}
export async function unitTurn(
  db: Pool,
  ctx: StudyDataContext,
  u: Unit,
  independent?: Awaited<ReturnType<typeof reviewCurrent>>,
) {
  const s = scope(ctx),
    storage = studyJournal(db, s, u.thread),
    settings = managedSettings("estudio");
  const tools = composerTools(ctx.actor);
  const result = await managedTurn({
    api: transport(db, ctx, u, settings, storage),
    storage,
    profile: u.thread,
    key: u.key,
    text: independent
      ? JSON.stringify({ unit: JSON.parse(u.instruction), independent_review: independent })
      : u.instruction,
    discardProse: true,
    unit: { cents: Number(u.reserved) / 10000 },
    limitCents: settings.cents,
    meter: settings,
    continueStep: u.pause_key ? "step-" + u.pause_key : undefined,
    authorize: () => ledger(db, s).heartbeat(u),
    allowNative: (name, input) =>
      sandboxPermission(name, input, process.env.NOISIA_STUDY_SANDBOX_DATA === "mount"),
    async execute(call) {
      const denied = { error: true, data: { estado: "no_disponible" } };
      const name = call.name.replace("__", ".");
      if (call.thread || !tools.some((t) => t.name === call.name) || !permits(name, u.name)) return denied;
      try {
        const key = digest([u.key, call.id]);
        return await runTool({ ...ctx, turn: key }, name, call.input, key);
      } catch {
        return denied;
      }
    },
  });
  const journal = (await storage.read()).data as {
    attempts: Record<string, { openingCents?: string | null }>;
    receipts: Record<string, string | null>;
  };
  const key = digest(u.key);
  const actual = turnReceipt(journal.attempts[key]?.openingCents, journal.receipts[key])?.receipt ?? null;
  return { actual, paused: result.estado === "pausa" };
}
export type Start = { request: "start" | "wake" | "continue" | "approve" | "next"; expected?: string };
export function limits() {
  const cap = Number(process.env.NOISIA_STUDY_AGENT_CAP_MICRO_USD);
  if (!Number.isSafeInteger(cap) || cap < 10000) throw Error("budget_invalid");
  return { cap, turn: managedSettings("estudio").cents * 10000 };
}
export async function validateStage(ctx: StudyDataContext, doc: StudyDocument, final: boolean) {
  const checked = inspect(doc, await sources(ctx, doc), true);
  const { page, stories } = checked;
  if (!page || (final && !stories)) return false;
  const findings = checked.findings.filter(
    (f) => final || (f.grupo !== "historias" && f.id !== "regla:aprobacion"),
  );
  return !blocked([...findings, ...(await visualChecks(page, final ? stories : undefined))]);
}
async function reserve(db: Pool, ctx: StudyDataContext, action: Start) {
  const s = scope(ctx),
    book = ledger(db, s);
  const settings = managedSettings("estudio"),
    language = ctx.locale ?? "en-US";
  const thread = digest([
    "composition-v1",
    s,
    language,
    settings,
    process.env.NOISIA_STUDY_SANDBOX_DATA === "mount",
  ]);
  if (await book.legacy()) return;

  const rules = await studyRules(ctx.scope);
  const u = await book.claim({
    ...action,
    language,
    limits: limits(),
    thread,
    next(rows, document) {
      const step = nextStage(rows, document as Draft | undefined);
      if (!step) return;
      return {
        ...step,
        instruction: JSON.stringify({
          unit: step.name,
          task: step.prompt,
          language,
          read: "pagina.leer",
          estudio: "actual",
          ...(process.env.NOISIA_STUDY_SANDBOX_DATA === "mount"
            ? { tables: "/mnt/session/uploads/q_*.json" }
            : {}),
          rules: prompts(rules),
        }),
      };
    },
  });
  return u?.status === "running" ? { u, rules } : undefined;
}
export async function drive(
  db: Pool,
  ctx: StudyDataContext,
  start: Start,
  first?: Awaited<ReturnType<typeof reserve>>,
) {
  const s = scope(ctx),
    book = ledger(db, s),
    store = revisionStore(db, s);
  let pending = first ?? (await reserve(db, ctx, start));
  while (composerEnabled() && pending) {
    const { u, rules } = pending;
    const timer = setInterval(() => void book.heartbeat(u).catch(() => {}), 30000);
    let actual: number | null = 0;
    try {
      const independent = u.name === "revision" ? await reviewCurrent(ctx) : undefined;
      actual = null;
      const result = await unitTurn(db, ctx, u, independent);
      actual = result.actual;
      if (result.paused) {
        await book.finish(u, "paused", actual, digest(u.key));
        return;
      }
      const current = await store.read(),
        d = current?.document as Draft | undefined;
      if (!complete(u, current?.revision ?? 0, d)) throw Error("unidad_incompleta");
      if (
        ["revision", "listo"].includes(u.name) &&
        !(await validateStage(ctx, studyDocumentSchema.parse(d), u.name === "listo"))
      )
        throw Error("revision_incompleta");
      if (["revision", "listo"].includes(u.name) && blocking(await reviewCurrent(ctx)))
        throw Error("review_required");
      const approval = sequence(d).find((step) => step.name === u.name)?.approval;
      const wait = approval && approvalMode(rules, approval) === "una_vez";
      await book.finish(u, wait ? "approval" : "done", actual);
      if (wait || u.name === "listo") return;
    } catch (error) {
      const tranche = Number(process.env.NOISIA_STUDY_REVIEWER_CAP_MICRO_USD);
      if (error instanceof Error && error.message === "review_cap" && Number.isSafeInteger(tranche) && tranche > 0)
        await book.finish(u, "paused", actual, "review:" + tranche);
      else await book.finish(u, "failed", actual);
      return;
    } finally {
      clearInterval(timer);
    }
    pending = await reserve(db, ctx, { request: "next", expected: u.key });
  }
}
export async function schedule(db: Pool, ctx: StudyDataContext, start: Start) {
  const book = ledger(db, scope(ctx));
  const rows = await book.state(),
    last = rows.at(-1);
  if (
    start.request === "wake" &&
    (!last ||
      (last.name === "listo" && last.status === "done") ||
      (last.status !== "done" && !(last.status === "running" && last.stale)))
  )
    return;
  limits();
  const { after } = await import("next/server");
  const first = await reserve(db, ctx, { ...start, expected: start.expected ?? last?.key });
  if (first) after(() => drive(db, ctx, start, first));
}

// The legacy selector itself can start authoring. Decide before invoking it.
export async function shouldCompose(legacy: () => Promise<boolean>) {
  return composerEnabled() && !(await legacy());
}
