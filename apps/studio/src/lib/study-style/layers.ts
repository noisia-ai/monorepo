import { z } from "zod";
import {
  layerRows,
  descendantLayers,
  type ChildRow,
  saveRevision,
  styleTransaction,
  type LayerRow,
  type StyleScope,
  type Store,
} from "@noisia/db/study-book/style-layers";
import { capaNoisiaBase, layerOrder, resolveLayers, themeTokensSchema, type ThemeLayer } from "../study-spec/theme";
import { checkedRule, effectiveRules } from "./rules";

export const levels = { noisia: "noisia", organizacion: "organization", marca: "brand", estudio: "study" } as const;
export type Layer = keyof typeof levels;
export const layerName = z.enum(layerOrder);
const extras = z
  .object({
    contact: z.string().max(90),
    accent: z.enum(["ink", "teal"]),
    icons: z.enum(["research", "delivery"]),
    legacyLogo: z.enum(["faro", "noisia"]),
    seed: z.number().int().nonnegative().safe(),
    blur: z.number().min(5).max(100),
    strength: z.number().min(0).max(2),
    fringe: z.tuple([z.string().regex(/^#[a-f0-9]{6}$/i), z.string().regex(/^#[a-f0-9]{6}$/i)]),
  })
  .partial();
const tokens = themeTokensSchema
  .extend({ ...extras.shape, firma: z.string().max(70).optional() })
  .strict()
  .superRefine((value, ctx) => {
    if (
      (value.image?.style?.length ?? 0) > 300 ||
      (value.image?.count ?? 0) > 15 ||
      (value.palette?.series?.length ?? 0) > 40
    )
      ctx.addIssue({ code: "custom", message: "theme_too_large" });
  });
const lock = z
  .string()
  .regex(
    /^(?:logo|co_brand|firma|contact|accent|icons|backgrounds|seed|blur|strength|fringe|palette(?:\.(?:background|ink|muted|up|down|series))?|image(?:\.(?:style|count|no_photos))?|rules(?:\.[\w-]{1,64})?)$/,
  );
export const changes = z
  .object({
    tokens: tokens.optional(),
    rules: z.array(checkedRule).max(100).optional(),
    locks: z.array(lock).max(120).optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0);
export type Changes = z.infer<typeof changes>;
export type Snapshot = ThemeLayer & { tokens: z.infer<typeof tokens>; revision: number };
export function snapshot(row: LayerRow): Snapshot {
  const layer = layerOrder.find((l) => levels[l] === row.scope)!;
  return {
    layer,
    revision: row.revision,
    tokens: tokens.parse(row.tokens),
    rules: row.rules.map((r) => checkedRule.parse(r)),
    locks: row.locks,
  };
}
export function luminance(color: string) {
  const rgb = [1, 3, 5]
    .map((i) => parseInt(color.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return rgb[0]! * 0.2126 + rgb[1]! * 0.7152 + rgb[2]! * 0.0722;
}
export function resolveStyle(layers: readonly Snapshot[]) {
  const locked = new Set<string>();
  const settings: z.infer<typeof extras> = {};
  const ordered = layerOrder.flatMap((l) => layers.filter((row) => row.layer === l));
  const base = ordered.map(({ layer, tokens, rules, locks }) => {
    const extension = extras.parse(tokens);
    const plain = { ...tokens };
    for (const [k, v] of Object.entries(extension)) {
      if (!locked.has(k)) Object.assign(settings, { [k]: v });
      Reflect.deleteProperty(plain, k);
    }
    if (extension.accent && !locked.has("accent") && !plain.palette?.series) {
      const palette = capaNoisiaBase.tokens!.palette!;
      plain.palette = {
        ...plain.palette,
        series: [extension.accent === "ink" ? palette.ink! : palette.up!, ...palette.series!.slice(1)],
      };
    }
    locks?.forEach((k) => locked.add(k));
    return { layer, tokens: plain, rules, locks };
  });
  const theme = resolveLayers([capaNoisiaBase, ...base]);
  const bg = luminance(theme.palette.background);
  for (const field of ["ink", "muted"] as const) {
    const fg = luminance(theme.palette[field]);
    if ((Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05) < 4.5) throw Error("contrast");
  }
  return { theme, settings, rules: effectiveRules(base), locks: [...locked] };
}
// An invalid historical palette must never drop the white-label mark, rules or locks.
export function readStyle(rows: readonly Snapshot[]): ReturnType<typeof resolveStyle> {
  try {
    return resolveStyle(rows);
  } catch (error) {
    if (!(error instanceof Error) || error.message !== "contrast" || !rows.length) throw error;
    const parents = rows.slice(0, -1);
    const parent = readStyle(parents);
    const sanitized = rows.map((row) => ({ ...row, tokens: { ...row.tokens, palette: undefined } }));
    const resolved = resolveStyle(sanitized);
    return { ...resolved, theme: { ...resolved.theme, palette: parent.theme.palette } };
  }
}

export class DescendantContrast extends Error {
  constructor(readonly brandName: string | null) {
    super("contrast");
  }
}
export function validateDescendants(base: Snapshot[], children: ChildRow[]) {
  const organizations = new Map<string, Snapshot[]>();
  const brands = new Map<string, Snapshot[]>();
  for (const child of children) {
    const inherited =
      (child.brand_id ? brands.get(child.brand_id) : undefined) ?? organizations.get(child.organization_id) ?? base;
    const branch = [...inherited, snapshot(child)];
    try {
      effectiveRules(branch, true);
      resolveStyle(branch);
    } catch (error) {
      if (error instanceof Error && error.message === "contrast") throw new DescendantContrast(child.brand_name);
      throw error;
    }
    if (child.scope === "organization") organizations.set(child.organization_id, branch);
    if (child.scope === "brand") brands.set(child.brand_id!, branch);
  }
}

export function prepareRevision(rows: Snapshot[], layer: Layer, raw: unknown, replace = false) {
  const patch = changes.parse(raw);
  const current = rows.find((r) => r.layer === layer);
  if (!replace && patch.tokens?.legacyLogo !== undefined) throw Error("invalid_token");
  const parents = rows.filter((r) => layerOrder.indexOf(r.layer) < layerOrder.indexOf(layer));
  const locked = readStyle(parents).locks;
  const previous = replace ? {} : (current?.tokens ?? {});
  const next = { ...previous, ...patch.tokens };
  for (const k of ["palette", "image"] as const) {
    if (patch.tokens?.[k]) Object.assign(next, { [k]: { ...previous[k], ...patch.tokens[k] } });
  }
  const rules = patch.rules ?? current?.rules ?? [];
  if (
    rules.some((r) => r.layer !== layer || r.status !== "aprobada") ||
    new Set(rules.map((r) => r.id)).size !== rules.length
  )
    throw Error("wrong_layer");
  const candidate: Snapshot = {
    layer,
    revision: (current?.revision ?? 0) + 1,
    tokens: next,
    rules,
    locks: patch.locks ?? current?.locks ?? [],
  };
  const read = (row: Snapshot | undefined, path: string) => {
    const [group, field] = path.split(".");
    if (group === "rules") return field ? row?.rules.find((r) => r.id === field) : (row?.rules ?? []);
    const value = Reflect.get(row?.tokens ?? {}, group!);
    return field ? value?.[field] : value;
  };
  for (const key of locked) {
    if (JSON.stringify(read(current, key)) !== JSON.stringify(read(candidate, key))) throw Error("locked");
    if ((key === "palette" || key === "palette.series") && current?.tokens.accent !== candidate.tokens.accent)
      throw Error("locked");
  }
  effectiveRules([...parents, candidate], true);
  const preview = resolveStyle([...parents, candidate]);
  return { candidate, preview };
}

export async function changeLayer(
  pool: Store,
  scope: StyleScope,
  layer: Layer,
  expected: number,
  change: Changes | number,
  reason: string,
) {
  const adminOnly =
    layer === "noisia" ||
    layer === "organizacion" ||
    (typeof change !== "number" && (change.locks !== undefined || change.rules !== undefined));
  return styleTransaction(pool, scope, (db) => saveLayer(db, scope, layer, expected, change, reason), false, adminOnly);
}

export async function saveLayer(
  db: Parameters<typeof layerRows>[0],
  scope: StyleScope,
  layer: Layer,
  expected: number,
  change: Changes | number,
  reason: string,
) {
  const restore =
    typeof change === "number"
      ? (await layerRows(db, scope, true)).find((r) => r.scope === levels[layer] && r.revision === change)
      : null;
  const base: Snapshot[] = [];
  const revision = await saveRevision(db, scope, levels[layer], expected, (rows) => {
    if (typeof change === "number" && !restore) throw Error("invalid_revision");
    const latest = rows.map(snapshot);
    const { candidate } = prepareRevision(
      latest,
      layer,
      restore ? { tokens: restore.tokens, rules: restore.rules, locks: restore.locks } : change,
      !!restore,
    );
    base.push(...latest.filter((r) => layerOrder.indexOf(r.layer) < layerOrder.indexOf(layer)), candidate);
    return {
      tokens: candidate.tokens,
      rules: candidate.rules,
      locks: candidate.locks ?? [],
      reason: reason.trim().slice(0, 500),
    };
  });
  validateDescendants(base, await descendantLayers(db, scope, levels[layer]));
  return revision;
}
