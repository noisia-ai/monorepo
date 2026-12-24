import { momentumCaption } from "./momentum";
import * as echarts from "echarts/core";

import {
  BarChart,
  GraphChart,
  HeatmapChart,
  TreemapChart,
  LineChart,
  PieChart,
  ScatterChart,
} from "echarts/charts";
import {
  MarkLineComponent,
  AriaComponent,
  DatasetComponent,
  GraphicComponent,
  GridComponent,
  LegendComponent,
  VisualMapComponent,
  TooltipComponent,
} from "echarts/components";
import { CanvasRenderer } from "echarts/renderers";

import { LabelLayout, LegacyGridContainLabel } from "echarts/features";

echarts.use([
  LabelLayout, LegacyGridContainLabel,
  MarkLineComponent,
  AriaComponent,
  BarChart,
  CanvasRenderer,
  DatasetComponent,
  GraphicComponent,
  GraphChart,
  HeatmapChart,
  TreemapChart,
  GridComponent,
  LegendComponent,
  LineChart,
  PieChart,
  ScatterChart,
  VisualMapComponent,
  TooltipComponent,
]);

// Keep study-only extensions out of the Signal canvas runtime.
export async function prepareChart(svg:boolean, extra?:"sankey"|"funnel"|"map") {
  await Promise.all([
    svg && import("../../lib/study-page/register-svg"),
    extra==="sankey" && import("../../lib/study-page/register-sankey"),
    extra==="funnel" && import("../../lib/study-page/register-funnel"),
    extra==="map" && import("../../lib/study-page/register-map"),
  ]);
}

export { init } from "echarts/core";

import tokens from "../../../../../packages/ui-tokens/tokens.json";
import type { Plot } from "./UiChart";

type Hit = {
  data?: { rowIndex?: number };
  name: string;
  seriesName: string;
  dataIndex: number;
  color?: string;
  value: number | number[];
  axisValueLabel?: string;
};
// Build nodes, never interpolate corpus labels into HTML or ECharts rich-text markup.
export function chartTooltip(plot: Plot, locale: string, width: number) {
  const format = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format;
  const { font, color, shadow, radius, text } = tokens;
  const custom =
    plot.kind === "configured"
      ? (plot.option.tooltip as
          | {
              trigger?: "axis" | "item";
              formatter?: (hit: Hit) => string;
              valueFormatter?: (v: number) => string;
            }
          | undefined)
      : undefined;
  const axis = custom?.trigger === "axis" || plot.kind === "line" || plot.kind === "area";
  return {
    show: plot.kind !== "spark",
    renderMode: "html" as const,
    trigger: axis ? ("axis" as const) : ("item" as const),
    triggerOn: "mousemove|click",
    confine: true,
    enterable: plot.kind === "configured" && !!plot.drill,
    hideDelay: plot.kind === "configured" && plot.drill ? 300 : 40,
    transitionDuration: 0,
    borderColor: color["line-strong"],
    backgroundColor: color.canvas,
    borderWidth: 1,
    textStyle: { color: color.ink, fontFamily: font.family, fontSize: parseInt(text.secondary, 10) },
    extraCssText: `border-radius:${radius.control};box-shadow:${shadow.float};max-width:${Math.max(1, Math.min(300, width - 12))}px;white-space:normal;box-sizing:border-box;`,
    formatter(input: Hit | Hit[]) {
      const box = document.createElement("div");
      box.className = "ui-chart-tip";
      function line(label: string, value: string, tint?: string) {
        const row = document.createElement("div"),
          marker = document.createElement("i"),
          name = document.createElement("span"),
          amount = document.createElement("b");
        marker.style.backgroundColor = tint || color.teal;
        name.textContent = label;
        amount.textContent = value;
        row.append(marker, name, amount);
        box.append(row);
      }
      for (const hit of Array.isArray(input) ? input : [input]) {
        const i = hit.dataIndex;
        if (plot.kind === "configured") {
          if (axis && !box.childElementCount)
            box.append(document.createTextNode(hit.axisValueLabel ?? hit.name));
          if (custom?.formatter) {
            for (const part of custom.formatter(hit).split("\n")) {
              const [label, value] = part.split("\t");
              line(label ?? "", value ?? "", hit.color);
            }
          } else
            line(
              axis ? hit.seriesName : hit.name,
              hit.value == null ? "—" : (custom?.valueFormatter ?? format)(Number(hit.value)),
              hit.color,
            );
          const row = hit.data?.rowIndex;
          if (plot.drill && row !== undefined && plot.drill.has(row)) {
            const action = document.createElement("button");
            action.type = "button";
            action.className = "tw:text-ui-sm tw:underline tw:min-h-touch";
            action.textContent = plot.drill.label;
            const drill = plot.drill;
            action.onclick = () => drill.open(row);
            box.append(action);
          }
        } else if (plot.kind === "momentum") {
          const p = plot.points[i]!;
          line(p.name, format(p.value), hit.color);
          line(plot.x + " · " + plot.y, momentumCaption(p, locale), hit.color);
        } else if (plot.kind === "heat" && Array.isArray(hit.value)) {
          const [x, y, n] = hit.value;
          line(plot.rows[y!] + " · " + plot.cols[x!], format(n!) + "%", hit.color);
        } else if (plot.kind === "line" || plot.kind === "area") {
          if (!box.childElementCount)
            box.append(document.createTextNode(plot.ticks?.[i] ?? plot.labels[i] ?? ""));
          const track = plot.tracks.find((t) => t.name === hit.seriesName),
            v = track?.data[i];
          line(hit.seriesName, v == null ? "—" : (track?.format ?? format)(v), hit.color);
        } else if (plot.kind === "stacked" && plot.percent) {
          line(hit.name, format(Number(hit.value)) + "%", hit.color);
        } else if (plot.kind === "bubbles") {
          const p = plot.points[i]!;
          line(p.name, format(p.value), hit.color);
          line(plot.y, format(p.interactions), hit.color);
        } else line(hit.name, format(Number(hit.value)), hit.color);
      }
      return box;
    },
  };
}
