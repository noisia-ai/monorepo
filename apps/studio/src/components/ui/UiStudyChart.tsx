"use client";

import { useLayoutEffect, useEffect, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import type { ResolvedChart } from "../../lib/study-spec/resolved";
import type { ResolvedTheme } from "../../lib/study-spec/theme";
import { chartOptions, entrance } from "../../lib/study-page/options";
import { points, publicLabel, label, number, ms, ink, type Surface } from "../../lib/study-page/chart-data";
import { validateResolvedChart } from "../../lib/study-page/gates-chart";
import { UiChart, type Plot } from "./UiChart";
import { UiEmpty } from "./UiEmpty";
import { UiMetric, UiMetrics } from "./UiMetric";
import { UiTable } from "./UiTable";
import { SignalSourceIcon } from "./SignalSourceIcon";
import { UiButton } from "./UiButton";

export type StudyChartProps = {
  chart: ResolvedChart;
  surface?: Surface;
  active?: boolean;
  static?: boolean;
  theme?: ResolvedTheme;
  onDrill?: (token: string) => void;
};

function StudyNumbers({ chart, active, static: fixed, onDrill }: StudyChartProps) {
  const t = useTranslations("StudyPage");
  const locale = useLocale();
  const visible=points(chart,locale==="es-MX"?"es-MX":"en-US",t("other"));
  const rows=visible.map(p=>p.row);
  const columns=chart.table.columns.map(c=>({...c,label:publicLabel(c.label)}));
  const base=publicLabel(chart.table.base);
  const drill=chart.table.drill;
  const [progress, setProgress] = useState(1);
  useLayoutEffect(() => {
    if (!active || fixed || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      setProgress(1);
      return;
    }
    setProgress(0);
    const start = performance.now();
    let frame = requestAnimationFrame(tick);
    function tick(time: number) {
      const next = Math.max(0, Math.min(1, (time - start) / (ms("chart-enter") + (rows.length - 1) * ms("chart-stagger"))));
      setProgress(next);
      if (next < 1) frame = requestAnimationFrame(tick);
    }
    return () => cancelAnimationFrame(frame);
  }, [active, fixed, rows.length]);
  function fraction(i: number) {
    const delay = ms("chart-stagger") / ms("chart-enter");
    return 1 - (1 - Math.min(1, Math.max(0, progress * (1 + (rows.length - 1) * delay) - i * delay))) ** 3;
  }
  function open(i: number) {
    const token = drill?.[visible[i]!.index];
    return onDrill && token && !fixed ? () => onDrill(token) : undefined;
  }
  if (chart.type === "kpi") return <UiMetrics>{rows.map((row, i) => {
    const value = row[chart.encoding.value!];
    const title = label(row[chart.encoding.label!]) || columns.find(c => c.name === chart.encoding.value)?.label || chart.title;
    const n = number(value);
    return <div key={i} className="tw:tabular-nums">
      <UiMetric label={title} headline={fixed || n === null || fraction(i) === 1 ? label(value) :
        (fraction(i) * n).toLocaleString(locale, { maximumFractionDigits: 0 })} footer={base}/>
      {open(i) && <UiButton onClick={open(i)}>{t("drill")}</UiButton>}
    </div>;
  })}</UiMetrics>;
  // Studio limits each table to seven columns. Repeat the row header for the continuation.
  const sections = columns.length <= 7 ? [columns] : [columns.slice(0, 5), [columns[0]!, ...columns.slice(5)]];
  return <>{sections.map((fields, part) =>
    <UiTable key={part} label={publicLabel(chart.title)} columns={fields.map(c => ({ label: c.label, numeric: c.role === "measure" }))}
      rows={rows.map((row, i) => ({ key: String(i), onOpen: open(i), cells: fields.map(c => {
        const v = row[c.name], n = number(v);
        const max = Math.max(1, ...rows.map(r => Math.abs(number(r[c.name]) ?? 0)));
        const tint = c.name === "down" ? ink.coral : c.name === "up" ? ink.positive : c.name === "neutral" ? ink.warning : ink.teal;
        return <span key={c.name} className="tw:block tw:tabular-nums" style={{ opacity: fraction(i) }}>
          {["network","red"].includes(c.name) && <SignalSourceIcon platform={label(v)} size={11}/>}
          {label(v)}
          {n !== null && <span className="tw:block tw:h-1 tw:rounded-full"
            style={{ backgroundColor: tint, width: Math.abs(n) * fraction(i) * 100 / max + "%" }}/>}
        </span>;
      }) }))} />)}</>;
}

export function UiStudyChart({ chart, surface = "page", active = true, static: fixed = false, theme, onDrill }: StudyChartProps) {
  const locale = useLocale() === "es-MX" ? "es-MX" : "en-US";
  const t = useTranslations("StudyPage");
  const ref = useRef<HTMLDivElement>(null);
  const [box, resize] = useState({ width: 0, height: 0, mobile: false });
  const validation = useMemo(() => validateResolvedChart(chart, surface), [chart, surface]);
  const numbers = chart.type === "table" || chart.type === "kpi";
  const valid = validation === "ok";
  useEffect(() => {
    const node = ref.current;
    if (!node || !valid || numbers || typeof ResizeObserver === "undefined") return;
    const query = window.matchMedia("(pointer: coarse), (max-width: 767px)");
    function measure() {
      const { clientWidth: width, clientHeight: height } = node!;
      resize(prev => prev.width === width && prev.height === height && prev.mobile === query.matches ?
        prev : { width, height, mobile: query.matches });
    }
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    query.addEventListener?.("change", measure);
    measure();
    return () => { observer.disconnect(); query.removeEventListener?.("change", measure); };
  }, [valid, numbers]);
  const other = t("other"), drillLabel = t("drill");
  const drill = useRef(onDrill);
  drill.current=onDrill;
  const canDrill=!!onDrill && !fixed;
  const plot = useMemo<Plot | null | undefined>(() => {
    if (!valid || numbers || !box.width || !box.height) return;
    let option;
    try { option = chartOptions(chart, { ...box, locale, surface, theme, other, reducedMotion: fixed }); }
    catch { return null; }
    const tokens = chart.table.drill;
    const extra = chart.type==="sankey" || chart.type==="map" || chart.type==="funnel" ? chart.type : undefined;
    return { kind: "configured", option, extra, initial: entrance(option),
      drill: tokens && canDrill ? {
        label: drillLabel, has: i => !!tokens[i], open: i => { if (tokens[i]) drill.current?.(tokens[i]); },
      } : undefined };
  }, [valid, numbers, box, chart, locale, surface, theme, other, fixed, canDrill, drillLabel]);
  if (!valid || plot===null) return <UiEmpty>{t("empty")}</UiEmpty>;
  return <div data-study-chart={chart.type} data-surface={surface} data-active={active}
    className="tw:flex tw:flex-col tw:min-w-0 tw:w-full tw:h-full tw:tabular-nums">
    {chart.table.flags?.includes("base_chica") && <span className="ui-secondary">{t("small")}</span>}
    {numbers ? <StudyNumbers chart={chart} active={active} static={fixed} onDrill={onDrill}/> :
      <div ref={ref} className="tw:flex-1 tw:min-h-0 tw:min-w-0">
        {plot && <UiChart label={publicLabel(chart.title)} plot={plot} fill active={active} static={fixed}
          renderer={box.mobile || surface === "story" ? "svg" : "canvas"}/>}
      </div>}
  </div>;
}
