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
const gapReason = z.enum(["ausente", "ambiguo", "sin_soporte"]);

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
    brief: name, base: revision, seccion: name.optional(), respuestas: answers, origen: z.enum(["agente", "material"])
  }, { seccion: name, revision, conflictos: list }, { antes: z.array(value), despues: z.array(value), evidenciaPermitida: list },
  (ctx, i) => {
    const t = template(ctx, i.brief);
    // Without a section the answers may belong to any of them: the whole brief is one call and one revision.
    const sections = t.sections.filter(s => i.seccion === undefined || s.key === i.seccion);
    check(sections.length, "sin_acceso");
    const fields = sections.flatMap(s => s.fields);
    check(!briefAnswerIssues(t, i.respuestas).length);
    const entries: [string, unknown][] = Object.entries(i.respuestas).map(([key, v]) => {
      const field = fields.find(f => f.key === key);
      check(field);
      return ["brief." + key, field.kind === "single" && Array.isArray(v) ? v[0] ?? null : v];
    });
    const values = () => entries.map(([key]) => ctx.draft.sheet[key]?.value ?? null);
    const antes = values();
    const result = propose(ctx, i.base, entries, fields.map(f => "brief." + f.key));
    return { seccion: i.seccion ?? "todas", revision: result.revision, conflictos: result.preservados,
      antes, despues: values(), evidenciaPermitida: [] };
  }),

  "brief.marcar_hueco": tool("Resolver faltantes", "edit", "sheet", {
    brief: name, base: revision, campo: name.optional(), motivo: gapReason.optional(),
    huecos: z.array(z.object({ campo: name, motivo: gapReason }).strict()).min(1).max(60).optional()
  }, { campo: name, pregunta: z.string().nullable(), revision,
    huecos: z.array(z.object({ campo: name, pregunta: z.string().nullable() }).strict()) },
  { opciones: list, dependencias: list }, (ctx, i) => {
    const { draft } = ctx;
    const t = template(ctx, i.brief);
    // One gap, or every gap of the brief in one call. The whole list is one revision.
    const asked = i.huecos ?? (i.campo && i.motivo ? [{ campo: i.campo, motivo: i.motivo }] : []);
    check(asked.length && !(i.huecos && (i.campo || i.motivo)));
    check(new Set(asked.map(gap => gap.campo)).size === asked.length);
    const known = t.sections.flatMap(s => s.fields);
    check(i.base === draft.revision, "revision_cambio");
    // Everything is checked before anything is written, so a refused list leaves no gap behind.
    const plan = asked.map(gap => {
      const field = known.find(f => f.key === gap.campo);
      check(field, "sin_acceso");
      const key = "brief." + field.key, entry = draft.sheet[key];
      const resolved = entry?.source === "person" || (present(entry?.value) && gap.motivo === "ausente");
      return { field, key, motivo: gap.motivo, resolved, pregunta: resolved ? null : visible(ctx, key).label };
    });
    let changed = false;
    for (const gap of plan) {
      const before = draft.gaps[gap.key];
      if (gap.resolved) delete draft.gaps[gap.key];
      else draft.gaps[gap.key] = gap.motivo;
      if (before !== draft.gaps[gap.key]) changed = true;
    }
    if (changed) draft.revision++;
    const first = plan[0]!;
    return { campo: first.field.key, pregunta: first.pregunta, revision: draft.revision,
      huecos: plan.map(gap => ({ campo: gap.field.key, pregunta: gap.pregunta })),
      opciones: first.field.options ?? [], dependencias: [] };
  })
};
