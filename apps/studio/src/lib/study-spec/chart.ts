import { z } from "zod";
import { columnName, localKey, pointerSchema, refIdSchema, strayDigits } from "./ref";
import { dataToolNameSchema, dataTools } from "./tools";
import { assertClientSafe } from "./privacy";
import type { Dataset } from "./dataset";

const encoding = z.object({
  x: columnName, y: columnName, label: columnName, color: columnName, size: columnName,
  series: columnName, panel: columnName, time: columnName, value: columnName,
}).partial().strict();
type Channel = keyof z.infer<typeof encoding>;
type Requirement = Partial<Record<Channel, "dimension" | "measure" | "time">>;
type Limits = { rows?: number; points?: number; series?: number; panels?: number; labels?: number;
  x?: number; y?: number; nodes?: number; levels?: number; columns?: number; horizontal?: boolean; peak?: boolean };
function chart(required: Requirement, page: Limits, mobile: Limits | null) {
  return { required, page, mobile, available: true, story: mobile !== null, read: true, print: true, reason: mobile ? "" : "Use a bar chart in stories" };
}
const category = { label: "dimension", value: "measure" } as const;
const trend = { time: "time", value: "measure" } as const;
const matrix = { x: "dimension", y: "dimension", value: "measure" } as const;
const points = { x: "measure", y: "measure" } as const;
const bars = { rows: 7, horizontal: true };
const lines = { points: 13, series: 2, peak: true };
export const charts = {
  bar: chart(category, { rows: 16 }, bars),
  diverging: chart(category, { rows: 16 }, bars),
  lollipop: chart(category, { rows: 16 }, bars),
  line: chart(trend, { points: 36, series: 5 }, lines),
  area: chart(trend, { points: 36, series: 5 }, lines),
  small_multiples: chart({ ...trend, panel: "dimension" }, { panels: 8 }, { panels: 4 }),
  scatter: chart(points, { rows: 60 }, { rows: 12, labels: 5 }),
  bubble: chart({ ...points, size: "measure" }, { rows: 60 }, { rows: 12, labels: 5 }),
  pie: chart(category, { rows: 5 }, { rows: 4 }),
  waffle: chart(category, { rows: 5 }, { rows: 4 }),
  heatmap: chart(matrix, { x: 10, y: 17 }, { x: 5, y: 4 }),
  sankey: chart(matrix, { nodes: 16, levels: 3 }, { nodes: 8, levels: 2 }),
  funnel: chart(category, { rows: 7 }, { rows: 7 }),
  treemap: chart(category, { rows: 24, levels: 2 }, { rows: 7, levels: 2 }),
  table: chart({}, { rows: 15, columns: 8 }, { rows: 5, columns: 3 }),
  map: chart(category, { rows: 32 }, { rows: 32, labels: 3 }),
  kpi: chart({ value: "measure" }, { rows: 1 }, { rows: 1 }),
  slope: chart({ label: "dimension", ...points }, { rows: 10 }, { rows: 5 }),
  timeline: chart({ time: "time", label: "dimension" }, { rows: 8 }, { rows: 4 }),
};
export type ChartType = keyof typeof charts;
export const forbiddenCharts = { radar: "bar", "3d": "bar", gauge: "kpi", dual_axis: "small_multiples", word_cloud: "bar" } satisfies Record<string, ChartType>;
export const chartTypeSchema = z.enum(Object.keys(charts) as [ChartType, ...ChartType[]]);
const axis = z.union([z.number().finite(), pointerSchema]);
export const chartSpecSchema = z.object({
  type: chartTypeSchema, variant: z.string().optional(),
  data: z.union([z.object({ ref: refIdSchema }).strict(),
    z.object({ tool: z.lazy(() => dataToolNameSchema), params: z.record(z.unknown()) }).strict()
      .refine(d => dataTools[d.tool].input.safeParse(d.params).success, "Invalid data tool parameters")]),
  encoding,
  options: z.object({
    sort: z.enum(["desc", "asc", "none"]), limit: z.number().int().min(1).max(200),
    highlight: z.object({ key: localKey }).strict(), reference_line: z.object({ x: axis, y: axis }).partial().strict(),
  }).partial().strict().optional(),
  title: z.object({ text: z.string().min(1), kind: z.enum(["datos", "hallazgo"]) }).strict(),
}).strict();
export type ChartSpec = z.infer<typeof chartSpecSchema>;
export type ChartValidation = "ok" | { error: string; suggestion: ChartType };

export function validateChart(spec: ChartSpec, dataset: Dataset, options: {
  surface: "page" | "story"; literals?: string[]; minBase?: number;
}): ChartValidation {
  const { type, encoding: enc } = spec;
  const fail = (error: string, suggestion: ChartType = "table") => ({ error, suggestion });
  if (!Object.hasOwn(charts, type)) return fail("unsupported", forbiddenCharts[type as keyof typeof forbiddenCharts]);
  const { required, page, mobile } = charts[type];
  const limits = options.surface === "page" ? page : mobile;
  if (!limits) return fail("unsupported_surface", "bar");
  if ("ref" in spec.data && spec.data.ref !== dataset.ref) return fail("wrong_dataset");
  if (type === "kpi" && dataset.total_rows > 1) return fail("limites_tipo", "bar");
  if (type === "funnel" && dataset.base.label === "conversacion_recolectada") return fail("embudo_conteos", "kpi");
  if (type === "map" && (dataset.base.markets.length !== 1 || dataset.base.markets[0] !== "MX")) return fail("market", "bar");
  if (Object.values(spec.options?.reference_line ?? {}).some(v => typeof v === "number")) return fail("cifra_tecleada");
  try {
    if (strayDigits(spec.title.text, options.literals ?? []).length) return fail("cifra_tecleada");
  } catch { return fail("ref_resuelve"); }
  const { rows, columns } = dataset;
  const column = (key: string | undefined) => columns.find(c => c.name === key);
  if (Object.values(enc).some(key => !column(key))) return fail("unknown_column");
  for (const [channel, role] of Object.entries(required)) {
    const c = column(enc[channel as Channel]);
    if (role === "time") {
      if (c?.role !== "dimension" || !["month", "date"].includes(c.type)) return fail("time_required", "bar");
    } else if (c?.role !== role) return fail("missing_" + channel);
  }
  const distinct = (channel: Channel) => {
    const key = enc[channel];
    return new Set(key ? rows.map(row => row[key]).flatMap(v => v && typeof v === "object" ? [v.k] : []) : []);
  };
  for (const key of [enc.series, enc.panel, enc.label]) {
    if (key && column(key)?.role !== "dimension") return fail("dimension_required");
  }
  if (!rows.length) return fail("empty");
  if ((type === "scatter" || type === "bubble") && rows.length < 6) return fail("too_few_points", "bar");
  if ((limits.rows && rows.length > limits.rows) || (limits.columns && columns.length > limits.columns) ||
      (limits.points && distinct("time").size > limits.points) || (limits.series && distinct("series").size > limits.series) ||
      (limits.panels && distinct("panel").size > limits.panels) || (limits.x && distinct("x").size > limits.x) ||
      (limits.y && distinct("y").size > limits.y)) return fail("limites_tipo", type === "pie" || type === "waffle" ? "bar" : "table");
  if (type === "sankey") {
    const x = distinct("x"), y = distinct("y");
    if (new Set([...x, ...y]).size > limits.nodes! || (limits.levels === 2 && [...x].some(k => y.has(k)))) return fail("limites_tipo");
  }
  // Only explicit per-point counts can establish a numeric base. No denominator belongs in the payload.
  const ratio = columns.some(c => c.type === "ratio" || c.unit === "percent" || ["pct", "pct1"].includes(c.format));
  const counts = columns.filter(c => c.unit === "mentions" || c.name === "mentions");
  if (ratio && !counts.length && !dataset.flags?.includes("base_chica")) return fail("base_chica");
  for (const row of rows) {
    for (const c of counts) {
      const n = row[c.name];
      if (typeof n !== "number") continue;
      if (type === "kpi" && enc.value === "mentions" && (c.name === "anterior" || n === 0)) continue;
      if (n === 0 && ["up","down","tension"].includes(c.name)) continue;
      if (n < 5) return fail("celda_menor_5");
      if (ratio && n < (options.minBase ?? 30) && !dataset.flags?.includes("base_chica")) return fail("base_chica");
    }
    for (const cell of Object.values(row)) {
      if (cell && typeof cell === "object") {
        if (/@|https?:|www\.|\bt\d{2,}\b/i.test(cell.l)) return fail("private_label");
        try { assertClientSafe(cell.l); } catch { return fail("private_label"); }
      }
    }
  }
  return "ok";
}
