"use client";

import { UiCardHeader } from "./primitives/surfaces";
import { type ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import { SignalSourceIcon } from "./SignalSourceIcon";
import { UiButton } from "./UiButton";
import { UiEmpty, UiSkeleton } from "./UiEmpty";
import { UiNotice } from "./UiFeedback";

export type ChartState = "ready" | "loading" | "empty" | "error" | "sparse";

export function UiChartFrame({ title, legend, source, summary, state = "ready", onRetry, children }: {
  title: string; legend: string; source: string; summary: string; state?: ChartState; onRetry?: () => void; children?: ReactNode;
}) {
  const t = useTranslations("UiSystem.charts");
  return <figure className="ui-chart" data-state={state}>
    <figcaption><UiCardHeader title={title} help={{title,body:summary,reading:source}}/></figcaption>
    {state === "ready" ? <>
      <span className="ui-chart__legend">{legend}</span>
      {children}
      <span className="ui-section__description">{summary}</span>
    </> : state === "loading" ? <UiSkeleton label={t("loading")} /> :
      state === "error" ? <UiNotice tone="error">{t("error")}
        {onRetry ? <UiButton onClick={onRetry}>{t("retry")}</UiButton> : null}</UiNotice>
      : <UiEmpty>{t(state)}</UiEmpty>}
    <span className="ui-section__description">{source}</span>
  </figure>;
}

export function UiNetworkBars({ rows, total }: {
  rows: { label: string; value: number }[]; total: number;
}) {
  const locale = useLocale();
  const ordered = [...rows].sort((a, b) => b.value - a.value);
  const percent = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 1 });
  return <ul className="ui-bars">{ordered.map(({ label, value }, index) =>
    <li key={index}>
      <SignalSourceIcon platform={label} />
      <span>{label}</span>
      <span>{value.toLocaleString(locale)} · {total ? percent.format(value / total) : "—"}</span>
      <span className="ui-bars__track"><span style={{ width: percentWidth(value, ordered[0]!.value) }} /></span>
    </li>)}</ul>;
}

function percentWidth(value: number, max: number) {
  return (max ? Math.max(0, Math.min(value / max, 1)) * 100 : 0) + "%";
}
