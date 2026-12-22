import tokens from "../../../../../packages/ui-tokens/tokens.json";
import { layouts, type Slide } from "../study-spec/page";
import { components } from "../study-spec/components";
import type { ResolvedBlock, ResolvedChart, ResolvedTable, ResolvedSlide } from "../study-spec/resolved";
import type { ResolvedTheme } from "../study-spec/theme";
import type { ChartLayout } from "./options";
import { label } from "./chart-data";

export const deck=tokens.study;
type Artwork="cover-illustration.png"|"logo_norm.svg"|"noisia-white.svg"|"v-soft.jpg"|"tb-map.png"|"calendar.svg"|"conversation.svg"|"gift.svg";
export const artwork=(name:Artwork)=>"/study-art/"+name;

export type StudyMode = "read" | "present" | "print";
export type StudyRender = {
  mode: StudyMode;
  theme: ResolvedTheme;
  active?: boolean;
  onDrill?: (token: string) => void;
  poster?: (chart: ResolvedChart, layout: ChartLayout) => string;
  width?: number;
  height?: number;
  logos?: boolean;
  art?: typeof artwork;
  slides?: ResolvedSlide[];
  jump?: (index:number)=>void;
  thumbnail?: boolean;
  scope?: string;
};
export type BlockProps = StudyRender & { block: ResolvedBlock };

export function safeAsset(src?: string, sealed = false) {
  if (!src) return;
  if (/^data:image\/(png|jpeg|webp|gif);base64,[a-z0-9+/]+=*$/i.test(src)) return src;
  // Only live readers may use a root-relative path.
  if (!sealed && /^\/(?![\/\\])[^\s\\\x00-\x1f]*$/u.test(src)) return src;
}

// Rows share a height budget. Other layouts have one budget per column.
export function overBudget(layout:Slide["layout"],blocks:Pick<ResolvedBlock,"id"|"area"|"component">[]) {
  const areas:readonly string[]=layouts[layout];
  const weights=new Map<string,number>();
  return blocks.filter(b=>{
    if (!areas.includes(b.area)) return true;
    const key=layout==="rows"?"rows":b.area;
    const weight=(weights.get(key) ?? 0)+components[b.component].height[b.area];
    weights.set(key,weight);
    return weight>12;
  });
}

export function records(block: ResolvedBlock) {
  const groups = new Map<string, Record<string, string>>();
  for (const [name, value] of Object.entries({...block.text, ...block.values})) {
    const id = name.match(/_(\d+)$/)?.[1];
    if (!id) continue;
    if (!groups.has(id)) groups.set(id, {});
    groups.get(id)![name.replace(/_\d+$/, "")] = typeof value === "string" ? value : value.text;
  }
  return [...groups.entries()].sort(([a],[b]) => Number(a) - Number(b)).map(([suffix,fields]) => ({suffix,fields}));
}

// Evidence shares the suffix of the finding it supports. Unnumbered voices
// belong only to a standalone evidence block, never to the first finding.
export function evidenceBySuffix(block: ResolvedBlock) {
  type Entry = { photos:string[]; quotes:ResolvedBlock["quotes"][string] };
  const groups = new Map<string,Entry>();
  function entry(key:string) {
    const suffix = key.match(/_(\d+)$/)?.[1] ?? "";
    if (!groups.has(suffix)) groups.set(suffix,{photos:[],quotes:[]});
    return groups.get(suffix)!;
  }
  for (const [key,src] of Object.entries(block.assets)) entry(key).photos.push(src);
  for (const [key,quotes] of Object.entries(block.quotes)) entry(key).quotes.push(...quotes);
  return groups;
}

export function matrixBrands(block:ResolvedBlock) {
  const chart=blockChart(block);
  if (chart?.type!=="heatmap") return [];
  const field=chart.table.columns.find(c=>["marca","brand"].includes(c.name))?.name;
  if (!field) return [];
  return [...new Set(chart.table.rows.map(row=>label(row[field])))];
}

export function brandMarks(block:ResolvedBlock,sealed:boolean) {
  const matrix=matrixBrands(block);
  if (matrix.length) return matrix.map((brand,i)=>({fields:{brand} as Record<string,string>,
    mark:safeAsset(block.assets["logo_"+(i+1)],sealed),quotes:undefined}));
  if (block.component!=="brand_cards") return [];
  const brands = records(block);
  const evidence = evidenceBySuffix(block);
  const count = Math.max(brands.length,Object.values(block.tables)[0]?.rows.length ?? 0);
  return Array.from({length:count},(_,i) => {
    const suffix = brands[i]?.suffix ?? String(i+1);
    const entry = evidence.get(suffix);
    return {fields:brands[i]?.fields,mark:safeAsset(entry?.photos[0],sealed),quotes:entry?.quotes};
  });
}
export const tableRows = (table: ResolvedTable) =>
  table.rows.map(row => table.columns.map(col => label(row[col.name])));

export function blockChart(block: ResolvedBlock): ResolvedChart | undefined {
  if (block.chart) return block.chart;
  const type = components[block.component].preset;
  const table = Object.values(block.tables)[0];
  if (!type || !table) return;
  const dims = table.columns.filter(col => col.role === "dimension");
  const metrics = table.columns.filter(col => col.role === "measure");
  const time = dims.find(col => col.type === "month" || col.type === "date")?.name;
  const category = dims.find(col => col.name !== time)?.name;
  const value = block.component==="stars_by_month" ? metrics.find(c=>c.unit==="stars")?.name ?? metrics[0]?.name :
    (type === "diverging" || block.component === "motive_brand_matrix") ?
    metrics.find(c => c.name === "saldo" || c.name === "balance")?.name ?? metrics[0]?.name : metrics[0]?.name;
  const encoding = type === "line" ? { time, value, series: category } :
    type === "small_multiples" ? { panel: category, time, value } :
    type === "heatmap" ? { x: dims[0]?.name, y: dims[1]?.name, value } :
    type === "scatter" ? { label: category, x: metrics[0]?.name, y: metrics[1]?.name } :
    type === "lollipop" ? { label: category, value, x: metrics[1]?.name } : { label: category, value };
  return { type, table, encoding: Object.fromEntries(Object.entries(encoding).filter(([,v]) => v)), title: block.text.caption ?? metrics[0]?.label ?? table.base };
}

export function checkBlock(block: ResolvedBlock) {
  const spec = components[block.component];
  if (block.variant && !spec.variants.includes(block.variant)) throw Error("invalid_study_variant");
  for (const [key, text] of Object.entries(block.text)) {
    const max = spec.text[key.replace(/_\d+$/, "")];
    if (!max || Array.from(text).length > max) throw Error("limite_campo");
  }
  // Singletons (cover, KPI, chart caption, standalone evidence) have no row.
  if (spec.text.body || block.component==="brand_cards") {
    const fields=[...Object.keys(block.text),...Object.keys(block.values),...Object.keys(block.assets),...Object.keys(block.quotes)];
    if (fields.some(key=>!/_\d+$/.test(key))) throw Error("missing_record_suffix");
  }
  const tables = Object.values(block.tables);
  const quotes = Object.values(block.quotes).flat();
  const count = quotes.length && spec.accepts[0] === "quotes" ? quotes.length :
    tables.length && spec.accepts[0] === "table" ? Math.max(...tables.map(table => {
      const chart = blockChart(block);
      const field = chart?.encoding.panel ?? chart?.encoding.time ?? chart?.encoding.y;
      if (!field || chart?.type === "scatter") return table.rows.length;
      return new Set(table.rows.map(row => label(row[field]))).size;
    })) : records(block).length;
  if (count && (count < spec.min || count > spec.max)) throw Error("limites_tipo");
}
