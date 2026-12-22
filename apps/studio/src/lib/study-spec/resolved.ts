import { z } from "zod";
import { resolvedStoriesSchema as buildResolved } from "../study-stories/schema";
import { chartSpecSchema } from "./chart";
import { areaSchema, componentIdSchema } from "./components";
import { columnSchema, dimensionSchema, flagsSchema } from "./dataset";
import { localeSchema } from "./format";
import { layoutSchema, slideIdSchema } from "./page";
import { resolvedThemeSchema } from "./theme";

export const resolvedValueSchema = z.object({ value: z.number().finite().nullable(), text: z.string() }).strict();
export type ResolvedValue = z.infer<typeof resolvedValueSchema>;
export const resolvedTableSchema = z.object({
  columns: z.array(columnSchema.omit({ format: true }).extend({ label: z.string() })),
  rows: z.array(z.record(z.union([dimensionSchema, resolvedValueSchema, z.null()]))).max(200),
  base: z.string().min(1), drill: z.record(z.string().regex(/^\d+$/), z.string()).optional(), flags: flagsSchema.optional(),
}).strict();
export type ResolvedTable = z.infer<typeof resolvedTableSchema>;
export const resolvedQuoteSchema = z.object({
  text: z.string(), translation: z.string().optional(), network: z.string(), date: z.string(), url: z.string().optional(),
  country: z.string().optional(), author: z.string().optional(),
}).strict();
export type ResolvedQuote = z.infer<typeof resolvedQuoteSchema>;
const line = z.object({ x: z.number().optional(), y: z.number().optional() }).strict();
export const resolvedChartSchema = chartSpecSchema.omit({ data: true, title: true, options: true }).extend({
  title: z.string(), table: resolvedTableSchema,
  options: chartSpecSchema.shape.options.unwrap().extend({ reference_line: line.optional() }).optional(),
});
export type ResolvedChart = z.infer<typeof resolvedChartSchema>;
export const resolvedBlockSchema = z.object({
  id: z.string().regex(/^b\d$/), area: areaSchema, component: componentIdSchema, variant: z.string().optional(),
  values: z.record(resolvedValueSchema), tables: z.record(resolvedTableSchema), quotes: z.record(z.array(resolvedQuoteSchema)),
  assets: z.record(z.string()), text: z.record(z.string()), chart: resolvedChartSchema.optional(), html: z.string().optional(),
}).strict();
export type ResolvedBlock = z.infer<typeof resolvedBlockSchema>;
export const resolvedSlideSchema = z.object({
  id: slideIdSchema, chapter: z.string().optional(), layout: layoutSchema, title: z.string().min(1).max(110),
  title_kind: z.enum(["datos", "hallazgo"]), blocks: z.array(resolvedBlockSchema).min(1).max(6),
  photoBox:z.tuple([z.number().int().min(0),z.number().int().min(0),z.number().int().max(1920),z.number().int().max(1080)])
    .refine(([x,y,r,b])=>x<r && y<b).optional(),
  editionLabel:z.string().optional(), footnote: z.string(), image: z.string().optional(), background: z.string().optional(),
}).strict();
export type ResolvedSlide = z.infer<typeof resolvedSlideSchema>;
export const resolvedPageSchema = z.object({
  language: localeSchema, theme: resolvedThemeSchema, slides: z.array(resolvedSlideSchema).min(1).max(120),
}).strict();
export type ResolvedPage = z.infer<typeof resolvedPageSchema>;
export const resolvedStoriesSchema = buildResolved(resolvedValueSchema, resolvedChartSchema);
export type ResolvedStories = z.infer<typeof resolvedStoriesSchema>;
export type ResolvedScene = ResolvedStories["stories"][number]["scenes"][number];
