import { z } from "zod";

export const storyKindSchema = z.enum(["apertura", "capitulo", "climax", "cierre"]);
export type StoryKind = z.infer<typeof storyKindSchema>;
export const sceneTypeSchema = z.enum(["hook", "stat", "split", "tension", "quote", "takeaway", "cover", "base",
  "answers", "post", "empty", "bet", "closing", "chart"]);
export type SceneType = z.infer<typeof sceneTypeSchema>;
const text = (max: number) => z.string().trim().min(1).max(max);
const from_slide = z.string().regex(/^s\d{2,3}$/);
const source = { from_slide }, note = text(140);
export const storyQuoteLimit = 260;
const suffix = z.string().max(6).default("");

// Both compositions share the scene vocabulary. Only Studio supplies the value and chart contracts.
export function buildStoriesSchema<V extends z.ZodTypeAny, C extends z.ZodTypeAny>(
  value: V, spec: C, resolved = false, literal: z.ZodType<string, z.ZodTypeDef, unknown> = text(storyQuoteLimit),
) {
  const quote = { text: literal, translation: literal.optional(), platform: text(30), meta: text(60).optional() };
  const side = z.object({ label: text(80), value, suffix }).strict();
  const scene = z.discriminatedUnion("type", [
    z.object({ type: z.literal("hook"), ...source, text: text(90) }).strict(),
    z.object({ type: z.literal("stat"), ...source, value, suffix, label: text(110), context: text(140).optional(), note }).strict(),
    z.object({ type: z.literal("split"), ...source, left: side, right: side, caption: text(140).optional(), note }).strict(),
    z.object({ type: z.literal("tension"), ...source, want: text(90), but: text(90), value: value.nullish(), note: note.optional() }).strict(),
    z.object({ type: z.literal("quote"), ...source, ...quote }).strict(),
    z.object({ type: z.literal("takeaway"), ...source, text: text(140) }).strict(),
    z.object({ type: z.literal("cover"), ...source, title: text(90), subtitle: text(110).optional() }).strict(),
    z.object({ type: z.literal("base"), ...source, value, networks: z.array(text(30)).min(1).max(6), note }).strict(),
    z.object({ type: z.literal("answers"), ...source, items: z.array(side).min(1).max(3), note }).strict(),
    z.object({ type: z.literal("post"), ...source, ...quote, url: z.string().url().optional() }).strict(),
    z.object({ type: z.literal("empty"), ...source, value, bubbles: z.array(text(70)).min(2).max(4), note }).strict(),
    z.object({ type: z.literal("bet"), ...source, text: text(140), value, note,
      precedent: text(110).optional(), open_field: z.literal(true).optional() }).strict(),
    z.object({ type: z.literal("closing"), ...source, answer: text(140), signature: text(70), contact: text(90).optional() }).strict(),
    z.object({ type: z.literal("chart"), ...source, spec, variant: z.literal("story"), focus: text(90), note,
      poster: (resolved ? z.string().min(1) : z.never()).optional() }).strict(),
  ]).superRefine((s, ctx) => {
    if (s.type === "post" && "url" in s && s.url && !/^https?:\/\//i.test(s.url))
      ctx.addIssue({ code: "custom", path: ["url"], message: "Use HTTP or HTTPS" });
    if (s.type === "tension" && "value" in s && s.value != null && !("note" in s && s.note))
      ctx.addIssue({ code: "custom", path: ["note"], message: "Missing base" });
  });
  const story = z.object({ id: text(64), kind: storyKindSchema, chapter: z.string().regex(/^c\d+$/).optional(),
    title: text(110), scenes: z.array(scene).min(2).max(7) }).strict();
  return z.object({ stories: z.array(story).min(1) }).strict();
}
export function storiesSchema<V extends z.ZodTypeAny, C extends z.ZodTypeAny>(value: V, chart: C, literal?: z.ZodType<string, z.ZodTypeDef, unknown>) {
  return buildStoriesSchema(value, z.union([chart, z.object({ block: z.string().regex(/^s\d{2,3}\/b\d$/) }).strict()]), false, literal);
}
export function resolvedStoriesSchema<V extends z.ZodTypeAny, C extends z.ZodTypeAny>(value: V, chart: C) {
  return buildStoriesSchema(value, chart, true);
}
