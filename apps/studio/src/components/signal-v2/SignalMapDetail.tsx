"use client";

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import type { SignalTopicDetailStatsV1 } from "@noisia/db/signal-listening-display";
import { UiChartFrame, UiMetric, UiMetrics, UiNetworkBars, UiChart } from "@/components/ui";
import { signalPlatformNameV1 } from "./signal-display-text";

const day = 86400000;
/** Civil dates already refer to the chosen timezone. Weeks start on the first day of the cut. */
export function mapSeries(daily: SignalTopicDetailStatsV1["daily"], start: string | null, end: string | null, locale: string) {
  const from = Date.parse(start ?? daily[0]?.date ?? ""), to = Date.parse(end ?? daily.at(-1)?.date ?? "");
  const weekly = to - from >= 90 * day;
  const step = weekly ? 7 * day : day;
  const buckets = new Map<number, number>();
  for (const row of daily) {
    const bucket = from + Math.floor((Date.parse(row.date) - from) / step) * step;
    buckets.set(bucket, (buckets.get(bucket) ?? 0) + row.value);
  }
  const format = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  const tick = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", timeZone: "UTC" });
  const points = [];
  // Do not allocate unbounded arrays for malformed or extreme links.
  if (buckets.size > 1 && (to - from) / step < 10000) for (let d = from; d <= to; d += step) {
    points.push({ date: weekly ? format.formatRange(d, Math.min(d + step - day, to)) : format.format(d),
      tick: tick.format(d), value: buckets.get(d) ?? 0 });
  }
  return { weekly, points };
}

export function SignalMapDetail({ url, start, end, probable }: {
  url: string; start: string | null; end: string | null; probable?: number;
}) {
  const t = useTranslations("Listening.map");
  const locale = useLocale();
  const [attempt, retry] = useState(0);
  const [stats, setStats] = useState<SignalTopicDetailStatsV1 | null>();
  useEffect(() => {
    const controller = new AbortController();
    setStats(undefined);
    void fetch(url, { signal: controller.signal, cache: "no-store" }).then(async response => {
      const result = response.ok ? await response.json() as SignalTopicDetailStatsV1 : null;
      if (!controller.signal.aborted) setStats(result);
    }).catch(() => { if (!controller.signal.aborted) setStats(null); });
    return () => controller.abort();
  }, [url, attempt]);

  const rows = new Map<string, number>();
  for (const item of stats?.platforms ?? []) {
    const label = signalPlatformNameV1(item.label) || t("other");
    rows.set(label, (rows.get(label) ?? 0) + item.value);
  }
  const platforms = [...rows].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
  const { weekly, points } = mapSeries(stats?.daily ?? [], start, end, locale);
  const total = stats?.total.toLocaleString(locale);
  const base = stats === undefined ? t("loadingMentions") : !stats ? t("failed") : t("base");
  const common = { base, loading: stats === undefined };
  const state = stats === undefined ? "loading" : !stats ? "error" : !stats.total ? "empty" : "ready";
  const chart = { legend: t("mentions"), source: t("origin"), onRetry: () => retry(n => n + 1) };
  return <>
    <UiMetrics>
      <UiMetric label={t("mentions")} value={total} {...common}
        note={probable ? t("probable", { count: probable }) : undefined} />
      <UiMetric label={t("share")} {...common} value={stats?.shareOfMap == null ? null :
        stats.shareOfMap.toLocaleString(locale, { style: "percent", maximumFractionDigits: 1 })} />
      <UiMetric label={t("top")} {...common} value={platforms[0]?.label} />
    </UiMetrics>
    <UiChartFrame title={t(weekly ? "week" : "day")} {...chart} state={state === "ready" && !points.length ? "sparse" : state}
      summary={t("trend", { count: total ?? "", start: points[0]?.date ?? "", end: points.at(-1)?.date ?? "" })}>
      <UiChart label={t("mentions")} plot={{kind:"line",labels:points.map(p=>p.date),ticks:points.map(p=>p.tick),tracks:[{name:t("mentions"),data:points.map(p=>p.value)}]}}/>
    </UiChartFrame>
    {state !== "error" ? <UiChartFrame title={t("networks")} {...chart} state={state}
      summary={platforms.map(row => row.label + " " + row.value.toLocaleString(locale)).join(", ")}>
      <UiNetworkBars rows={platforms} total={stats?.total ?? 0} />
    </UiChartFrame> : null}
  </>;
}
