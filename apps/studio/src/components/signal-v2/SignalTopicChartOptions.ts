import tokens from "../../../../../packages/ui-tokens/tokens.json";
import { chartSeries } from "../ui/UiChart";
import type { EChartsCoreOption } from "echarts/core";

const GRID = tokens.color.fill;
const MUTED = tokens.color.muted;
const TEXT = tokens.color.text;

export type SignalTopicTrendPoint = {
  label: string;
  value: number;
};

export type SignalTopicSentimentCounts = {
  negative: number;
  neutral: number;
  positive: number;
};

export function buildSignalTopicTrendOption(
  points: SignalTopicTrendPoint[],
  seriesName: string,
  animation = true
): EChartsCoreOption {
  return {
    animation,
    grid: { top: 16, right: 8, bottom: 36, left: 40 },
    tooltip: {
      trigger: "axis",
      confine: true,
      backgroundColor: tokens.color.canvas,
      borderColor: tokens.color["line-strong"],
      borderWidth: 1,
      textStyle: { color: TEXT, fontFamily: tokens.font.family, fontSize: tokens.plot.label },
      extraCssText: `border-radius:${tokens.radius.control};box-shadow:${tokens.shadow.float}`
    },
    xAxis: {
      type: "category",
      boundaryGap: false,
      data: points.map((point) => point.label),
      axisLine: { lineStyle: { color: GRID } },
      axisTick: { show: false },
      axisLabel: {
        color: MUTED,
        fontFamily: tokens.font.family,
        fontSize: tokens.plot.label,
        hideOverlap: true
      }
    },
    yAxis: {
      type: "value",
      minInterval: 1,
      axisLabel: {
        color: MUTED,
        fontFamily: tokens.font.family,
        fontSize: tokens.plot.label
      },
      splitLine: { lineStyle: { color: GRID } }
    },
    series: [{
      name: seriesName,
      type: "line",
      smooth: tokens.plot.smooth,
      showSymbol: false,
      lineStyle: { color: chartSeries.primary, width: tokens.plot.line },
      itemStyle: { color: chartSeries.primary },
      areaStyle: { color: chartSeries.primary, opacity: tokens.plot.area },
      data: points.map((point) => point.value)
    }]
  };
}

// Leave a gap rather than enlarging the labelled slices to fill the circle.
export function sentimentArc(labelled: number, collected: number) {
  return {startAngle:90, endAngle: collected > labelled ? 90 - 360 * labelled / collected : -270, stillShowZeroSum:false};
}

export function buildSignalTopicSentimentOption(
  counts: SignalTopicSentimentCounts,
  labels: { negative: string; neutral: string; positive: string; unclear?: string },
  animation = true,
  collected?: number
): EChartsCoreOption {
  const labelled = counts.positive + counts.neutral + counts.negative;
  const total = collected ?? labelled;
  const remainder = labels.unclear && total > labelled
    ? [{ name: labels.unclear, value: total - labelled, itemStyle: { color: tokens.color.faint } }] : [];
  return {
    animation,
    tooltip: {
      trigger: "item",
      confine: true,
      formatter: (params: unknown) => {
        const item = params as { name?: string; value?: number; percent?: number };
        return `<strong>${item.name ?? ""}</strong><br/>${item.value ?? 0} · ${(total ? 100 * Number(item.value ?? 0) / total : 0).toFixed(1)}%`;
      },
      backgroundColor: tokens.color.canvas,
      borderColor: tokens.color["line-strong"],
      borderWidth: 1,
      textStyle: { color: TEXT, fontFamily: tokens.font.family, fontSize: tokens.plot.label },
      extraCssText: `border-radius:${tokens.radius.control};box-shadow:${tokens.shadow.float}`
    },
    graphic: [{
      type: "text",
      left: "center",
      top: "middle",
      style: {
        text: String(total),
        fill: TEXT,
        font: `${tokens.font.bold} ${tokens.text.kpi} ${tokens.font.family}`,
        textAlign: "center",
        textVerticalAlign: "middle"
      }
    }],
    series: [{
      type: "pie",
      ...sentimentArc(remainder.length ? total : labelled, total),
      radius: ["58%", "78%"],
      center: ["50%", "50%"],
      minAngle: 0,
      itemStyle: { borderColor: tokens.color.canvas, borderWidth: 2 },
      label: { show: false },
      emphasis: { scaleSize: 4 },
      data: [
        { name: labels.positive, value: counts.positive, itemStyle: { color: tokens.color.positive } },
        { name: labels.neutral, value: counts.neutral, itemStyle: { color: tokens.color.muted } },
        { name: labels.negative, value: counts.negative, itemStyle: { color: tokens.color.coral } },
        ...remainder
      ]
    }]
  };
}
