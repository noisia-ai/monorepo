import { z } from "zod";
import { ruleSchema, layerOrder, type Rule, type ThemeLayer } from "../study-spec/theme";

export const approvalSteps = ["plan", "tres_frases", "historias"] as const;
const mode = z.enum(["automatico", "una_vez"]);
const methods = {
  logo_noisia_ausente: z.object({}).strict(),
  max_laminas: z.object({ max: z.number().int().min(1).max(120) }).strict(),
  min_laminas: z.object({ min: z.number().int().min(1).max(120) }).strict(),
  palabras_vetadas: z.object({ words: z.array(z.string().trim().min(1).max(80)).min(1).max(100) }).strict(),
  fuentes_minimas: z.object({ min: z.number().int().positive().max(12) }).strict(),
  cierre_con_recomendaciones: z.object({}).strict(),
  aprobacion: z.object({ plan: mode, tres_frases: mode, historias: mode }).strict().partial(),
};
export const checkedRule = ruleSchema
  .extend({
    id: z.string().regex(/^[\w-]{1,64}$/),
    text: z.string().trim().min(1).max(600),
    example: z.string().max(600).optional(),
  })
  .superRefine((rule, ctx) => {
    const { kind, gate, params } = rule.check;
    const method = gate ?? rule.id;
    if (method === "aprobacion" || rule.id === "aprobacion") {
      if (rule.layer !== "noisia" || rule.id !== "aprobacion" || method !== "aprobacion" || kind !== "limit")
        ctx.addIssue({ code: "custom", message: "invalid_approval" });
    }
    if (kind === "prompt" && !gate) {
      if (
        params &&
        !z
          .object({ order: z.array(z.string().max(40)).max(12) })
          .strict()
          .safeParse(params).success
      )
        ctx.addIssue({ code: "custom", message: "invalid_advice" });
      return;
    }
    if (
      kind === "prompt" ||
      !Object.hasOwn(methods, method) ||
      !methods[method as keyof typeof methods].safeParse(params ?? {}).success
    )
      ctx.addIssue({ code: "custom", message: "invalid_method" });
  });

export function effectiveRules(layers: readonly ThemeLayer[], strict = false) {
  const active = new Map<string, Rule>();
  const locked = new Set<string>();
  for (const level of layerOrder)
    for (const l of layers.filter((x) => x.layer === level)) {
      for (const r of l.rules) {
        if (r.status !== "aprobada" || locked.has("rules") || locked.has("rules." + r.id)) continue;
        if (r.layer !== level) throw Error("wrong_layer");
        const inherited = active.get(r.id);
        if (inherited && inherited.check.kind !== r.check.kind) {
          if (strict) throw Error("rule_kind");
          continue;
        }
        active.set(r.id, checkedRule.parse(r));
      }
      l.locks?.forEach((key) => locked.add(key));
    }
  return [...active.values()];
}
