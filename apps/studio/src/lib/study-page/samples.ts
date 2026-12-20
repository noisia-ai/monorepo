import type { ChartType } from "../study-spec/chart";
import { syntheticResolvedPage } from "../study-spec/fixtures";
import type { ResolvedChart } from "../study-spec/resolved";

// Every gallery variation is a projection of the same synthetic study.
export function example(type: ChartType): ResolvedChart {
  const from = (n: number) => syntheticResolvedPage.slides[n - 1]!.blocks[0]!.chart!;
  const bar = from(3), line = from(6), matrix = from(7), parts = from(9);
  switch (type) {
    case "bar": return bar;
    case "diverging": return from(4);
    case "line": case "area": return { ...line, type };
    case "small_multiples": case "timeline": return {
      ...line, type, encoding: { ...line.encoding, panel: "red", label: "red" },
      table: { ...line.table, columns: [parts.table.columns[0]!, ...line.table.columns],
        rows: line.table.rows.map((row, i) => ({ ...row, red: parts.table.rows[i]!.red! })) },
    };
    case "lollipop": case "slope": return { ...parts, type, encoding: { ...parts.encoding, x: "mentions", y: "comparison" },
      table: { ...parts.table, columns: [...parts.table.columns, { ...parts.table.columns[1]!, name: "comparison", label: "Anterior" }],
        rows: parts.table.rows.map((row, i) => ({ ...row, comparison: line.table.rows[i]!.mentions! })) } };
    case "scatter": case "bubble": return { ...bar, type, encoding: { label: "motivo", x: "up", y: "down", size: "mentions" } };
    case "pie": case "waffle": case "treemap": return { ...parts, type, variant: type === "pie" ? "donut" : undefined };
    case "sankey": case "heatmap": return { ...matrix, type };
    case "table": return { ...parts, type };
    case "funnel": return { ...parts, type, table: { ...parts.table, base: "Etapas del ejemplo",
      rows: parts.table.rows.map((row, i) => ({ ...row, red: { k: "stage" + i, l: ["Elegir", "Pedir", "Recibir"][i]! } })) } };
    case "map": return { ...parts, type, table: { ...parts.table,
      rows: parts.table.rows.map((row, i) => ({ ...row, red: { k: "state" + i, l: ["Sonora", "Jalisco", "Yucatán"][i]! } })) } };
    case "kpi": return from(10);
  }
}
