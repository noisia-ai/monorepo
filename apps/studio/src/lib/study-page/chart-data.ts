import type { ResolvedChart, ResolvedTable } from "../study-spec/resolved";
import type { Locale } from "../study-spec/format";
import tokens from "../../../../../packages/ui-tokens/tokens.json";

export type Row = ResolvedTable["rows"][number];
type Cell = Row[string] | undefined;
export const key = (v: Cell) => v && "k" in v ? v.k : "";
export const label = (v: Cell) => v ? "l" in v ? v.l : v.text : "";
export const number = (v: Cell) => v && "value" in v ? v.value : null;
export const ms = (name: keyof typeof tokens.motion) => parseInt(tokens.motion[name], 10);
export const ink = tokens.color;
export const plot = tokens.plot;
export const family = tokens.font.family.replaceAll('"', "");
export const ease = tokens.motion["chart-ease"] as "cubicOut";
export type Surface = "page" | "story";
export type Point = { row: Row; index: number; name: string; amount: number | null; text: string; focus: boolean };
export function points(chart: ResolvedChart, locale: Locale, other: string) {
  const { table, encoding: e, options, type } = chart;
  const field = e.value ?? e.y ?? "";
  const focus = options?.highlight?.key;
  const rows = table.rows.map((row, index): Point => ({
    row, index, name: label(row[e.label ?? e.time ?? e.x ?? ""]), amount: number(row[field]),
    text: label(row[field]), focus: !!focus && Object.values(row).some(v => key(v) === focus),
  }));
  if (["bar", "diverging", "lollipop"].includes(type)) {
    const { sort, limit } = options ?? {};
    if (sort && sort !== "none") rows.sort((a, b) => a.amount === null ? 1 : b.amount === null ? -1 :
      (a.amount - b.amount) * (sort === "asc" ? 1 : -1));
    if (limit && rows.length > limit) {
      const tail = rows.splice(limit);
      const row: Row = {};
      for (const column of table.columns) {
        if (column.role !== "measure") continue;
        const parts = tail.map(p => number(p.row[column.name]));
        // Averaging percentages without their denominators would invent a result.
        const additive = !["percent", "pp", "times", "stars"].includes(column.unit ?? "") && column.type !== "ratio";
        const value = additive && !parts.includes(null) ? parts.reduce<number>((sum, n) => sum + n!, 0) : null;
        row[column.name] = { value, text: value === null ? "–" : value.toLocaleString(locale) };
      }
      rows.push({ row, index: -1, name: other, amount: number(row[field]), text: label(row[field]), focus: false });
    }
  }
  return rows;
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
