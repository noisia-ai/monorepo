import { baseText } from "../../study-spec/base";
import { charts, validateChart, type ChartType, type ChartSpec } from "../../study-spec/chart";
import { datasetSchema, type Dataset, type Column, type Row } from "../../study-spec/dataset";
import { formatRef } from "../../study-spec/format";
import { resolvedChartSchema } from "../../study-spec/resolved";
import { digest } from "../contract";
import { dim, label, num } from "../../study-data/project";
import type { TopicRow } from "@noisia/db/signal-topics-dashboard";
import type { RequestData } from "./plan";
import type { Answer } from "./tools";

const labels: Record<string, [string, string]> = {
  topico: ["Topic", "Tópico"],
  red: ["Network", "Red"],
  mes: ["Month", "Mes"],
  pais: ["Country", "País"],
  fecha: ["Date", "Fecha"],
  semana: ["Week", "Semana"],
  grupo: ["Group", "Grupo"],
  mentions: ["Mentions", "Menciones"],
  anterior: ["Previous period", "Periodo anterior"],
  interacciones: ["Interactions", "Interacciones"],
  vistas: ["Views", "Vistas"],
  positivas: ["Positive", "Positivas"],
  neutras: ["Neutral", "Neutras"],
  negativas: ["Negative", "Negativas"],
  estrellas: ["Stars", "Estrellas"],
};

// The model selects a catalog entry. Only columns returned by the authorized reader
// can supply axes and cells. A rejected chart leaves the original answer intact.
export function plot(data: Dataset, type: ChartType, r: RequestData): Pick<Answer, "chart" | "suggestion"> {
  const dimensions = data.columns.filter((c) => c.role === "dimension");
  const measures = data.columns.filter((c) => c.role === "measure").map((c) => c.name);
  const time = dimensions.find((c) => ["date", "month"].includes(c.type))?.name;
  const category = dimensions.find((c) => c.name !== time)?.name ?? time;
  const encoding: ChartSpec["encoding"] = {};
  for (const [channel, role] of Object.entries(charts[type].required)) {
    const name =
      role === "time"
        ? time
        : role === "dimension"
          ? dimensions[channel === "y" ? 1 : 0]?.name
          : measures[channel === "y" ? 1 : channel === "size" ? 2 : 0];
    if (name) Object.assign(encoding, { [channel]: name });
  }
  if (type === "map" && !dimensions.some((c) => c.name === "estado")) return { suggestion: "bar" };
  if ((type === "line" || type === "area") && category && category !== time) encoding.series = category;
  if (type === "small_multiples") encoding.panel = category;
  if ((type === "scatter" || type === "bubble") && category) encoding.label = category;
  const locale = r.language === "es" ? "es-MX" : "en-US";
  const local = (name: string) => labels[name]?.[r.language === "es" ? 1 : 0] ?? name;
  const title = measures.map(local).join(" · ");
  const spec: ChartSpec = { type, encoding, data: { ref: data.ref }, title: { text: title, kind: "datos" } };
  const validation = validateChart(spec, data, { surface: "page" });
  if (validation !== "ok") return { suggestion: validation.suggestion };
  if (data.total_rows !== data.rows.length || data.cursor || data.rows.length > 200) return { suggestion: "table" };
  const table = {
    base: baseText(data.base, locale),
    flags: data.flags,
    columns: data.columns.map(({ name, role, type, unit }) => ({ name, role, type, unit, label: local(name) })),
    rows: data.rows.map((row) =>
      Object.fromEntries(
        data.columns.map((c) => {
          const cell = row[c.name];
          return [c.name, typeof cell === "number" ? { value: cell, text: formatRef(cell, c.format, locale) } : cell];
        }),
      ),
    ),
  };
  return { chart: resolvedChartSchema.parse({ type, encoding, title, table }) };
}

export function screenPlot(
  r: RequestData,
  range: { from: string; to: string },
  type: ChartType,
  columns: Column[],
  rows: Row[],
): Pick<Answer, "chart" | "suggestion"> {
  if (rows.length > 200) return { suggestion: "table" };
  const data = datasetSchema.parse({
    columns,
    rows,
    total_rows: rows.length,
    ref: "q_" + digest([columns, rows]).slice(0, 12),
    base: {
      label: "conversacion_recolectada",
      subject: r.slug,
      markets: r.country.length === 2 ? [r.country] : [],
      period: range,
    },
  });
  return plot(data, type, r);
}
export function answerPlot(a: Answer, r: RequestData, range: { from: string; to: string }, requested?: ChartType) {
  if (a.total !== null && (requested === "kpi" || (!requested && a.rows.length <= 1)))
    return screenPlot(r, range, "kpi", [num("mentions")], [{ mentions: a.total }]);
  const series = a.kind === "summary" || a.kind === "change";
  const name = series ? "fecha" : "grupo";
  const group = dim(name);
  if (series) group.type = "date";
  const result = screenPlot(
    r,
    range,
    requested ?? (series ? "line" : "bar"),
    [group, num("mentions")],
    a.rows.map((row, i) => ({ [name]: label(series ? row.name : "g" + i, row.name), mentions: row.value })),
  );
  if (!requested && !result.chart && a.total !== null)
    return screenPlot(r, range, "kpi", [num("mentions")], [{ mentions: a.total }]);
  return result;
}

export function topicPlot(topics: TopicRow[], r: RequestData, range: { from: string; to: string }, type: ChartType) {
  const topic = (t: TopicRow, i: number) => label("item" + i, t.name[r.language]);
  if (type === "sankey" || type === "heatmap") {
    const networks = [...new Set(topics.flatMap((t) => t.current.networks.map((n) => n.name)))];
    return screenPlot(
      r,
      range,
      type,
      [dim("topico"), dim("red"), num("mentions")],
      topics.flatMap((t, i) =>
        t.current.networks.map((n) => ({
          topico: topic(t, i),
          red: label("network" + networks.indexOf(n.name), n.name),
          mentions: n.value,
        })),
      ),
    );
  }
  if (type === "small_multiples" || type === "line" || type === "area" || type === "timeline") {
    return screenPlot(
      r,
      range,
      type,
      [dim("topico"), { ...dim("fecha"), type: "date" }, num("mentions")],
      topics.flatMap((t, i) =>
        t.current.daily.map((d) => ({ topico: topic(t, i), fecha: label(d.day, d.day), mentions: d.mentions })),
      ),
    );
  }
  const extra =
    type === "slope"
      ? [num("anterior")]
      : type === "scatter" || type === "bubble" || type === "table"
        ? [num("interacciones", "interactions"), ...(type === "bubble" ? [num("anterior")] : [])]
        : [];
  return screenPlot(
    r,
    range,
    type,
    [dim("topico"), num("mentions"), ...extra],
    topics.map((t, i) => ({
      topico: topic(t, i),
      mentions: t.current.mentions,
      ...Object.fromEntries(
        extra.map((c) => [
          c.name,
          c.name === "interacciones" ? t.current.interactions : (t.previous?.mentions ?? null),
        ]),
      ),
    })),
  );
}
