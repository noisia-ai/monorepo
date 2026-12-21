import { init } from "../../components/ui/chart-runtime";
import type { ResolvedChart } from "../study-spec/resolved";
import { chartOptions, type ChartLayout } from "./options";
// This synchronous Node entry point never ships with the reader.
import "./register-svg";
import "./register-sankey";
import "./register-funnel";
import "./register-map";

export function chartPoster(chart: ResolvedChart, layout: ChartLayout): string {
  const { width, height } = layout;
  if (![width, height].every(n => Number.isFinite(n) && n > 0 && n <= 8192)) throw Error("invalid_chart_size");
  const option = chartOptions(chart, { ...layout, reducedMotion: true });
  const instance = init(null, null, { renderer: "svg", ssr: true, width, height });
  try {
    instance.setOption({ ...option, tooltip: { show: false }, animation: false });
    const svg = instance.renderToSVGString();
    if (/<(?:script|foreignObject|image|a)\b|\son\w+\s*=|(?:href|src)\s*=\s*["'](?!#)|url\(\s*[^#]/iu.test(svg))
      throw Error("unsafe_chart_svg");
    return svg;
  } finally { instance.dispose(); }
}
