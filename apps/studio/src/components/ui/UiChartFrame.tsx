"use client";

import { useState, type ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import { CartesianGrid, LineChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { SourceIcon } from "./SourceIcon";
import { UiButton } from "./UiButton";
import { UiEmpty, UiSkeleton } from "./UiEmpty";
import { UiNotice } from "./UiFeedback";

export type ChartState = "ready" | "loading" | "empty" | "error" | "sparse";

export function UiChartFrame({ title, legend, source, summary, state = "ready", onRetry, children }: {
  title: string; legend: string; source: string; summary: string; state?: ChartState; onRetry?: () => void; children?: ReactNode;
}) {
  const t = useTranslations("UiSystem.charts");
  return <figure className="ui-chart" data-state={state}>
    <figcaption>{title}</figcaption>
    {state === "ready" ? <>
      <span className="ui-chart__legend">{legend}</span>
      {children}
      <span className="ui-chart__summary">{summary}</span>
    </> : state === "loading" ? <UiSkeleton label={t("loading")} /> :
      state === "error" ? <UiNotice tone="error">{t("error")}
        {onRetry ? <UiButton onClick={onRetry}>{t("retry")}</UiButton> : null}</UiNotice>
      : <UiEmpty>{t(state)}</UiEmpty>}
    <span className="ui-section__description">{source}</span>
  </figure>;
}

/** The label includes the full civil day or week. Ticks may use a shorter form. */
export function UiTrend({ data, label }: { data: { date: string; tick: string; value: number }[]; label: string }) {
  const locale = useLocale();
  const [touch, setTouch] = useState(false);
  const [pointer, setPointer] = useState(false);
  return <div className="ui-trend" data-pointer={pointer} onKeyDown={() => setPointer(false)}
    onBlur={() => setPointer(false)} onPointerDown={event => { setPointer(true); setTouch(event.pointerType === "touch"); }}>
    <ResponsiveContainer width="100%" height="100%" minWidth={0}>
      <LineChart data={data}>
        <CartesianGrid vertical={false} stroke="var(--ui-color-line)" />
        <XAxis dataKey="date" tickFormatter={date => data.find(row => row.date === date)?.tick ?? date}
          stroke="var(--ui-color-muted)" tickLine={false} axisLine={false} />
        <YAxis width="auto" allowDecimals={false} stroke="var(--ui-color-muted)" axisLine={false} tickLine={false} />
        <Tooltip trigger={touch ? "click" : "hover"} isAnimationActive={false}
          content={({ active, payload }) => {
            const point = payload?.[0]?.payload;
            return active && point ? <div className="ui-trend__point">{point.date} · {label} {point.value.toLocaleString(locale)}</div> : null;
          }} />
        <Line dataKey="value" stroke="var(--ui-color-teal)" dot={false} isAnimationActive={false} />
      </LineChart>
    </ResponsiveContainer>
  </div>;
}

export function UiNetworkBars({ rows, total }: {
  rows: { label: string; value: number }[]; total: number;
}) {
  const locale = useLocale();
  const ordered = [...rows].sort((a, b) => b.value - a.value);
  const percent = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 1 });
  return <ul className="ui-bars">{ordered.map(({ label, value }, index) =>
    <li key={index}>
      <SourceIcon value={label} />
      <span>{label}</span>
      <span>{value.toLocaleString(locale)} · {total ? percent.format(value / total) : "—"}</span>
      <span className="ui-bars__track"><span style={{ width: percentWidth(value, ordered[0]!.value) }} /></span>
    </li>)}</ul>;
}

function percentWidth(value: number, max: number) {
  return (max ? Math.max(0, Math.min(value / max, 1)) * 100 : 0) + "%";
}
