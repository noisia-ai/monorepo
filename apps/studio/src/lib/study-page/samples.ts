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
    case "small_multiples": return {
      ...line, type, encoding: { ...line.encoding, panel:"red" },
      table: { ...line.table, columns:[parts.table.columns[0]!, ...line.table.columns],
        rows:parts.table.rows.flatMap((part,i)=>line.table.rows.map((row,j)=>({
          ...row,red:part.red!,mentions:line.table.rows[(i+j)%line.table.rows.length]!.mentions!,
        }))) },
    };
    case "timeline": return {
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

import { components, type ComponentId } from "../study-spec/components";
import type { ResolvedBlock, ResolvedPage } from "../study-spec/resolved";

export function blockExample(id: ComponentId): ResolvedBlock {
  const original = syntheticResolvedPage.slides.flatMap(s => s.blocks).find(b => b.component === id);
  if (original) return original;
  const contract = components[id];
  const block: ResolvedBlock = { id:"b1", area:"main", component:id, values:{}, quotes:{}, tables:{}, assets:{}, text:{} };
  const table = example("table").table;
  const voice = syntheticResolvedPage.slides[4]!.blocks[0]!.quotes.voice!;
  const categories = example("bar").table.rows;
  if (contract.preset) {
    block.tables.data = id === "by_network" ? table : example(contract.preset).table;
    return block;
  }
  if (contract.accepts[0] === "quotes") {
    block.quotes.voice = voice;
    block.text.caption = voice[0]!.network;
    return block;
  }
  if (id === "chapter_divider") block.text.subtitle = syntheticResolvedPage.slides[0]!.title;
  else if (id === "chapter_dashboard") {
    block.tables.series = example("line").table;
    block.values.total = syntheticResolvedPage.slides[1]!.blocks[0]!.values.total!;
    block.text.caption = syntheticResolvedPage.slides[1]!.title;
  } else if (id === "brand_cards") {
    const matrix = example("heatmap").table;
    block.tables.brands = { ...matrix, columns:[matrix.columns[0]!,matrix.columns[2]!],
      rows:matrix.rows.filter((_,i) => i % 2 === 0).map(row => ({marca:row.marca!,mentions:row.mentions!})) };
  } else if (contract.accepts[0] === "table") block.tables.data = table;
  else {
    const count = Math.max(contract.min,Math.min(contract.max,3));
    for (let i=0;i<count;i++) {
      const cell = categories[i]!.motivo!;
      block.text["label_"+(i+1)] = "l" in cell ? cell.l : "";
      block.text["body_"+(i+1)] = syntheticResolvedPage.slides[i+2]!.title;
      if (id === "three_readings" || id === "answers") {
        const amount = categories[i]!.mentions!;
        if ("value" in amount) block.values["figure_"+(i+1)] = amount;
        if (id === "three_readings") block.quotes["quote_"+(i+1)] = voice;
      }
    }
  }
  return block;
}
export const libraryPage: ResolvedPage = {
  ...syntheticResolvedPage,
  slides:(Object.keys(components) as ComponentId[]).map((id,i) => {
    const block = blockExample(id);
    const source = syntheticResolvedPage.slides.find(s => s.blocks[0]?.component === id);
    return { ...syntheticResolvedPage.slides[2]!, title:source?.title ?? syntheticResolvedPage.slides[(i+2)%12]!.title,
      footnote:source?.footnote ?? Object.values(block.tables)[0]?.base ?? "", id:"s"+(i+1).toString().padStart(2,"0"), blocks:[block] };
  }),
};
