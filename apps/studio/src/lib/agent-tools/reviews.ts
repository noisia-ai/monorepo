import { randomBytes } from "node:crypto";
import { z } from "zod";
import { applyBrandOnboardingSheetChangesV1, type BrandOnboardingSheetV1 } from "@noisia/db";
import { briefTemplateFor } from "@/lib/engagements/brief";
import { onboardingSheetChanges } from "@/lib/onboarding/sheet-values";
import { check, digest, name, revision, tool, type Actor, type Context, type Draft, type Grant } from "./contract";

const answer = z.union([z.string().max(4000), z.array(name).max(50), z.null()]);
const origin = z.enum(["persona", "agente", "material", "llamada", "web"]);
const mode = z.enum(["leer", "editar"]);
type Proposal = { campo: string; valor: z.infer<typeof answer>; origen: z.infer<typeof origin>; base: number;
  author: string; link?: string; reason?:string };
type Snapshot = { revision: number; sheet: BrandOnboardingSheetV1 };
const shareLifetimeMs = 30 * 86400000;
type Share = Snapshot & { sharedBy?: string; expiresAt: number; hash: string; recipient: string; access: z.infer<typeof mode> };
export type ReviewState = {
  scope: string; tick: number; proposals: Record<string, Proposal>; history: Snapshot[]; links: Share[];
};
export type ReviewGrant = {
  revokeHash?:string; source?: "llamada"|"web"; brand: string; link?: string; humanIntent?: string;
  participants?: { label: string; actor: Actor; brand: string; canEdit: boolean }[];
  mayShare?: boolean;
};

function scope(draft: Draft, grant: Grant) {
  const brand = grant.review?.brand;
  check(brand && grant.directory.some(row => row.subject.type === "brand" && row.subject.id === brand &&
    row.organizationId === draft.organizationId && row.status === "active" && row.hasBrandAccess), "sin_acceso");
  return digest([draft.thread, draft.organizationId, brand, draft.brief, draft.template, draft.version]);
}

function sharedCopy(actor: Actor, grant: Grant, draft: Draft) {
  const link = grant.review?.link;
  check(link && draft.reviews?.scope === scope(draft, grant), "sin_acceso");
  const copy = draft.reviews.links.find(s => s.hash === digest(link) && s.recipient === actor.id);
  check(copy, "sin_acceso");
  check(Number.isFinite(copy.expiresAt) && copy.expiresAt > Date.now(), "enlace_caducado");
  return copy;
}

// Run before receipt lookup, even after a link was withdrawn and replaced.
export function authorizeReview(actor: Actor, grant: Grant, draft: Draft, toolName: string) {
  if (actor.userType !== "client" || (!draft.reviews && !grant.review)) return;
  const copy = sharedCopy(actor, grant, draft);
  check(toolName === "brief.leer" || (copy.access === "editar" && toolName === "brief.proponer_cambio"), "sin_acceso");
}

export function readableBrief(ctx: Context) {
  if (!ctx.client || !ctx.draft.reviews) return ctx.draft;
  return sharedCopy(ctx.actor, ctx.grant, ctx.draft);
}

// Resolve the exact currently shared revision. A live draft is never a
// substitute, including for a team member opening another skill.
export function memoryBrief(actor: Actor, grant: Grant, draft: Draft) {
  const link = grant.review?.link;
  if (!link && actor.userType !== "client") return null;
  check(link && draft.reviews?.scope === scope(draft, grant), "sin_acceso");
  const copy = actor.userType === "client" ? sharedCopy(actor, grant, draft)
    : draft.reviews.links.find(item => item.hash === digest(link));
  check(copy?.sharedBy && copy.expiresAt > Date.now(), "sin_acceso");
  const allowed = new Set(fields(draft));
  return { revision:copy.revision, sharedBy:copy.sharedBy,
    sheet:Object.fromEntries(Object.entries(copy.sheet).filter(([key]) => allowed.has(key))) };
}

function state(ctx: Context, brief: string) {
  check(brief === ctx.draft.brief, "sin_acceso");
  const binding = scope(ctx.draft, ctx.grant);
  const current = ctx.draft.reviews ??= { scope: binding, tick: 0, proposals: {}, history: [], links: [] };
  check(current.scope === binding, "sin_acceso");
  return current;
}

// Only a server action from the person can supply this proof. Bind it to the normalized command.
export function reviewIntent(actor: Actor, draft: Draft, brand: string, operation: string, args: unknown) {
  return digest([actor.id, draft.organizationId, draft.thread, brand, operation, args]);
}
function human(ctx: Context, operation: string, args: unknown) {
  const g = ctx.grant.review;
  check(g && g.humanIntent === reviewIntent(ctx.actor, ctx.draft, g.brand, operation, args), "requiere_envio");
}

function fields(draft: Draft) {
  const template = briefTemplateFor(draft.template, draft.version);
  check(template, "sin_acceso");
  return template.sections.filter(section => !section.internal).flatMap(section => section.fields.map(f => "brief." + f.key));
}
export function validated(draft: Draft, key: string, value: unknown) {
  const result = onboardingSheetChanges({ ["brief." + key]: value },
    { source: "person", engagementKind: draft.template, allowed: fields(draft) });
  check("changes" in result && result.changes.length === 1);
  return result.changes;
}
function snapshot(draft: Draft): Snapshot {
  const sheet: BrandOnboardingSheetV1 = {};
  for (const key of fields(draft)) {
    const entry = draft.sheet[key];
    // Evidence, transcripts, internal fields and unreviewed extractions never travel with the answer.
    if (entry?.source === "person") sheet[key] = { value: structuredClone(entry.value), source: "person", seq: 0 };
  }
  return { revision: draft.revision, sheet };
}

export function shareIntent(actor: Actor, draft: Draft, brand: string, recipient: string,
  input: { brief: string; revision: number; destinatario: string; acceso: "leer" | "editar" }) {
  const selected = input.revision === draft.revision ? snapshot(draft)
    : draft.reviews?.history.find(v => v.revision === input.revision);
  check(selected, "revision_cambio");
  return reviewIntent(actor, draft, brand, "brief.compartir_revision", { ...input, recipient, content: digest(selected), tick: draft.reviews?.tick ?? 0 });
}

export const openProposalLimit=5;
export const reviews = {
  "brief.proponer_cambio": tool("Proponer un cambio", "edit", "sheet", {
    brief: name, base: revision, campo: name, valor: answer, origen: origin
  }, { propuesta: name, campo: name, origen: origin }, { base: revision }, (ctx, i) => {
    const s = state(ctx, i.brief);
    const view = readableBrief(ctx);
    check(view.revision === i.base && ctx.draft.revision===i.base, "revision_cambio");
    if(ctx.client){
      const hash=digest(ctx.grant.review!.link);
      check(Object.values(s.proposals).filter(item=>item.link===hash).length<openProposalLimit,"sin_acceso");
    }
    validated(ctx.draft, i.campo, i.valor);
    if (i.origen === "web" || i.origen === "llamada") check(!ctx.client && ctx.grant.review?.source === i.origen,"sin_acceso");
    if (i.origen === "persona") human(ctx, "brief.proponer_cambio", i);
    if (i.origen === "material") check(!ctx.client && ctx.grant.materials.length, "sin_acceso");
    const propuesta = "Cambio " + (++s.tick);
    s.proposals[propuesta] = { campo: i.campo, valor: i.valor, origen: i.origen, base: i.base, author: ctx.actor.id,
      link: ctx.client ? digest(ctx.grant.review!.link) : undefined };
    return { propuesta, campo: i.campo, origen: i.origen, base: i.base };
  }),
  "brief.resolver_revision": tool("Resolver una revisión", "edit", "sheet", {
    brief: name, base: revision, propuesta: name, decision: z.enum(["aceptar", "rechazar", "editar"]), valor: answer.optional()
  }, { revision, estado: z.enum(["aceptar", "rechazar", "editar"]) }, { campo: name }, (ctx, i) => {
    check(!ctx.client, "sin_acceso");
    const s = state(ctx, i.brief), p = s.proposals[i.propuesta];
    check(Object.hasOwn(s.proposals, i.propuesta) && p, "revision_cambio");
    check(i.base === ctx.draft.revision && (p.base === i.base || i.decision !== "aceptar"), "revision_cambio");
    check((i.decision === "editar") === (i.valor !== undefined));
    human(ctx, "brief.resolver_revision", i);
    if (i.decision !== "rechazar") {
      const changes = validated(ctx.draft, p.campo, i.decision === "editar" ? i.valor : p.valor);
      if (!s.history.some(v => v.revision === ctx.draft.revision)) s.history.push(snapshot(ctx.draft));
      const next = applyBrandOnboardingSheetChangesV1(ctx.draft.sheet, "person", changes, ++ctx.draft.revision);
      ctx.draft.sheet = next.sheet;
      delete ctx.draft.gaps["brief." + p.campo];
    }
    delete s.proposals[i.propuesta];
    s.tick++;
    return { revision: ctx.draft.revision, estado: i.decision, campo: p.campo };
  }),
  "brief.compartir_revision": tool("Compartir una revisión", "edit", "step", {
    brief: name, revision, destinatario: name, acceso: mode
  }, { revision, acceso: mode }, { enlace: z.string() }, (ctx, i) => {
    const g = ctx.grant.review;
    check(!ctx.client && g?.mayShare, "sin_acceso");
    const s = state(ctx, i.brief);
    const matches = g.participants?.filter(p => p.label === i.destinatario);
    const target = matches?.[0];
    check(matches?.length === 1 && target && target.brand === g.brand && target.actor.status === "active" &&
      target.actor.organizationId === ctx.draft.organizationId && target.actor.userType === "client" &&
      ["client_admin", "client_viewer"].includes(target.actor.primaryRole) &&
      (i.acceso === "leer" || (target.canEdit && target.actor.primaryRole === "client_admin")), "sin_acceso");
    const selected = i.revision === ctx.draft.revision ? snapshot(ctx.draft) : s.history.find(v => v.revision === i.revision);
    check(selected, "revision_cambio");
    check(g.humanIntent === shareIntent(ctx.actor, ctx.draft, g.brand, target.actor.id, i), "requiere_envio");
    // Older editorial tools can advance the draft too. Keep the approved copy independently of its links.
    if (!s.history.some(v => v.revision === selected.revision)) s.history.push(selected);
    const enlace = "#brief=" + randomBytes(32).toString("base64url");
    s.links.push({ ...selected, sharedBy: ctx.actor.id, expiresAt: Date.now() + shareLifetimeMs, hash: digest(enlace), recipient: target.actor.id, access: i.acceso });
    s.tick++;
    return { revision: i.revision, acceso: i.acceso, enlace };
  }),
  "brief.revocar": tool("Revocar el acceso", "edit", "step", { brief: name, enlace: name },
    { estado: z.literal("revocado") }, {}, (ctx, i) => {
      check(!ctx.client && ctx.grant.review?.mayShare, "sin_acceso");
      const s = state(ctx, i.brief);
      const hash = ctx.grant.review.revokeHash ?? digest(i.enlace);
      check(s.links.some(item => item.hash === hash), "sin_acceso");
      s.links = s.links.filter(item => item.hash !== hash);
      for (const [key, p] of Object.entries(s.proposals)) if (p.link === hash) delete s.proposals[key];
      s.tick++;
      return { estado: "revocado" };
    })
};
