import { z } from "zod";
import { quoteText } from "@noisia/db/study-book/quote-text";
import { storyQuoteLimit, sceneTypeSchema, storiesSchema as buildStories, storyKindSchema } from "../study-stories/schema";
import { countrySchema, periodSchema } from "./base";
import { chartSpecSchema } from "./chart";
import { imageStyle } from "./image-plan";
import { localeSchema } from "./format";
import { pageSchema, slideIdSchema, textSchema, validateText } from "./page";
import { assertionSchema, pointerSchema, quoteIdSchema, refValueSchema } from "./ref";
import { dataToolNameSchema, dataTools } from "./tools";

export type { StoryKind, SceneType } from "../study-stories/schema";
const phrase = z.string().trim().min(1);
export const sourceKindSchema = z.enum(["corpus", "topicos", "estudio", "menciones", "citas", "engagement",
  "sentimiento", "busquedas", "resenas", "anuncios", "geo", "contexto", "marca"]);
export type SourceKind = z.infer<typeof sourceKindSchema>;
export const dataNeedSchema = z.object({
  tool: z.lazy(() => dataToolNameSchema), params: z.record(z.unknown()), why: phrase,
}).strict();
export type DataNeed = z.infer<typeof dataNeedSchema>;
const text = z.lazy(() => textSchema);
const chapter = z.string().regex(/^c\d+$/), claim = z.string().regex(/^h\d+$/);
export const planSchema = z.object({
  status: z.enum(["propuesto", "aprobado"]),
  questions: z.array(z.object({ id: z.string().regex(/^q\d+$/), text: phrase }).strict()),
  chapters: z.array(z.object({ id: chapter, question: phrase, claim: text, proof: z.array(dataNeedSchema), sources: z.array(sourceKindSchema) }).strict()),
  empty: z.array(z.object({ question: phrase, reason: phrase }).strict()),
  image_style: imageStyle,
  literals: z.array(phrase.regex(/\p{L}/u)), logos: z.array(z.object({ brand: phrase, source: z.enum(["aprobado", "texto"]) }).strict()),
}).strict();
export type Plan = z.infer<typeof planSchema>;
export const findingsSchema = z.object({
  claims: z.array(z.object({ id: claim, chapter, text: text, kind: z.enum(["medido", "direccional", "contexto"]),
    refs: z.array(pointerSchema), quotes: z.array(quoteIdSchema), asserts: z.array(assertionSchema) }).strict()),
  three: z.object({ repeat: text, obvious: text, cannot: text }).strict(),
}).strict();
export type Findings = z.infer<typeof findingsSchema>;
export const storyListSchema = z.object({
  status: z.enum(["propuesta", "aprobada"]),
  items: z.array(z.object({ id: phrase, kind: storyKindSchema, question: phrase, claim,
    scenes: z.array(z.object({ type: sceneTypeSchema, from_slide: z.lazy(() => slideIdSchema) }).strict()) }).strict()),
}).strict();
export type StoryList = z.infer<typeof storyListSchema>;
// Keep the wire limit. Only expand a too-long encoded input when the result
// is stable across repeated parses of the same revision.
export const storyLiteral = z.preprocess(value => {
  if (typeof value !== "string" || value.trim().length <= storyQuoteLimit) return value;
  const decoded = quoteText(value);
  return decoded === quoteText(decoded) ? decoded : value;
}, z.string().trim().min(1).max(storyQuoteLimit));
export const storiesSchema = buildStories(refValueSchema, z.lazy(() => chartSpecSchema), storyLiteral);
export type Stories = z.infer<typeof storiesSchema>;
export type Scene = Stories["stories"][number]["scenes"][number];
export type ChartScene = Extract<Scene, { type: "chart" }>;
export type TextScene = Exclude<Scene, ChartScene>;

export const studyDocumentSchema = z.object({
  version: z.literal("study-agent-v1"),
  edition: z.object({ language: localeSchema, markets: z.array(countrySchema), period: periodSchema,
    verbs: z.object({ up: phrase, down: phrase }).strict() }).strict(),
  // Keep archived revisions readable. Only planSchema can accept a new proposal.
  plan: planSchema.extend({ image_style: z.union([imageStyle,
    z.object({ scenes: z.array(phrase), count: z.number().int().nonnegative() }).strict(),
  ]) }), findings: findingsSchema, page: z.lazy(() => pageSchema),
  story_list: storyListSchema.optional(), stories: storiesSchema.optional(),
  stale: z.array(z.object({ slide: z.lazy(() => slideIdSchema), scenes: z.array(phrase) }).strict()).optional(),
}).strict().superRefine(({ plan, findings, page, stories }, ctx) => {
  function check(text: string, title = false, method = false, allowEyebrow = false) {
    const message = validateText(text, { literals: plan.literals, title, method });
    if (message !== "ok" && !(allowEyebrow && message === "eyebrow")) ctx.addIssue({ code: "custom", message });
  }
  for (const chapter of plan.chapters) {
    check(chapter.claim);
    for (const need of chapter.proof) {
      if (!dataTools[need.tool].input.safeParse(need.params).success)
        ctx.addIssue({ code: "custom", message: "Invalid data tool parameters" });
    }
  }
  findings.claims.forEach(c => check(c.text));
  Object.values(findings.three).forEach(t => check(t));
  for (const slide of page.slides) {
    const method = slide.blocks.some(b => b.component === "method");
    check(slide.title, true, method);
    if (slide.footnote?.extra) check(slide.footnote.extra, false, method);
    for (const b of slide.blocks) {
      if (b.component === "chart") check(b.chart.title.text, true);
      else if (b.component === "free") check(b.html);
      else Object.values(b.text ?? {}).forEach(t => check(t, false, b.component === "method", b.component === "cover" || b.component === "chapter_divider"));
    }
  }
  for (const story of stories?.stories ?? []) {
    check(story.title, true);
    for (const scene of story.scenes) {
      switch (scene.type) {
        case "chart":
          check(scene.focus);
          if ("title" in scene.spec) check(scene.spec.title.text, true);
          break;
        case "hook": case "takeaway": check(scene.text); break;
        case "bet": check(scene.text); if (scene.precedent) check(scene.precedent); break;
        case "cover": check(scene.title, true); if (scene.subtitle) check(scene.subtitle); break;
        case "closing": check(scene.answer); break;
        case "stat": check(scene.label); if (scene.context) check(scene.context); break;
        case "tension": check(scene.want); check(scene.but); break;
        case "empty": scene.bubbles.forEach(t => check(t)); break;
        case "answers": scene.items.forEach(item => check(item.label)); break;
        case "split": check(scene.left.label); check(scene.right.label); if (scene.caption) check(scene.caption); break;
        // Public quotes are checked against their originals. Base notes carry dates.
      }
    }
  }
});
export type StudyDocument = z.infer<typeof studyDocumentSchema>;
