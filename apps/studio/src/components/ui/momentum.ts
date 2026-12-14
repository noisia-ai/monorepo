import type { EChartsCoreOption } from "echarts/core";
import tokens from "../../../../../packages/ui-tokens/tokens.json";

type Counts = { mentions: number; interactions: number };
type Pair = { current: Counts; previous: Counts | null };
export type MomentumPoint = { name: string; value: number; growth: number; resonance: number; index: number };
export type MomentumPlot = {
  kind: "momentum";
  points: MomentumPoint[];
  quadrants: string[];
  x: string;
  y: string;
};
export const momentumAxis: "resonance" | "stance" = "resonance";

const minimumMentionsPerPeriod = 20;

export function measureMomentum(total: Pair, topics: (Pair & { name: string })[]) {
  const points: MomentumPoint[] = [];
  const smallIndices: number[] = [];
  const baseline = total.previous?.mentions;
  if (!baseline || !total.current.mentions) return { points, smallIndices, available: false };
  const eligible = topics.flatMap(({ name, current, previous }, index) => {
    if (!previous || previous.mentions < minimumMentionsPerPeriod || current.mentions < minimumMentionsPerPeriod) {
      smallIndices.push(index);
      return [];
    }
    return [
      {
        name,
        index,
        value: current.mentions,
        growth: current.mentions / previous.mentions / (total.current.mentions / baseline),
        rate: current.interactions / current.mentions,
      },
    ];
  });
  const rates = eligible.map((p) => p.rate).sort((a, b) => a - b);
  const mid = Math.floor(rates.length / 2);
  const median = rates.length ? (rates[mid]! + rates[Math.floor((rates.length - 1) / 2)]!) / 2 : 0;
  if (median > 0) for (const { rate, ...p } of eligible) points.push({ ...p, resonance: rate / median });
  return { points, smallIndices, available: median > 0 };
}

export function momentumCaption(p: MomentumPoint, locale: string) {
  const x = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format;
  const y = new Intl.NumberFormat(locale, {
    style: "percent",
    maximumFractionDigits: 0,
    signDisplay: "exceptZero",
  }).format;
  return "×" + x(p.growth) + " · " + y(p.resonance - 1);
}

// Work in log space so ×1 and the median anchor both the lines and their labels.
// Reserve the lower edge explicitly for a measured zero (undefined on a log axis).
export function momentumOptions(
  plot: MomentumPlot,
  locale: string,
  width: number,
  height: number,
): EChartsCoreOption {
  const { color, font } = tokens,
    compact = width < 530;
  const { points } = plot;
  const left = compact ? 12 : 24,
    right = width - left,
    top = 34,
    bottom = height - 54;
  const bound = (values: number[], low: number, high: number) => {
    const logs = values.filter((n) => n > 0).map(Math.log);
    return [Math.min(Math.log(low), ...logs), Math.max(Math.log(high), ...logs)] as const;
  };
  const [x0, x1] = bound(
    points.map((p) => p.growth),
    0.5,
    5,
  );
  const [y0, y1] = bound(
    points.map((p) => p.resonance),
    0.45,
    2.2,
  );
  const pad = compact ? 18 : 38;
  const x = (n: number) => left + pad + ((Math.log(n) - x0) / (x1 - x0)) * (right - left - pad * 2);
  const y = (n: number) =>
    n === 0
      ? bottom - pad / 2
      : bottom - pad * 1.5 - ((Math.log(n) - y0) / (y1 - y0)) * (bottom - top - pad * 2.5);
  const center = x(1),
    mid = y(1);
  const graphics: object[] = [];
  const rect = (x: number, y: number, w: number, h: number, fill: string) =>
    graphics.push({
      type: "rect",
      silent: true,
      shape: { x, y, width: w, height: h },
      style: { fill },
      z: 0,
    });
  const line = (x1: number, y1: number, x2: number, y2: number, dashed = true) =>
    graphics.push({
      type: "line",
      silent: true,
      shape: { x1, y1, x2, y2 },
      style: { stroke: dashed ? color.faint : color["line-strong"], lineDash: dashed ? [4, 4] : undefined },
      z: dashed ? 1 : 3,
    });
  const text = (x: number, y: number, text: string, align = "center", fill = color.muted, bold = false) =>
    graphics.push({
      type: "text",
      silent: true,
      x,
      y,
      z: 5,
      style: {
        text,
        align,
        verticalAlign: "middle",
        fill,
        fontFamily: font.family,
        fontSize: 12,
        fontWeight: bold ? 700 : 400,
      },
    });
  rect(left, top, center - left, mid - top, color.soft);
  rect(left, mid, center - left, bottom - mid, color.work);
  rect(center, top, right - center, mid - top, color["teal-soft"]);
  rect(center, mid, right - center, bottom - mid, color["coral-soft"]);
  line(center, top, center, bottom);
  line(left, mid, right, mid);
  text(left, 12, "↑ " + plot.y, "left", color.ink, true);
  text(width / 2, height - 10, plot.x + " →", "center", color.ink, true);
  plot.quadrants.forEach((name, i) =>
    text(
      i % 2 ? right - 6 : left + 6,
      i > 1 ? bottom - 11 : top + 11,
      name,
      i % 2 ? "right" : "left",
      i === 1 ? color["teal-text"] : i === 3 ? color["coral-text"] : color.muted,
      true,
    ),
  );
  const fmt = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format;
  let edge = -Infinity;
  for (const n of [0.5, 1, 1.5, 2, 3, 5]) {
    if (x(n) < edge + 31 && n !== 1) continue;
    text(x(n), bottom + 15, "×" + fmt(n), "center", n === 1 ? color.ink : color.muted, n === 1);
    edge = x(n);
  }
  const bySize = [...points].sort((a, b) => b.value - a.value);
  const largest = bySize[0]?.value || 1;
  const selected = new Set(bySize.slice(0, compact ? 5 : 6));
  if (!compact)
    for (const property of ["growth", "resonance"] as const) {
      const ordered = [...points].sort((a, b) => a[property] - b[property]);
      if (ordered.length) {
        selected.add(ordered[0]!);
        selected.add(ordered.at(-1)!);
      }
    }
  const radius = (p: MomentumPoint) => Math.sqrt(p.value / largest) * (compact ? 14 : 26);
  const placed: { a: number; b: number; t: number }[] = [];
  const ctx = typeof document !== "undefined" ? document.createElement("canvas").getContext("2d") : null;
  if (ctx) ctx.font = "700 12px " + font.family;
  const measure = (s: string) => ctx?.measureText(s).width ?? s.length * 7;
  for (const p of selected) {
    let label = p.name;
    const cap = compact ? 125 : 210;
    while (measure(label) > cap - 8 && label.length > 1) label = label.slice(0, -1);
    if (label !== p.name) label += "…";
    const caption = momentumCaption(p, locale);
    const w = Math.max(measure(label), measure(caption)) + 10;
    const px = x(p.growth),
      py = y(p.resonance);
    let best: { a: number; b: number; t: number; cost: number } | undefined;
    for (let t = top + 39; t <= bottom - 39; t += 6)
      for (let a = left; a + w <= right; a += 8) {
        const b = a + w;
        if (placed.some((q) => a < q.b && b > q.a && Math.abs(t - q.t) < 35)) continue;
        const dx = Math.max(0, a - px, px - b),
          dy = Math.abs(t - py);
        let cost = dx * dx + dy * dy + Math.abs((a + b) / 2 - px);
        for (const other of points) {
          const ox = x(other.growth),
            oy = y(other.resonance),
            r = radius(other);
          if (ox + r > a && ox - r < b && Math.abs(oy - t) < r + 15) cost += other === p ? 100000 : 5000;
        }
        if (!best || cost < best.cost) best = { a, b, t, cost };
      }
    if (!best) continue;
    const { a, b, t } = best;
    placed.push(best);
    line(px, py, Math.min(b, Math.max(a, px)), t, false);
    text((a + b) / 2, t - 7, label, "center", color.ink, true);
    text((a + b) / 2, t + 7, caption);
  }
  return {
    grid: { left: 0, top: 0, right: 0, bottom: 0 },
    graphic: graphics,
    xAxis: { type: "value", show: false, min: 0, max: width },
    yAxis: { type: "value", show: false, inverse: true, min: 0, max: height },
    series: [
      {
        type: "scatter",
        data: points.map((p) => ({
          name: p.name,
          value: [x(p.growth), y(p.resonance)],
          symbolSize: radius(p) * 2,
          itemStyle: {
            color: selected.has(p)
              ? p.growth >= 1
                ? p.resonance >= 1
                  ? color.teal
                  : color.coral
                : color.text
              : color.faint,
            borderColor: color.canvas,
            borderWidth: 1,
          },
        })),
      },
    ],
  };
}
