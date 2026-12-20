import { validateChart, type ChartSpec, type ChartValidation } from "../study-spec/chart";
import { assertClientSafe } from "../study-spec/privacy";
import type { Dataset } from "../study-spec/dataset";
import type { Finding } from "../study-spec/gates";
import type { ResolvedTheme } from "../study-spec/theme";
import type { ResolvedChart } from "../study-spec/resolved";
import { key, label, number, type Surface } from "./chart-data";
import { regions } from "./geo";

export function validateResolvedChart(chart: ResolvedChart, surface: Surface): ChartValidation {
  const { table, encoding, type } = chart;
  const fail = (error: string, suggestion: "bar" | "table" = "table") => ({ error, suggestion });
  try { assertClientSafe(chart); } catch { return fail("private_label"); }
  if (table.columns.some(c => /@|https?:|www\./i.test(c.label)) ||
    table.rows.some(row => Object.values(row).some(v => /@|https?:|www\./i.test(label(v))))) return fail("private_label");
  if (type === "map" && table.rows.some(row => !regions.has(label(row[encoding.label!])))) return fail("market", "bar");
  if (type === "funnel" && /conversación recolectada|collected conversation|sample|muestra|procesad|analizad|processed|analyzed/i.test(
    [table.base, ...table.rows.map(row => label(row[encoding.label!]))].join(" "))) return fail("embudo_conteos", "bar");
  if (type === "sankey") {
    const links = table.rows.map(row => [key(row[encoding.x!]), key(row[encoding.y!])] as const);
    const tooDeep = (node: string, depth: number): boolean =>
      depth > (surface === "story" ? 2 : 3) || links.some(([a, b]) => a === node && tooDeep(b, depth + 1));
    if (links.some(([a]) => tooDeep(a, 1))) return fail("limites_tipo");
  }
  if (["pie", "waffle", "treemap", "sankey", "funnel"].includes(type)) {
    const values = table.rows.map(row => number(row[encoding.value!]));
    if (values.some(n => n === null || n < 0) || !values.some(n => n! > 0)) return fail("invalid_weight", "bar");
  }
  // Resolved tables deliberately omit identity, period, tools and structured
  // provenance. Recheck shape and cell rules only. The original spec and
  // market are checked separately by chartGates before resolution.
  const dataset: Dataset = {
    ref: "", base: { label: "contexto", subject: "", period: { from: "", to: "" }, markets: type === "map" ? ["MX"] : [] },
    columns: table.columns.map(c => ({ ...c, format: c.type === "ratio" ? "pct" : "entero" })),
    rows: table.rows.map(row => Object.fromEntries(Object.entries(row).map(([k, v]) => [k, v && "value" in v ? v.value : v]))),
    total_rows: table.rows.length, flags: table.flags,
  };
  return validateChart({ type, encoding, data: { ref: dataset.ref }, title: { text: "", kind: "datos" } }, dataset, { surface });
}

type Inspection = {
  xAxis?: { min?: number; type?: string }; yAxis?: { min?: number; type?: string };
  legend?: { show?: boolean; data?: string[] }; series?: { name?: string; color?: string }[];
};
export function chartGates(spec: ChartSpec, data: Dataset, context: {
  surface: Surface; lamina: string; bloque?: string; literals?: string[]; minBase?: number;
  option?: Inspection; theme?: ResolvedTheme;
}): Finding[] {
  const { lamina, bloque, option, theme } = context;
  const findings: Finding[] = [];
  function add(id: Finding["id"], detalle: string, arreglo: string) {
    findings.push({ id, grupo: "grafica", severidad: "bloquea", lamina, bloque, detalle, arreglo });
  }
  const check = validateChart(spec, data, context);
  if (check !== "ok") add(check.error === "limites_tipo" ? "limites_tipo" : "tipo_cuenta", check.error, "Try " + check.suggestion);
  if (option) {
    if (["bar", "area", "diverging"].includes(spec.type) &&
      [option.xAxis, option.yAxis].some(axis => axis?.type === "value" && (axis.min ?? 0) > 0))
      add("eje_cero", "Truncated axis", "Include zero on the value axis.");
    if (option.legend?.show && (option.legend.data?.length ?? option.series?.length ?? 0) < 2)
      add("leyenda", "Single series", "Remove the redundant legend.");
    const roles = new Map<string, string>();
    for (const series of option.series ?? []) {
      if (!series.color || !series.name) continue;
      if (roles.has(series.color) && roles.get(series.color) !== series.name)
        add("color_un_uso", "Ambiguous series color", "Use distinct colors for different series.");
      roles.set(series.color, series.name);
      if (series.color === theme?.palette.down && !/down|desmotiva|freno|alert|barrier/i.test(series.name))
        add("rojo_desmotiva", "Unrelated red", "Reserve red for barriers or alerts.");
    }
  }
  return findings;
}
