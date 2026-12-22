import { z } from "zod";
import tokens from "../../../../../packages/ui-tokens/tokens.json";
import { assetIdSchema } from "./ref";

export const layerOrder = ["noisia", "organizacion", "marca", "estudio"] as const;
const layerSchema = z.enum(layerOrder);
export const ruleSchema = z.object({
  id: z.string().min(1), layer: layerSchema, text: z.string().min(1), example: z.string().optional(),
  check: z.object({ kind: z.enum(["gate", "limit", "prompt"]), gate: z.string().optional(), params: z.record(z.unknown()).optional() }).strict(),
  status: z.enum(["propuesta", "aprobada", "descartada"]),
}).strict();
export type Rule = z.infer<typeof ruleSchema>;
const color = z.string().regex(/^#[0-9a-f]{6}$/i);
const theme = z.object({
  palette: z.object({ background: color, ink: color, muted: color, up: color, down: color, series: z.array(color).min(1) }).strict(),
  logo: z.union([z.enum(["noisia", "ninguno"]), assetIdSchema]), co_brand: assetIdSchema.nullable(), firma: z.string(),
  image: z.object({ style: z.string(), count: z.number().int().nonnegative(), no_photos: z.boolean() }).strict(),
  backgrounds: z.boolean(),
}).strict();
export const themeTokensSchema = theme.deepPartial();
export type ThemeTokens = z.infer<typeof themeTokensSchema>;
export const themeLayerSchema = z.object({
  layer: layerSchema, tokens: themeTokensSchema.optional(), rules: z.array(ruleSchema), locks: z.array(z.string()).optional(),
}).strict();
export type ThemeLayer = z.infer<typeof themeLayerSchema>;
export const resolvedThemeSchema = theme.extend({ contact:z.string().max(90).optional(), logo: z.string(), co_brand: z.string().nullable() });
export type ResolvedTheme = z.infer<typeof resolvedThemeSchema>;
const { color: colors } = tokens;
export const capaNoisiaBase: ThemeLayer = {
  layer: "noisia", rules: [], tokens: {
    palette: { background: colors.canvas, ink: colors.ink, muted: colors.muted, up: colors.teal, down: colors.coral,
      series: Object.values(tokens.chart).map(value => value === "var(--ui-color-teal)" ? colors.teal : value) },
    logo: "noisia", co_brand: null, firma: "Ferdinand Meister y David Alfaro · Fundadores · hola@noisia.ai", image: { style: "study", count: 1, no_photos: false }, backgrounds: true,
  },
};

// Locks belong to the parent. A child cannot replace a locked group or one of its leaves.
export function resolveLayers(layers: readonly ThemeLayer[]) {
  const locked = new Set<string>();
  const result: Record<string, unknown> = {};
  const ordered = layers.map(l => themeLayerSchema.parse(l)).sort((a, b) => layerOrder.indexOf(a.layer) - layerOrder.indexOf(b.layer));
  for (const layer of ordered) {
    for (const [key, value] of Object.entries(layer.tokens ?? {})) {
      if (locked.has(key) || value === undefined) continue;
      if (value && typeof value === "object") {
        const entries = Object.entries(value).filter(([field]) => !locked.has(key + "." + field));
        result[key] = { ...result[key] as object, ...Object.fromEntries(entries) };
      } else result[key] = value;
    }
    layer.locks?.forEach(key => locked.add(key));
  }
  return theme.parse(result);
}
export type ApprovalStep = "plan" | "tres_frases" | "historias";
export function approvalMode(rules: readonly Rule[], step: ApprovalStep): "automatico" | "una_vez" {
  const rule = [...rules].reverse().find(r => r.layer === "noisia" && r.status === "aprobada" && r.id === "aprobacion");
  return rule?.check.params?.[step] === "una_vez" ? "una_vez" : "automatico";
}
