import { z } from "zod";
import type { ChartType } from "./chart";
import type { DataToolName } from "./tools";

export const areaSchema = z.enum(["main", "left", "right", "a", "b", "c", "side", "r1", "r2", "r3", "r4"]);
export type Area = z.infer<typeof areaSchema>;
type Source = DataToolName | "plan" | "findings" | "theme" | "dataset";
type Input = "text" | "pointer" | "table" | "quotes" | "asset" | "chart" | "html";

// Height in twelfths of the usable canvas. Full-height pieces need their own row group.
function piece(source: Source, accepts: Input[], min: number, max: number, height: number,
  text: Record<string, number>, preset?: ChartType, variants = ["default"]) {
  return { source, accepts, min, max, text, variants, preset, available: true, reason: "",
    modes: ["present", "read", "print"], height: Object.fromEntries(areaSchema.options.map(area => [area, height])) as Record<Area, number> };
}
const preset = (source: Source, type: ChartType, max: number, min = 1) =>
  piece(source, type==="heatmap" ? ["table","asset"] : ["table"], min, max, 9, { caption: 100 }, type, ["default", "compact"]);
const list = (source: Source, min: number, max: number, body = 120) =>
  piece(source, ["text", "pointer"], min, max, 12, { label: 50, body });
const evidence = (source: Source, max: number) =>
  piece(source, source==="resenas.buscar" ? ["quotes","asset","pointer"] : ["quotes", "asset"], 1, max, 6, { caption: 90, quote: 260 }, undefined, ["default", "dense"]);

export const components = {
  cover: piece("plan", ["text", "asset"], 1, 1, 12, { brand: 60, subtitle: 110 }),
  contents: piece("plan", ["text", "asset"], 3, 8, 12, { label: 50, body: 70 }, undefined, ["default", "text"]),
  answers: list("findings", 1, 8),
  conversation_total: piece("corpus.total", ["pointer"], 1, 1, 3, { label: 60 }),
  brand_share: preset("corpus.total", "bar", 8),
  monthly_compare: preset("corpus.total", "line", 36, 2),
  by_network: preset("corpus.fuentes", "bar", 6),
  sources_list: piece("corpus.fuentes", ["table"], 1, 6, 6, { note: 90 }),
  topic_multiples: preset("topicos.mapa", "small_multiples", 8),
  topic_map: piece("topicos.mapa", ["table"], 1, 16, 12, { caption: 90 }),
  motive_brand_matrix: preset("estudio.motivo_por_marca", "heatmap", 17),
  heatmap: preset("estudio.cruce", "heatmap", 17),
  scatter_matrix: preset("estudio.cruce", "scatter", 60, 6),
  layers_frame: piece("estudio.motivo_por_capa", ["table", "text","quotes","pointer"], 1, 4, 12, { label: 40, body: 100 }),
  glossary: list("plan", 1, 6),
  chapter_divider: piece("plan", ["text","asset","pointer"], 1, 2, 12, { subtitle: 180, label: 50 }),
  chapter_dashboard: piece("estudio.motivos", ["pointer", "table"], 1, 4, 12, { caption: 90 }),
  three_readings: piece("findings", ["text", "quotes", "pointer","asset"], 3, 4, 12, { label: 45, body: 100 }, undefined, ["default", "read4"]),
  quote_capture: evidence("citas.captura", 1),
  quote_bubble: evidence("citas.candidatas", 9),
  review_card: evidence("resenas.buscar", 4),
  in_real_life: evidence("menciones.buscar", 4),
  ad_card: evidence("anuncios.buscar", 3),
  brand_cards: piece("marca.ficha", ["asset", "table", "quotes"], 2, 4, 12, { brand: 50, cause: 90 }),
  direction_by_brand: preset("estudio.motivo_por_marca", "diverging", 10),
  brand_vs_set: preset("estudio.motivo_por_marca", "lollipop", 10),
  search_series: preset("busquedas.serie", "line", 36, 2),
  geo_table: piece("geo.preguntar", ["table"], 1, 8, 12, { caption: 100 }),
  offers_list: list("anuncios.buscar", 1, 4),
  region_map: preset("busquedas.serie", "map", 32),
  stars_by_month: preset("resenas.buscar", "line", 36, 2),
  journey: piece("findings", ["table", "text"], 3, 6, 12, { label: 40, body: 80 }, undefined, ["default", "mini"]),
  before_after: list("findings", 2, 2),
  recommendations: piece("findings", ["text", "pointer", "asset"], 1, 3, 12, { label: 100, body: 240 }),
  where_to_act: list("findings", 1, 4, 90),
  next_phase: list("plan", 5, 6, 90),
  method: piece("plan", ["text","pointer","table"], 1, 4, 12, { label:50, body:120 }),
  closing: piece("theme", ["text", "asset"], 1, 1, 12, { answer: 140, signature: 70 }),
  chart: piece("dataset", ["chart"], 1, 200, 6, { title: 110 }),
  free: piece("findings", ["html"], 1, 1, 6, { reason: 140 }),
};
export type ComponentId = keyof typeof components;
export const componentIdSchema = z.enum(Object.keys(components) as [ComponentId, ...ComponentId[]]);
