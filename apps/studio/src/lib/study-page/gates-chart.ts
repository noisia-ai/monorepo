import { charts, validateChart, type ChartSpec, type ChartValidation } from "../study-spec/chart";
import { assertClientSafe } from "../study-spec/privacy";
import type { Dataset } from "../study-spec/dataset";
import type { Finding } from "../study-spec/gates";
import type { ResolvedTheme } from "../study-spec/theme";
import type { ResolvedChart } from "../study-spec/resolved";
import { calendar, timeField, hasEmail, key, label, number, points, publicLabel, validDate, type Surface } from "./chart-data";
import { regions } from "./regions";

export function validateResolvedChart(chart: ResolvedChart, surface: Surface): ChartValidation {
  const { encoding, type } = chart;
  const fail = (error: string, suggestion: "bar" | "table" = "table") => ({ error, suggestion });
  try { assertClientSafe(chart); } catch { return fail("private_label"); }
  // Check the original labels before redaction, sorting or suppression can
  // turn an email address into an apparently public name.
  if (hasEmail(chart.title) || hasEmail(chart.table.base) ||
    chart.table.columns.some(c => hasEmail(c.label)) ||
    chart.table.rows.some(row => Object.values(row).some(v => v && hasEmail("l" in v ? v.l : v.text))))
    return fail("private_label");
  if (type === "kpi" && chart.table.rows.length > 1) return fail("limites_tipo", "bar");
  const table = { ...chart.table, rows:points(chart,"en-US").map(p=>p.row) };
  const field=timeField(chart);
  if (field) {
    const group=type==="heatmap" ? (field===encoding.x ? encoding.y : encoding.x) :
      type==="small_multiples" ? encoding.panel : encoding.series;
    const seen=new Set<string>();
    for (const row of table.rows) {
      const time=key(row[field]);
      if (!validDate(time)) return fail("time_required","bar");
      const id=JSON.stringify([time,group ? key(row[group]) : ""]);
      if (type!=="timeline" && seen.has(id)) return fail("duplicate_time");
      seen.add(id);
    }
    const dates=calendar(table.rows.map(r=>key(r[field])));
    const limits=surface==="page" ? charts[type].page : charts[type].mobile;
    const max=type==="heatmap" ? limits?.[field===encoding.x?"x":"y"] : limits?.points;
    if (dates.length>(max ?? 200)) return fail("limites_tipo");
  }
  if (table.columns.some(c => /@|https?:|www\./i.test(publicLabel(c.label))) ||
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

type Axis = { min?:number;type?:string;data?:unknown[] };
type Inspection = {
  xAxis?: Axis | Axis[]; yAxis?: Axis | Axis[];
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
  // Project the same rows as the renderer before applying the surface
  // limits. Keep the original reference, provenance and market for P0.
  const projection: ResolvedChart = {
    type:spec.type, encoding:spec.encoding, title:spec.title.text,
    options:{limit:spec.options?.limit,sort:spec.options?.sort,highlight:spec.options?.highlight},
    table:{base:data.base.subject,flags:data.flags,columns:data.columns.map(c=>({...c,label:c.name})),
      rows:data.rows.map(row=>Object.fromEntries(Object.entries(row).map(([k,v])=>[k,typeof v==="number"?{value:v,text:String(v)}:v])))},
  };
  const rows=points(projection,"en-US").map(p=>Object.fromEntries(Object.entries(p.row).map(([k,v])=>[k,v && "value" in v?v.value:v])));
  const check = validateChart(spec, {...data,rows}, context);
  const shape=validateResolvedChart(projection,context.surface);
  if (shape!=="ok" && shape.error==="private_label")
    add("tipo_cuenta","La etiqueta contiene información privada.","Usa una etiqueta pública sin datos de contacto.");
  if (shape!=="ok" && shape.error==="duplicate_time")
    add("tipo_cuenta","Hay dos observaciones para la misma serie y fecha.","Resuelve una sola fila por serie y fecha.");
  if (shape!=="ok" && shape.error==="time_required")
    add("tipo_cuenta","La fecha no identifica un mes o día.","Usa una fecha de calendario con año y mes.");
  if (spec.type === "kpi" && data.total_rows > 1)
    add("limites_tipo", "La cifra destacada admite una sola fila.", "Usa bar para comparar las menciones por motivo.");
  else if (check !== "ok") add(check.error === "limites_tipo" ? "limites_tipo" : "tipo_cuenta", check.error, "Try " + check.suggestion);
  else if (shape!=="ok" && shape.error==="limites_tipo" && timeField(projection))
    add("limites_tipo","La serie supera el límite de fechas.","Acorta el período.");
  if (option) {
    const axes=[option.xAxis,option.yAxis].flat();
    const time=timeField(projection);
    const dateAxes=spec.type==="heatmap" ? [time===spec.encoding.x?option.xAxis:option.yAxis].flat() : axes;
    if (time && dateAxes.some(axis=>axis?.data?.some(tick=>typeof tick==="string" && /^(otros|other)(?:\s+–)?$/i.test(tick.trim()))))
      add("tipo_cuenta","Una fecha aparece agrupada en Otros.","Conserva el mes sin dato en el calendario.");
    if (["bar", "area", "diverging"].includes(spec.type) &&
      axes.some(axis => axis?.type === "value" && (axis.min ?? 0) > 0))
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
