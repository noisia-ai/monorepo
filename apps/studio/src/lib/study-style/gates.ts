import type { Finding, Gate } from "../study-spec/gates";
import { approvalMode, type Rule } from "../study-spec/theme";
import { approvalSteps, checkedRule } from "./rules";

type Surface = { logo?: string; firma?: string; signature?: string; html?: string };
type Input = Parameters<Gate>[0] & {
  rules?: Rule[];
  exports?: Surface[];
  approvals?: Partial<Record<(typeof approvalSteps)[number], boolean>>;
};
type Binding = { rules: Rule[]; hit?: (ids: string[]) => void; logoUnavailable?: () => boolean };
const themeRules = new WeakMap<object, Binding>();
export function bindRules<T extends object>(
  theme: T,
  rules: Rule[],
  hit?: Binding["hit"],
  logoUnavailable?: Binding["logoUnavailable"],
) {
  themeRules.set(theme, { rules, hit, logoUnavailable });
  return theme;
}
function strings(value: unknown, fields?: RegExp): string[] {
  if (typeof value === "string") return fields ? [] : [value];
  if (!value || typeof value !== "object") return [];
  return Object.entries(value).flatMap(([k, v]) => (fields?.test(k) ? strings(v) : strings(v, fields)));
}
function hasHouseMark(surface: unknown) {
  return strings(surface, /^(?:logo|firma|signature|contact|co_brand|html|brand_logo)$/i).some((value) =>
    /\bnoisia\b/i.test(value),
  );
}
const normalize = (value: string) =>
  value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ");
function supportedRecommendations({ text = {} }: { text?: Record<string, string> }) {
  const items = new Map<string, string>();
  for (const [field, value] of Object.entries(text)) {
    const match = /^(?:label|body)(?:_(\d+))?$/.exec(field);
    if (!match) continue;
    const index = match[1] ?? "";
    items.set(index, (items.get(index) ?? "") + " " + value);
  }
  return (
    items.size > 0 &&
    [...items.values()].every((item) => /\b(?:precedent(?:e)?s?|terreno libre|open territory)\b/.test(normalize(item)))
  );
}
export function gatesFor(rules: readonly Rule[]): Gate[] {
  return rules
    .filter((r) => r.status === "aprobada" && r.check.kind !== "prompt")
    .map((raw) => {
      const rule = checkedRule.parse(raw);
      return ({ document: doc, resolved, stories, exports: files, approvals }: Input) => {
        const slides = resolved?.slides ?? doc.page.slides;
        const findings: Finding[] = [];
        const issue = (lamina = slides.at(-1)?.id ?? "s01") =>
          findings.push({
            grupo: "reglas",
            id: `regla:${rule.id}`,
            lamina,
            severidad: "bloquea",
            detalle: rule.text,
            arreglo: rule.example || rule.text,
          });
        const params = rule.check.params ?? {};
        switch (rule.check.gate ?? rule.id) {
          case "max_laminas":
            if (slides.length > Number(params.max)) issue();
            break;
          case "min_laminas":
            if (slides.length < Number(params.min)) issue();
            break;
          case "logo_noisia_ausente":
            if ([doc.page, resolved, doc.stories, stories, files].some(hasHouseMark)) issue();
            break;
          case "palabras_vetadas": {
            const banned = (params.words as string[]).map(normalize);
            const bad = (v: unknown) =>
              strings(
                v,
                /^(?:title|subtitle|text|label|answer|body|caption|signature|footnote|html|extra|focus|context|want|but|bubbles|translation)$/,
              ).some((t) => banned.some((word) => normalize(t).includes(word)));
            for (const slide of slides) if (bad(slide)) issue(slide.id);
            for (const story of (stories ?? doc.stories)?.stories ?? []) {
              if (bad(story.title ? { title: story.title } : {})) issue(story.scenes[0]?.from_slide);
              for (const scene of story.scenes) if (bad(scene)) issue(scene.from_slide);
            }
            if (bad(files)) issue();
            break;
          }
          case "fuentes_minimas":
            if (new Set(doc.plan.chapters.flatMap((c) => c.sources)).size < Number(params.min)) issue();
            break;
          case "cierre_con_recomendaciones": {
            const blocks = slides.flatMap<{ component: string; text?: Record<string, string> }>((s) => s.blocks);
            const closing = blocks.reverse().find((b) => b.component === "closing");
            const text = closing && "text" in closing ? closing.text : undefined;
            const recommendations = blocks.filter((b) => b.component === "recommendations");
            if (
              !text?.answer?.trim() ||
              /[.!?]\s+\p{L}/u.test(text.answer) ||
              !(text.signature ?? resolved?.theme.firma)?.trim() ||
              !recommendations.length ||
              !recommendations.every(supportedRecommendations)
            )
              issue();
            break;
          }
          case "aprobacion":
            for (const step of approvalSteps) {
              if (approvalMode(rules, step) === "automatico") continue;
              const approved =
                approvals?.[step] ??
                (step === "plan"
                  ? doc.plan.status === "aprobado"
                  : step === "historias"
                    ? !doc.story_list || doc.story_list.status === "aprobada"
                    : false);
              if (!approved) issue();
            }
        }
        return findings;
      };
    });
}
// Gate inputs are synchronous. Keep private rules off the public JSON and never use a process-wide current study.
export const ruleGates: Gate[] = [
  (input: Input) => {
    const binding =
      (input.rules && themeRules.get(input.rules)) ?? (input.resolved && themeRules.get(input.resolved.theme));
    if (!binding && !input.rules) throw Error("study_rules_required");
    const results = gatesFor(input.rules ?? binding!.rules).flatMap((gate) => gate(input));
    if (results.length) binding?.hit?.([...new Set(results.map((r) => r.id.slice(6)))]);
    if (binding?.logoUnavailable?.()) {
      const en = input.document.edition.language === "en-US";
      results.push({
        grupo: "reglas",
        id: "regla:logo_no_disponible",
        severidad: "aviso",
        lamina: input.document.page.slides[0]?.id ?? "s01",
        detalle: en ? "A logo could not be displayed." : "No se pudo mostrar un logo.",
        arreglo: en
          ? "Check the approved logo in study settings."
          : "Revisa el logo aprobado en la configuración del estudio.",
      });
    }
    return results;
  },
];
