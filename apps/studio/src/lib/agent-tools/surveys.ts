import { createHash } from "node:crypto";
import { z } from "zod";
import type { SurveyBatch, SurveyScope, SurveyStore } from "@noisia/db/agent-survey-batches";
import { canAccessSignalWorkspace } from "@/lib/data-os/signal-workspace";
import { check, digest, list, name, tool, type Actor, type Context, type Grant } from "./contract";
import { surveyFile } from "./survey-file";

type Active = Exclude<SurveyBatch, { state: "withdrawn" }>;
export type SurveyGrant = {
  workspace: string; brand: string; store: SurveyStore; canImport: boolean; canProcess?: boolean;
  // Supplied only by the authenticated upload action and the person's mapping/withdrawal send.
  upload?: { actor: string; workspace: string; filename: string; bytes: Uint8Array };
  humanIntent?: string;
  afterPart?: (part: number) => Promise<void>;
};
const batch = z.string().trim().min(1).max(100).regex(/^[\p{L}\p{N} _-]+$/u);
const mapping = z.object({ texto: name, puntuacion: name.optional() }).strict();
const status = z.enum(["staged", "importing", "ready", "withdrawn"]);
const size = 500;
function access(actor: Actor, grant: Grant, lote: string) {
  const g = grant.survey;
  check(g && g.canImport && actor.status === "active" && actor.id === grant.actorId, "sin_acceso");
  const match = grant.directory.find(row => row.id === g.workspace && row.organizationId === grant.organizationId &&
    row.subject.type === "brand" && row.subject.id === g.brand && row.status === "active" && canAccessSignalWorkspace(actor, row));
  check(match && (actor.userType !== "client" || actor.primaryRole === "client_admin"), "sin_acceso");
  const scope: SurveyScope = { actor: actor.id, organization: grant.organizationId, workspace: g.workspace,
    brand: g.brand, batch: digest([grant.thread, lote]) };
  return { g, scope };
}

export function surveyIntent(actor: Actor, grant: Grant, lote: string, fingerprint: string, decision: "retirar" | Active["mapping"]) {
  return digest([access(actor, grant, lote).scope, fingerprint, decision]);
}
function active(row?: SurveyBatch): Active {
  check(row && row.state !== "withdrawn", "sin_datos");
  return row;
}
function suggest(columns: string[]) {
  const find = (pattern: RegExp) => columns.find(key => pattern.test(key.normalize("NFD").replace(/\p{M}/gu, "")));
  return { texto: find(/^(texto|respuesta|comentario|opinion|feedback|answer|text)$/iu) ?? null,
    puntuacion: find(/^(puntuacion|nps|score|rating)$/iu) ?? null };
}
function validate(row: Active, proposed: z.infer<typeof mapping>) {
  const text = row.headers.indexOf(proposed.texto);
  const score = proposed.puntuacion ? row.headers.indexOf(proposed.puntuacion) : -1;
  check(text >= 0 && (!proposed.puntuacion || score >= 0) && score !== text);
  for (const index of [text, score]) if (index >= 0)
    check(!/email|e-mail|correo|phone|tel[eé]fono|contacto|nombre|^id$/iu.test(row.headers[index]!));
  return (cells: string[]) => {
    const value = cells[text]!, rating = cells[score];
    const normalized = value.normalize("NFKC");
    check(!/(?:[0-9][()+. \t-]{0,4}){9}[0-9]/u.test(normalized));
    check(value && !/\S+@\S+\.\S+/u.test(normalized));
    check(!rating || /^(?:[0-9]|10)$/u.test(rating));
    return { text: value, ...(rating ? { score: Number(rating) } : {}) };
  };
}
async function confirm(ctx: Context, lote: string, proposed: z.infer<typeof mapping>) {
  const { g, scope } = access(ctx.actor, ctx.grant, lote);
  // One commit per checkpoint. A lost response restarts at the next unconsumed record.
  for (let part = 0; part <= 10; part++) {
    const done = await g.store.transact(scope, "write", row => {
      const current = active(row);
      check(g.humanIntent === surveyIntent(ctx.actor, ctx.grant, lote, current.fingerprint, proposed), "requiere_envio");
      check(!current.mapping || digest(current.mapping) === digest(proposed), "revision_cambio");
      if (current.state === "ready") return { result: true };
      const convert = validate(current, proposed);
      if (!current.mapping) for (const cells of current.pending) convert(cells);
      const answers = current.pending.splice(0, size).map(convert);
      const receipt = digest([scope.batch, current.fingerprint, proposed, current.parts.length, answers]);
      current.parts.push({ receipt, answers });
      current.mapping = proposed;
      current.state = current.pending.length ? "importing" : "ready";
      return { result: !current.pending.length, save: current };
    });
    if (done) return { estado: "ready" as const, mapeo: proposed };
    await g.afterPart?.(part + 1);
  }
  throw Error("checkpoint");
}

export const surveys = {
  "datos.subir": tool("Recibir encuesta", "edit", "sheet", { lote: batch, archivo: name },
    { estado: status, columnas: list }, { formato: z.enum(["csv", "xlsx"]) }, async (ctx, i) => {
      const { g, scope } = access(ctx.actor, ctx.grant, i.lote);
      const upload = g.upload;
      check(upload && upload.filename === i.archivo && upload.actor === scope.actor && upload.workspace === scope.workspace, "sin_acceso");
      const file = await surveyFile(upload.filename, upload.bytes);
      const fingerprint = createHash("sha256").update(upload.bytes).digest("hex");
      return g.store.transact(scope, "write", row => {
        check(!row || (row.state !== "withdrawn" && row.fingerprint === fingerprint), "revision_cambio");
        const save: Active = row ? active(row) : { state: "staged", fingerprint, ...file, parts: [] };
        return { result: { estado: save.state, columnas: save.headers, formato: i.archivo.toLowerCase().endsWith(".csv") ? "csv" : "xlsx" }, save };
      });
    }),
  "datos.proponer_mapeo": tool("Proponer columnas", "read", "form", { lote: batch },
    { texto: name.nullable(), puntuacion: name.nullable() }, { columnas: list }, (ctx, i) => {
      const { g, scope } = access(ctx.actor, ctx.grant, i.lote);
      return g.store.transact(scope, "read", row => {
        const current = active(row);
        return { result: { ...(current.mapping ? { puntuacion: null, ...current.mapping } : suggest(current.headers)), columnas: current.headers } };
      });
    }),
  "datos.confirmar_mapeo": tool("Incorporar respuestas", "edit", "step", { lote: batch, mapeo: mapping },
    { estado: z.literal("ready") }, { mapeo: mapping }, (ctx, i) => confirm(ctx, i.lote, i.mapeo)),
  "datos.estado": tool("Consultar encuesta", "read", "step", { lote: batch },
    { estado: status }, { puedeReanudar: z.boolean() }, (ctx, i) => {
      const { g, scope } = access(ctx.actor, ctx.grant, i.lote);
      return g.store.transact(scope, "read", row => {
        check(row, "sin_datos");
        return { result: { estado: row.state, puedeReanudar: row.state === "importing" } };
      });
    }),
  "datos.retirar": tool("Retirar encuesta", "edit", "step", { lote: batch },
    { estado: z.literal("withdrawn") }, {}, (ctx, i) => {
      const { g, scope } = access(ctx.actor, ctx.grant, i.lote);
      return g.store.transact(scope, "write", row => {
        check(row, "sin_datos");
        if (row.state !== "withdrawn") {
          check(g.humanIntent === surveyIntent(ctx.actor, ctx.grant, i.lote, row.fingerprint, "retirar"), "requiere_envio");
        }
        // Keep only an opaque tombstone so an old upload receipt cannot restore withdrawn content.
        return { result: { estado: "withdrawn" }, save: { state: "withdrawn" } };
      });
    })
};

// No model, queue or provider. Scores never enter the open-text classifier.
export async function simulateSurveyClassification(actor: Actor, grant: Grant, lote: string) {
  check(process.env.NOISIA_AGENT_TOOLS_ENABLED === "true" && actor.userType === "noisia_internal" &&
    actor.primaryRole === "noisia_admin" && grant.survey?.canProcess, "sin_acceso");
  const { scope, g } = access(actor, grant, batch.parse(lote));
  return g.store.transact(scope, "classify", row => {
    const current = active(row);
    check(current.state === "ready");
    return { result: current.parts.map(part => ({ receipt: part.receipt,
      stages: ["vectors", "guided_bertopic", "sampled_group_judgment", "jev_per_answer"],
      labels: part.answers.map(answer => answer.text ? "synthetic" : null) })) };
  });
}
