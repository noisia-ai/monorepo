import { readableBrief } from "./reviews";
import { z } from "zod";
import { applyBrandOnboardingSheetChangesV1, brandOnboardingEventInputV1 } from "@noisia/db";
import { briefTemplateFor, briefAnswerIssues } from "@/lib/engagements/brief";
import { createOnboardingBrand } from "@/lib/onboarding/brand-payload";
import { onboardingField, onboardingFieldTakesProposals, ONBOARDING_BRAND_FIELDS } from "@/lib/onboarding/field-catalog";
import { onboardingSheetChanges } from "@/lib/onboarding/sheet-values";
import { createBrandSchema } from "@/lib/validation/brand";
import { check, digest, list, name, revision, tool, value, type Context } from "./contract";

function visible(ctx: Context, key: string) {
  const field = onboardingField(key, ctx.draft.template);
  check(field && !(ctx.client && "internal" in field && field.internal), "sin_acceso");
  check(!field.key.endsWith("_id") && field.key !== "mfp_opt_in" && field.key !== "status", "sin_acceso");
  return field;
}
function template(ctx: Context, ref: string) {
  const { draft } = ctx;
  const found = briefTemplateFor(draft.template, draft.version);
  check(found && ref === draft.brief, "sin_acceso");
  return { ...found, sections: found.sections.filter(s => !ctx.client || !s.internal) };
}
function propose(ctx: Context, base: number, entries: [string, unknown][], allowed: string[]) {
  const { draft } = ctx;
  check(draft.revision === base, "revision_cambio");
  check(entries.length && new Set(entries.map(([key]) => key)).size === entries.length);
  for (const [key] of entries) check(allowed.includes(key) && onboardingFieldTakesProposals(visible(ctx, key)));
  const changes = onboardingSheetChanges(Object.fromEntries(entries), {
    source: "agent", engagementKind: draft.template, allowed
  });
  check("changes" in changes);
  const outcome = applyBrandOnboardingSheetChangesV1(draft.sheet, "agent", changes.changes, base + 1);
  if (outcome.applied.length) {
    draft.sheet = outcome.sheet;
    draft.revision++;
    for (const key of outcome.applied) if (draft.sheet[key]?.value) delete draft.gaps[key];
  }
  return { propuestos: outcome.applied, preservados: outcome.skipped.map(entry => entry.key),
    revision: draft.revision, diferencias: outcome.applied.map(key => ({ campo: key, valor: draft.sheet[key]?.value })),
    origenPorCampo: entries.map(([key]) => ({ campo: key, origen: draft.sheet[key]?.source })) };
}
const briefValue = z.union([z.string().max(4000), z.array(name).max(50)]);
const answers = z.record(z.string().regex(/^[a-z][a-z0-9_]*$/u), briefValue);
const present = (v: unknown) => Array.isArray(v) ? v.length > 0 : Boolean(v);

export const editorial = {
  "marca.proponer_valores": tool("Proponer datos de marca", "edit", "sheet", {
    base: revision, cambios: z.array(z.object({ campo: name, valor: value }).strict()).min(1).max(20)
  }, { propuestos: list, preservados: list, revision },
  { diferencias: z.array(z.object({ campo: name, valor: value }).strict()),
    origenPorCampo: z.array(z.object({ campo: name, origen: z.enum(["person", "call", "research", "agent"]) }).strict()) },
  (ctx, i) => propose(ctx, i.base, i.cambios.map(c => [c.campo, c.valor]),
    ONBOARDING_BRAND_FIELDS.filter(f => f.key !== "organization_name").map(f => f.key))),

  "marca.pedir_tarjeta": tool("Completar ficha", "edit", "form", {
    paso: z.enum(["identity", "research", "engagement", "brief", "sheet"]), campos: z.array(name).min(1).max(8)
  }, { titulo: name, campos: list, revision }, { opciones: z.array(list), reglas: list, valoresActuales: z.array(value) },
  (ctx, i) => {
    const { draft } = ctx;
    check(new Set(i.campos).size === i.campos.length);
    const fields = i.campos.map(key => {
      const field = visible(ctx, key);
      check(field.step === i.paso || i.paso === "sheet");
      return field;
    }).filter(f => draft.sheet[f.key]?.source !== "person" && !present(draft.sheet[f.key]?.value));
    const campos = fields.map(f => f.key);
    if (campos.length && digest(campos) !== digest(draft.form ?? [])) {
      brandOnboardingEventInputV1({ author: "agent", kind: "form", payload: { form_id: "card-" + draft.revision, fields: campos } });
      draft.form = campos;
      draft.revision++;
    }
    return { titulo: i.paso, campos, revision: draft.revision, opciones: fields.map(f => f.options ?? []),
      reglas: fields.map(f => f.kind), valoresActuales: campos.map(k => draft.sheet[k]?.value ?? null) };
  }),

  "marca.crear": tool("Crear marca", "send", "step", { ficha: name, base: revision },
    { marca: name, estado: z.literal("creada") }, { encargo: name, destinosPermitidos: list }, async (ctx, i) => {
      const { draft, actor } = ctx;
      check(i.ficha === draft.sheet.name?.value && i.base === draft.revision, "revision_cambio");
      const send = draft.submission;
      check(send && send.thread === draft.thread && send.actorId === actor.id &&
        send.revision === i.base && send.fingerprint === digest(draft.sheet), "requiere_envio");
      check(draft.sheet.organization_id?.value === draft.organizationId && !draft.created, "sin_acceso");
      // Exercise the real request, validation and response decoder with a local transport only.
      const result = await createOnboardingBrand(draft.thread, draft.sheet, async body => {
        const input = createBrandSchema.safeParse({ ...body, preparation: undefined });
        check(input.success);
        return { status: 201, body: { data: { id: draft.thread, slug: input.data.slug, name: input.data.name } } };
      });
      draft.created = result.name;
      delete draft.submission;
      draft.revision++;
      return { marca: result.name, estado: "creada", encargo: draft.brief, destinosPermitidos: ["brief"] };
    }),

  "brief.leer": tool("Leer brief", "read", "step", { encargo: name, revision: revision.optional(), seccion: name.optional() },
    { titulo: name, revision, faltantes: list }, { secciones: list, respuestas: answers, procedenciaPermitida: list },
    (ctx, i) => {
      const draft = readableBrief(ctx);
      const sections = template(ctx, i.encargo).sections.filter(s => !i.seccion || s.key === i.seccion);
      check(sections.length, "sin_acceso");
      check(i.revision === undefined || i.revision === draft.revision, "revision_cambio");
      const fields = sections.flatMap(s => s.fields.map(f => f.key));
      const filled = fields.filter(k => present(draft.sheet["brief." + k]?.value));
      return { titulo: ctx.draft.brief, revision: draft.revision, faltantes: fields.filter(k => !filled.includes(k)),
        secciones: sections.map(s => s.key), respuestas: Object.fromEntries(filled.map(k => [k, draft.sheet["brief." + k]!.value])),
        procedenciaPermitida: filled.map(k => draft.sheet["brief." + k]!.source) };
    }),

  "brief.escribir_seccion": tool("Proponer respuestas", "edit", "sheet", {
    brief: name, base: revision, seccion: name, respuestas: answers, origen: z.enum(["agente", "material"])
  }, { seccion: name, revision, conflictos: list }, { antes: z.array(value), despues: z.array(value), evidenciaPermitida: list },
  (ctx, i) => {
    const t = template(ctx, i.brief);
    const section = t.sections.find(s => s.key === i.seccion);
    check(section, "sin_acceso");
    check(!briefAnswerIssues(t, i.respuestas).length);
    const entries: [string, unknown][] = Object.entries(i.respuestas).map(([key, v]) => {
      const field = section.fields.find(f => f.key === key);
      check(field);
      return ["brief." + key, field.kind === "single" && Array.isArray(v) ? v[0] ?? null : v];
    });
    const values = () => entries.map(([key]) => ctx.draft.sheet[key]?.value ?? null);
    const antes = values();
    const result = propose(ctx, i.base, entries, section.fields.map(f => "brief." + f.key));
    return { seccion: i.seccion, revision: result.revision, conflictos: result.preservados,
      antes, despues: values(), evidenciaPermitida: [] };
  }),

  "brief.marcar_hueco": tool("Resolver faltantes", "edit", "sheet", {
    brief: name, base: revision, campo: name, motivo: z.enum(["ausente", "ambiguo", "sin_soporte"])
  }, { campo: name, pregunta: z.string().nullable(), revision }, { opciones: list, dependencias: list }, (ctx, i) => {
    const { draft } = ctx;
    const t = template(ctx, i.brief);
    const field = t.sections.flatMap(s => s.fields).find(f => f.key === i.campo);
    check(field, "sin_acceso");
    check(i.base === draft.revision, "revision_cambio");
    const key = "brief." + field.key;
    const entry = draft.sheet[key];
    const resolved = entry?.source === "person" || (present(entry?.value) && i.motivo === "ausente");
    const before = draft.gaps[key];
    if (resolved) delete draft.gaps[key];
    else draft.gaps[key] = i.motivo;
    if (before !== draft.gaps[key]) draft.revision++;
    return { campo: field.key, pregunta: resolved ? null : visible(ctx, key).label, revision: draft.revision,
      opciones: field.options ?? [], dependencias: [] };
  })
};
