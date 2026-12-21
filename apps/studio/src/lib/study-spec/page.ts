import { z } from "zod";
import { areaSchema, componentIdSchema, components, type Area } from "./components";
import { assetIdSchema, markers, pointerSchema, quoteIdSchema, refIdSchema, strayDigits } from "./ref";
import { chartSpecSchema } from "./chart";
import { mentionsToolOrProvider } from "./privacy";

export const textSchema = z.string().trim().min(1).refine(text => {
  try { markers(text); return !text.includes("—"); } catch { return false; }
}, "Invalid text");
export type Text = z.infer<typeof textSchema>;
type TextContext = { literals?: string[]; resolved?: string; max?: number; title?: boolean; method?: boolean; banned?: string[] };
export function validateText(text: Text, options: TextContext = {}) {
  if (!textSchema.safeParse(text).success) return "invalid_text";
  if (strayDigits(text, options.literals ?? []).length) return "cifra_tecleada";
  // Exact length and vocabulary are checked again with the resolved value in P1.
  const visible = options.resolved ?? text.replace(/\{\{ref:[^{}]+\}\}/g, "x");
  if (options.max && Array.from(visible).length > options.max) return "limite_campo";
  if (options.title && /\S\s*:\s*\S/u.test(visible)) return "dos_puntos_titulo";
  if (visible.includes("—")) return "em_dash";
  if (!options.title && /^\p{Lu}[\p{Lu} ]{2,}\n/u.test(visible)) return "eyebrow";
  if (!options.method && (mentionsToolOrProvider(visible) || /\b(?:classifier|clasificador|pipeline|prompt|embedding|embeddings)\b/i.test(visible))) return "vocabulario_proceso";
  if (options.banned?.some(word => visible.toLowerCase().includes(word.toLowerCase()))) return "palabra_vetada";
  return "ok";
}
export const slideIdSchema = z.string().regex(/^s\d{2,3}$/);
export const layouts = { full: ["main"], two: ["left", "right"], three: ["a", "b", "c"], main_side: ["main", "side"], rows: ["r1", "r2", "r3", "r4"] } satisfies Record<string, Area[]>;
export const layoutSchema = z.enum(["full", "two", "three", "main_side", "rows"]);
const block = z.object({ id: z.string().regex(/^b\d$/), area: areaSchema }).strict();
const standard = componentIdSchema.refine((id): id is Exclude<typeof id, "chart" | "free"> => id !== "chart" && id !== "free");
const binding = z.union([pointerSchema, refIdSchema, z.array(quoteIdSchema).min(1), assetIdSchema]);
export const componentBlockSchema = block.extend({
  component: standard, variant: z.string().optional(), data: z.record(binding), text: z.record(textSchema).optional(),
}).superRefine((b, ctx) => {
  const contract = components[b.component];
  if (b.variant && !contract.variants.includes(b.variant)) ctx.addIssue({ code: "custom", message: "Invalid variant" });
  const inputs = Object.values(b.data);
  if (!inputs.length && !Object.keys(b.text ?? {}).length)
    ctx.addIssue({ code: "custom", message: "Empty component" });
  for (const value of inputs) {
    const kind = Array.isArray(value) ? "quotes" : value.startsWith("a_") ? "asset" : value.includes(".") ? "pointer" : "table";
    if (!contract.accepts.includes(kind) || (Array.isArray(value) && (value.length > contract.max || value.length < contract.min && contract.accepts[0] === "quotes")))
      ctx.addIssue({ code: "custom", message: "Invalid component data" });
  }
  for (const [key, value] of Object.entries(b.text ?? {})) {
    const field = key.replace(/_\d+$/, "");
    const max = contract.text[field];
    if (!Object.hasOwn(contract.text, field) || Array.from(value.replace(/\{\{ref:[^{}]+\}\}/g, "x")).length > max!)
      ctx.addIssue({ code: "custom", message: "Invalid text field", path: ["text", key] });
  }
});
export const chartBlockSchema = block.extend({ component: z.literal("chart"), chart: z.lazy(() => chartSpecSchema) });
export const freeBlockSchema = block.extend({ component: z.literal("free"), html: z.string().min(1), reason: z.string().min(1).max(140) });
export const blockSchema = z.union([chartBlockSchema, freeBlockSchema, componentBlockSchema]);
export type ComponentBlock = z.infer<typeof componentBlockSchema>;
export type ChartBlock = z.infer<typeof chartBlockSchema>;
export type FreeBlock = z.infer<typeof freeBlockSchema>;
export type Block = z.infer<typeof blockSchema>;
export const slideSchema = z.object({
  id: slideIdSchema, chapter: z.string().regex(/^c\d+$/).optional(), claims: z.array(z.string().regex(/^h\d+$/)).optional(),
  layout: layoutSchema, title: textSchema, title_kind: z.enum(["datos", "hallazgo"]),
  blocks: z.array(blockSchema).min(1).max(6), footnote: z.object({ extra: textSchema.optional() }).strict().optional(),
  image: assetIdSchema.optional(), background: z.union([z.enum(["tema", "ninguno"]), assetIdSchema]).optional(),
  notes: z.string().optional(),
}).strict().superRefine(({ layout, blocks, title, footnote }, ctx) => {
  const areas: Area[] = layouts[layout];
  const used = new Map<string, number>();
  const ids = new Set<string>();
  for (const b of blocks) {
    if (!areas.includes(b.area) || ids.has(b.id)) ctx.addIssue({ code: "custom", message: "Invalid area or duplicate block " + b.id });
    ids.add(b.id);
    const key = layout === "rows" ? "rows" : b.area;
    const total = (used.get(key) ?? 0) + components[b.component].height[b.area];
    if (total > 12) ctx.addIssue({ code: "custom", message: b.area + " exceeds budget by " + (total - 12) });
    used.set(key, total);
  }
  for (const [value, max] of [[title, 110], [footnote?.extra, 140]] as const) {
    if (value && Array.from(value.replace(/\{\{ref:[^{}]+\}\}/g, "x")).length > max)
      ctx.addIssue({ code: "custom", message: "limite_campo" });
  }
});
export type Slide = z.infer<typeof slideSchema>;
export const pageSchema = z.object({ slides: z.array(slideSchema).min(1).max(120)
  .refine(slides => new Set(slides.map(s => s.id)).size === slides.length) }).strict();
export type Page = z.infer<typeof pageSchema>;
