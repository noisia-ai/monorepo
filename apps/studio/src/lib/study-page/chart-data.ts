import type { ResolvedChart, ResolvedTable } from "../study-spec/resolved";
import type { Locale } from "../study-spec/format";
import tokens from "../../../../../packages/ui-tokens/tokens.json";

export type Row = ResolvedTable["rows"][number];
type Cell = Row[string] | undefined;
export const key = (v: Cell) => v && "k" in v ? v.k : "";
export const hasEmail = (s: string) => /\S+@\S+/u.test(s);
export const publicLabel = (s: string) => hasEmail(s) ? "–" : s.replace(/@[\p{L}\p{N}_.-]+/gu, "").trim() || "–";
export const label = (v: Cell) => v ? publicLabel("l" in v ? v.l : v.text) : "";
export const number = (v: Cell) => v && "value" in v ? v.value : null;
export const ms = (name: keyof typeof tokens.motion) => parseInt(tokens.motion[name], 10);
export const ink = tokens.color;
export const plot = tokens.plot;
export const family = tokens.font.family.replaceAll('"', "");
export const ease = tokens.motion["chart-ease"] as "cubicOut";
export type Surface = "page" | "story";
export type Point = { row: Row; index: number; name: string; amount: number | null; text: string; focus: boolean };
export function points(chart: ResolvedChart, locale: Locale, other = otherLabel(locale)) {
  const { table, encoding: e, options, type } = chart;
  const field = e.value ?? e.y ?? "";
  const bars = ["bar", "diverging", "lollipop"].includes(type);
  const counts = table.columns.filter(c=>c.unit==="mentions" || c.name==="mentions");
  // A small previous period must not turn an independent current total into "Otros".
  const headline = type === "kpi" && field === "mentions";
  const rows: Point[] = [];
  let grouped: Point | undefined;
  let hidden = false;
  for (const [index, original] of table.rows.entries()) {
    const small = counts.some(c=>{
      if (headline && c.name === "anterior") return false;
      const n=number(original[c.name]);
      return n !== null && n<5 && !(headline && n===0);
    });
    const aggregate = table.flags?.includes("agrupado_otros") && Object.values(original).some(v=>key(v)==="otros");
    // A server aggregate has no place on a date axis. Keep actual dates with
    // suppressed observations as gaps, without labels, values or drill tokens.
    if (aggregate && e.time) continue;
    if (type === "kpi" && (small || number(original[field]) === null)) continue;
    if (small && !e.time) { hidden=true; continue; }
    const row: Row = {};
    for (const [k,v] of Object.entries(original)) {
      if (headline && k === "anterior" && (number(v) ?? 0) < 5) {
        row[k] = null;
        continue;
      }
      row[k] = v && "l" in v ? {...v,l:publicLabel(v.l)} : small ? null : v;
    }
    const focus = options?.highlight?.key;
    const point:Point = {
      row, index:small || aggregate ? -1 : index,
      name:label(row[e.label ?? e.time ?? e.x ?? ""]), amount:number(row[field]),
      text:small ? "" : label(row[field]) || "–",
      focus:!!focus && Object.values(row).some(v=>key(v)===focus),
    };
    if (aggregate) grouped=point;
    else rows.push(point);
  }
  if (bars) {
    const {sort,limit}=options ?? {};
    if (sort && sort !== "none") rows.sort((a,b)=>a.amount===b.amount ? 0 : a.amount===null ? 1 :
      b.amount===null ? -1 : (a.amount-b.amount)*(sort==="asc"?1:-1));
    // P1 includes the group in the limit. Keep the focus and the client
    // ahead of any cutoff, without changing their displayed sort order.
    if (limit && rows.length+Number(!!grouped || hidden)>limit) {
      const protectedRows = rows.filter(p=>p.focus || key(p.row[e.label!])==="cliente");
      const keep = new Set(protectedRows);
      for (const p of rows) if (keep.size<limit-1) keep.add(p);
      hidden ||= keep.size<rows.length;
      for (let i=rows.length-1;i>=0;i--) if (!keep.has(rows[i]!)) rows.splice(i,1);
    }
  }
  if (hidden) {
    // No local aggregate is evidence. With no verified measure we can
    // represent the missing category but must never infer its magnitude.
    const row:Row={};
    for (const col of table.columns)
      row[col.name]=col.role==="dimension" ? {k:"otros",l:other} : {value:null,text:"–"};
    grouped={row,index:-1,name:other,amount:null,text:"–",focus:false};
  }
  if (grouped && (grouped.amount!==null || !["pie","waffle","treemap","sankey","funnel","map","scatter","bubble"].includes(type)))
    rows.push(grouped);
  return rows;
}

// Kept in sync with the two Studio catalogs by the poster tests. Importing
// either catalog here would ship every team message to a chart reader.
export const otherLabel = (locale:Locale) => locale==="es-MX" ? "Otros" : "Other";

export function validDate(k:string) {
  if (!/^\d{4}-(?:0[1-9]|1[0-2])(?:-\d{2})?$/.test(k)) return false;
  const date=new Date(k.length===7 ? k+"-01" : k);
  return Number.isFinite(+date) && date.toISOString().startsWith(k);
}

export function dateTicks(keys: string[], locale: Locale) {
  return keys.map((k, i) => {
    const date = new Date(k.length === 7 ? k + "-01" : k);
    if (!Number.isFinite(+date)) throw Error("time_required");
    return new Intl.DateTimeFormat(locale, { timeZone: "UTC", month: "short",
      day: k.length > 7 ? "numeric" : undefined,
      year: keys[i - 1]?.slice(0, 4) !== k.slice(0, 4) ? "2-digit" : undefined }).format(date);
  });
}
