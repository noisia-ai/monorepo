"use client";

import { useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { UiButton } from "./UiButton";
import { UiEmpty } from "./UiEmpty";
import type { EChartsCoreOption, EChartsType } from "echarts/core";
import tokens from "../../../../../packages/ui-tokens/tokens.json";
import { SignalSourceIcon } from "./SignalSourceIcon";
import { momentumOptions, type MomentumPlot } from "./momentum";
import { cn } from "@/lib/utils";

export const palette = [tokens.color.teal, ...Object.values(tokens.chart).slice(1)];
export const seriesColor = (index: number) => palette[index % palette.length]!;
export const chartSeries = { primary: seriesColor(0), secondary: seriesColor(1) } as const;
type Track = {
  name: string;
  data: (number | null)[];
  dashed?: boolean;
  color?: string;
  secondary?: boolean;
  format?: (n: number) => string;
};
type Timeline = {
  kind: "area" | "line" | "spark";
  labels: string[];
  ticks?: string[];
  tracks: Track[];
  markers?: { x: string; y: number; label: string; color: string }[];
};
type Point = { name: string; value: number; color?: string; extra?: string };
export type Plot =
  | {kind:"configured";option:EChartsCoreOption;
      drill?: { label: string; has(index: number): boolean; open(index: number): void };
      extra?: "sankey" | "funnel" | "map";
      initial?: EChartsCoreOption}
  | MomentumPlot
  | Timeline
  | { kind: "bars" | "treemap"; compact?: boolean; rows: Point[] }
  | { kind: "stacked"; compact?: boolean; rows: Point[]; percent?: boolean }
  | { kind: "heat"; compact?: boolean; cols: string[]; rows: string[]; cells: [number, number, number][] }
  | { kind: "bubbles"; points: (Point & { interactions: number; share: number })[]; x: string; y: string };
const { color } = tokens;
const axis = {
  axisLine: { show: false },
  axisTick: { show: false },
  axisLabel: { color: color.muted, fontSize: tokens.plot.label, hideOverlap: true },
};
const numeric = {
  ...axis,
  type: "value",
  splitNumber: 4,
  minInterval: 1,
  splitLine: { lineStyle: { color: color.line } },
};
/** Keep a lone observation visible between gaps even when the axis skips its date label. */
export function isolatedSymbols(data: readonly (number | null)[]) {
  return {
    showSymbol: data.some((v, j) => v !== null && data[j - 1] == null && data[j + 1] == null),
    showAllSymbol: true,
    symbolSize: (_: unknown, point: { dataIndex: number }) =>
      data[point.dataIndex - 1] == null && data[point.dataIndex + 1] == null ? 6 : 0,
    symbol: "circle",
  } as const;
}

export function chartOptions(plot: Plot, locale: string, width = 800, height = 420): EChartsCoreOption {
  const n = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format;
  const compact = new Intl.NumberFormat(locale, { notation: "compact", maximumFractionDigits: 1 }).format;
  const y = { ...numeric, axisLabel: { ...axis.axisLabel, formatter: compact } };
  const tooltip = {
    renderMode: "richText",
    confine: true,
    backgroundColor: color.ink,
    borderWidth: 0,
    padding: 10,
    textStyle: { color: color.inverse, fontSize: tokens.plot.label },
    valueFormatter: (v: number) => n(v),
  };
  const grid = { left: 6, right: 12, bottom: 6, top: 12, containLabel: true };
  const base = { color: palette, tooltip, grid };
  switch (plot.kind) {
    case "configured":return plot.option;
    case "momentum":
      return momentumOptions(plot, locale, width, height);
    case "bars":
    case "stacked": {
      const stacked = plot.kind === "stacked";
      return {
        ...base,
        grid: stacked ? { left: 0, right: 0, top: 0, bottom: 0 } : { ...grid, right: 92 },
        xAxis: { type: "value", show: false, ...(stacked ? { max: plot.percent ? 100 : "dataMax" } : {}) },
        yAxis: {
          ...axis,
          type: "category",
          inverse: true,
          show: !stacked,
          data: stacked ? [""] : plot.rows.map((p) => p.name),
          axisLabel: {
            ...axis.axisLabel,
            width: plot.compact ? 4 * parseInt(tokens.layout.row, 10) : parseInt(tokens.layout.trend, 10),
            overflow: "break",
            lineHeight: 14,
            height: 28,
            lineOverflow: "truncate",
            interval: 0,
          },
        },
        series: stacked
          ? plot.rows.map((p, i) => ({
              type: "bar",
              name: p.name,
              stack: "total",
              data: [{ name: p.name, value: p.value }],
              barWidth: "100%",
              itemStyle: { color: p.color ?? seriesColor(i) },
            }))
          : [
              {
                type: "bar",
                barMaxWidth: tokens.plot["bar-max"],
                label: {
                  show: true,
                  position: "right",
                  color: color.text,
                  formatter: ({ dataIndex: i }: { dataIndex: number }) =>
                    plot.rows[i]?.extra ?? n(plot.rows[i]!.value),
                },
                data: plot.rows.map((p, i) => ({
                  ...p,
                  itemStyle: { color: p.color ?? seriesColor(i), borderRadius: [0, tokens.plot["bar-radius"], tokens.plot["bar-radius"], 0] },
                })),
              },
            ],
      };
    }
    case "treemap":
      return {
        ...base,
        series: [
          {
            type: "treemap",
            width: "100%",
            height: "100%",
            roam: false,
            nodeClick: false,
            breadcrumb: { show: false },
            data: plot.rows.map((p) => ({ ...p, itemStyle: { color: p.color } })),
          },
        ],
      };
    case "heat":
      return {
        ...base,
        grid: plot.compact ? { left: 0, right: 0, bottom: 0, top: 0 } : grid,
        tooltip: {
          ...tooltip,
          formatter: ({ value: [x, y, v] }: { value: number[] }) =>
            plot.rows[y!] + " · " + plot.cols[x!] + "  " + n(v!) + "%",
        },
        xAxis: { ...axis, type: "category", data: plot.cols, show: !plot.compact, position: "top" },
        yAxis: { ...axis, type: "category", data: plot.rows, show: !plot.compact, inverse: true },
        visualMap: {
          show: false,
          min: 0,
          max: Math.max(30, ...plot.cells.map((c) => c[2])),
          inRange: { color: [color["teal-soft"], color.teal] },
        },
        series: [
          {
            type: "heatmap",
            data: plot.cells,
            label: { show: true, formatter: ({ value }: { value: number[] }) => n(value[2]!) + "%" },
            itemStyle: { borderColor: color.canvas, borderWidth: 2, borderRadius: 6 },
          },
        ],
      };
    case "bubbles":
      return {
        ...base,
        grid: { ...grid, left: 26, bottom: 26, top: 25, right: 24 },
        tooltip: {
          ...tooltip,
          formatter: ({ dataIndex: i }: { dataIndex: number }) => {
            const p = plot.points[i]!;
            return [p.name, plot.x + "  " + n(p.value), plot.y + "  " + n(p.interactions)].join("\n");
          },
        },
        xAxis: { ...y, name: plot.x, nameLocation: "middle", nameGap: 27 },
        // log(1+x) keeps zero-interaction topics visible.
        yAxis: {
          ...y,
          type: "log",
          min: plot.points.length
            ? Math.max(0.1, plot.points.reduce((m, p) => Math.min(m, p.interactions + 1), Infinity) * 0.4)
            : 0.1,
          name: plot.y,
          nameLocation: "middle",
          nameGap: 40,
          axisLabel: {
            ...axis.axisLabel,
            formatter: (v: number) => (v < 1 ? "" : compact(v >= 1000 ? v : v - 1)),
          },
        },
        series: [
          {
            type: "scatter",
            data: plot.points.map((p) => ({
              name: p.name,
              value: [p.value, p.interactions + 1],
              symbolSize: Math.max(9, Math.sqrt(p.share) * 54),
              itemStyle: { color: p.color, opacity: 0.78, borderColor: color.canvas, borderWidth: 1 },
            })),
          },
        ],
      };
    default: {
      const mini = plot.kind === "spark";
      return {
        ...base,
        grid: mini ? { left: 2, right: 2, bottom: 2, top: 2 } : grid,
        tooltip: mini ? { show: false } : { ...tooltip, trigger: "axis" },
        xAxis: {
          ...axis,
          show: !mini,
          type: "category",
          boundaryGap: false,
          data: plot.labels,
          axisLabel: { ...axis.axisLabel, formatter: (v: string, i: number) => plot.ticks?.[i] ?? v },
        },
        yAxis: plot.tracks.some((t) => t.secondary)
          ? [y, { ...y, splitLine: { show: false } }]
          : { ...y, show: !mini },
        series: [
          ...plot.tracks.map((t, i) => ({
            type: "line",
            name: t.name,
            data: t.data,
            smooth: tokens.plot.smooth,
            ...isolatedSymbols(t.data),
            yAxisIndex: t.secondary ? 1 : 0,
            ...(t.format ? { tooltip: { valueFormatter: t.format } } : {}),
            color: t.color ?? seriesColor(t.dashed ? 0 : i),
            lineStyle: {
              width: mini ? tokens.plot["line-mini"] : tokens.plot.line,
              type: t.dashed ? "dashed" : "solid",
              opacity: t.dashed ? 0.5 : 1,
            },
            areaStyle: plot.kind === "area" && !t.dashed ? { opacity: tokens.plot.area } : undefined,
          })),
          ...(plot.markers?.length
            ? [
                {
                  type: "scatter",
                  label: { show: true, formatter: "{b}", position: "top" },
                  data: plot.markers.map((m) => ({
                    value: [m.x, m.y],
                    name: m.label,
                    itemStyle: { color: m.color },
                  })),
                },
              ]
            : []),
        ],
      };
    }
  }
}

export function UiChart({
  label,
  plot,
  fill,
  tall,
  onHover,onCursor,
  onPick,
  networks,
  renderer, active = true, static: fixed = false,
}: {
  label: string;
  plot: Plot;
  fill?: boolean;
  tall?: boolean;
  onHover?:(name:string|null)=>void;
  onCursor?: (index: number | null) => void;
  onPick?: (name: string, index: number) => void;
  networks?: Point[];
  renderer?: "svg" | "canvas";
  active?: boolean;
  static?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null),
    locale = useLocale();
  const tooltip = useRef<typeof import("./chart-runtime").chartTooltip | null>(null);
  const t = useTranslations();
  const [failed, setFailed] = useState(false);
  const [chart, setChart] = useState<EChartsType>();
  const [size, resized] = useState(0);
  const [cursor, point] = useState<number | null>(null);
  const timeline = plot.kind === "area" || plot.kind === "line" ? plot : null;
  const focusPoint = (i: number) => {
    if (!timeline?.labels.length) return;
    const index = Math.max(0, Math.min(i, timeline.labels.length - 1));
    point(index);
    onCursor?.(index);
    chart?.dispatchAction({ type: "showTip", seriesIndex: 0, dataIndex: index });
  };
  function scrub(e: React.PointerEvent<HTMLDivElement>) {
    if (!onCursor || !chart || !timeline) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const index = Number(chart.convertFromPixel({ xAxisIndex: 0 }, e.clientX - rect.left));
    if (Number.isFinite(index)) focusPoint(Math.round(index));
  }
  const hover=useRef(onHover);hover.current=onHover;
  const drill = useRef(plot.kind === "configured" ? plot.drill : undefined);
  drill.current = plot.kind === "configured" ? plot.drill : undefined;
  const extra = plot.kind === "configured" ? plot.extra : undefined;
  const lastPaint = useRef<{chart:EChartsType;active:boolean} | null>(null);
  const touch = useRef(false);
  const pick = useRef(onPick);
  pick.current = onPick;
  useEffect(() => {
    const node = ref.current;
    if (!node || typeof ResizeObserver === "undefined") return;
    setFailed(false);
    let closed = false,
      loading = false,
      instance: EChartsType | undefined;
    const observer = new ResizeObserver(() => {
      if (closed || !node.clientWidth || !node.clientHeight) return;
      if (instance) {
        instance.resize();
        resized((n) => n + 1);
        return;
      }
      if (loading) return;
      void load(node);
    });
    async function load(container: HTMLDivElement) {
      loading = true;
      try {
        const { init, chartTooltip, prepareChart } = await import("./chart-runtime");
        if (closed) return;
        await prepareChart(!!fixed || renderer==="svg", extra);
        if (closed) return;
        tooltip.current = chartTooltip;
        instance = init(container, null, { renderer: fixed ? "svg" : renderer });
        instance.on("mouseover",e=>hover.current?.(e.name));
        instance.getZr().on("globalout",()=>hover.current?.(null));
        instance.on("click", (event) => {
          pick.current?.(event.name, event.dataIndex);
          const row = (event.data as { rowIndex?: number } | undefined)?.rowIndex;
          if (!touch.current && row !== undefined && drill.current?.has(row)) drill.current.open(row);
        });
        setChart(instance);
      } catch {
        if (closed) return;
        instance?.dispose();
        instance = undefined;
        setChart(undefined);
        setFailed(true);
      } finally {
        loading = false;
      }
    }
    const hide = (event: PointerEvent) => {
      if (!node.contains(event.target as Node)) instance?.dispatchAction({ type: "hideTip" });
      else touch.current = event.pointerType === "touch";
    };
    document.addEventListener("pointerdown", hide, true);
    observer.observe(node);
    return () => {
      document.removeEventListener("pointerdown", hide, true);
      closed = true;
      observer.disconnect();
      delete node.dataset.plotReady;
      instance?.dispose();
    };
  }, [renderer, fixed, extra]);
  useEffect(() => {
    if (!chart || chart.isDisposed()) return;
    const option = chartOptions(plot, locale, chart.getWidth(), chart.getHeight());
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const paint = () => {
      const initial = plot.kind === "configured" && plot.initial;
      const entering = lastPaint.current?.chart !== chart || !lastPaint.current.active;
      const animate = active && !fixed && !motion.matches && option.animation !== false && (!initial || entering);
      lastPaint.current = {chart,active};
      const update = parseInt(tokens.motion["chart-update"], 10);
      if (animate && initial) chart.setOption({ ...initial, animation: false }, { notMerge: true });
      if (plot.kind === "configured") {
        const node = chart.getDom();
        const painted = () => {
          node.dataset.plotReady = "true";
          chart.off("rendered", painted);
        };
        chart.on("rendered", painted);
      }
      chart.setOption({
        animationDuration: update, animationDurationUpdate: update,
        ...option,
        tooltip: fixed ? { show: false } : tooltip.current!(plot, locale, chart.getWidth()),
        textStyle: { fontFamily: tokens.font.family, fontSize: tokens.plot.label, ...option.textStyle },
        animation: animate,
      }, { notMerge: !(animate && initial) });
    };
    paint();
    motion.addEventListener?.("change", paint);
    return () => motion.removeEventListener?.("change", paint);
  }, [chart, locale, plot, size, active, fixed]);
  return (
    <>
      {failed && <UiEmpty action={<UiButton onClick={() => setFailed(false)}>{t("App.loadingRetry")}</UiButton>}>
        {t("UiSystem.charts.error")}
      </UiEmpty>}
      <div
        ref={ref}
        hidden={failed}
        role="img"
        aria-label={label}
        tabIndex={timeline?.labels.length ? 0 : undefined}
        onPointerDown={scrub}
        onPointerMove={scrub}
        onFocus={(event) => {
          if (event.currentTarget.matches(":focus-visible")) focusPoint(0);
        }}
        onBlur={() => {
          point(null);
          chart?.dispatchAction({ type: "hideTip" });
        }}
        onKeyDown={(event) => {
          if (!timeline) return;
          const step = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
          if (step) {
            event.preventDefault();
            focusPoint((cursor ?? 0) + step);
          }
        }}
        data-plot={plot.kind}
        className={cn(
          "tw:min-w-0 tw:w-full tw:focus-visible:outline-ring tw:focus:not-focus-visible:outline-none",
          onCursor && "tw:touch-pan-y",
          plot.kind === "momentum"
            ? "ui-momentum"
            : fill
              ? "tw:h-full"
              : plot.kind === "spark"
                ? "tw:h-(--ui-layout-spark)"
                : plot.kind === "stacked"
                  ? "tw:h-5 tw:rounded-full tw:overflow-hidden"
                  : tall?"tw:h-[calc(var(--ui-layout-chart)+var(--ui-space-6))]":"tw:h-(--ui-layout-chart)",
        )}
      />
      {timeline && (
        <span className="tw:sr-only" aria-live="polite" aria-atomic="true">
          {cursor !== null &&
            [
              timeline.labels[cursor],
              ...timeline.tracks.map((t) => {
                const v = t.data[cursor];
                return t.name + " " + (v == null ? "—" : (t.format?.(v) ?? v.toLocaleString(locale)));
              }),
            ].join(" · ")}
        </span>
      )}
      {networks && (
        <div className="tw:grid tw:grid-cols-2 tw:gap-3 tw:text-ui-xs tw:md:flex tw:md:flex-wrap">
          {networks.map(({ name, extra, color }, i) => (
            <span key={name} className="tw:flex tw:gap-1 tw:items-center">
              <span
                className="tw:size-2 tw:rounded-full"
                style={{ backgroundColor: color ?? seriesColor(i) }}
              />
              <SignalSourceIcon platform={name} />
              <span className="tw:truncate">{name}</span> {extra}
            </span>
          ))}
        </div>
      )}
    </>
  );
}
