"use client";

import { useMemo, useState } from "react";
import tokens from "../../../../../packages/ui-tokens/tokens.json";
import { UiChart } from "@/components/ui/UiChart";

import { useSignalUiLanguage } from "@/components/signal/SignalReportShell";
import { Icon } from "@/components/ui/Icon";
import type { SignalDataOsTimelineModel } from "@/lib/data-os/signal-timeline";

export function SignalDataOsTimeline({ model }: { model: SignalDataOsTimelineModel }) {
  const { uiLanguage: language } = useSignalUiLanguage();
  const [metricKey, setMetricKey] = useState(model.metrics[0]?.key ?? "");
  const metric = model.metrics.find((candidate) => candidate.key === metricKey) ?? model.metrics[0];
  const chartData = useMemo(() => model.points.map((point) => ({
    month: point.month,
    label: monthLabel(point.month, language),
    mentions: point.mentions,
    metric: metric ? point.values[metric.key] : null
  })), [language, metric, model.points]);

  if (!metric) return null;

  const copy = language === "es" ? {
    eyebrow: "Data OS · cruce gobernado",
    title: "Conversación y resultado de negocio",
    compare: "Comparar con",
    mentions: "Menciones",
    months: "meses comparables",
    note: "Series agregadas de observaciones aceptadas. La coincidencia temporal no implica causalidad."
  } : {
    eyebrow: "Data OS · governed join",
    title: "Conversation and business outcome",
    compare: "Compare with",
    mentions: "Mentions",
    months: "comparable months",
    note: "Aggregated accepted observations. Temporal association does not imply causality."
  };

  return (
    <section className="signal-data-os-timeline" aria-labelledby="signal-data-os-title">
      <header className="signal-data-os-timeline__header">
        <div className="signal-data-os-timeline__title">
          <span><Icon name="layers" size={14} />{copy.eyebrow}</span>
          <h3 id="signal-data-os-title">{copy.title}</h3>
          <small>{model.overlappingMonths} {copy.months}</small>
        </div>
        <label className="signal-data-os-timeline__metric">
          <span>{copy.compare}</span>
          <select value={metric.key} onChange={(event) => setMetricKey(event.target.value)}>
            {model.metrics.map((candidate) => (
              <option key={candidate.key} value={candidate.key}>{candidate.label}</option>
            ))}
          </select>
          <Icon name="chevron-down" size={14} />
        </label>
      </header>

      <div className="signal-data-os-timeline__chart">
        <UiChart fill label={metric.label} plot={{kind:"line",labels:chartData.map(p=>p.label),tracks:[
          {name:copy.mentions,data:chartData.map(p=>p.mentions),format:compactNumber,color:tokens.color.ink},
          {name:metric.label,data:chartData.map(p=>p.metric ?? null),color:tokens.color.teal,secondary:true,format:v=>formatMetric(v,metric.unit,language)}
        ]}}/>
      </div>

      <footer>
        <span><i className="signal-data-os-timeline__legend signal-data-os-timeline__legend--mentions" />{copy.mentions}</span>
        <span><i className="signal-data-os-timeline__legend signal-data-os-timeline__legend--metric" />{metric.label}</span>
        <p><Icon name="info" size={14} />{copy.note}</p>
      </footer>
    </section>
  );
}

function monthLabel(value: string, language: "en" | "es") {
  const date = new Date(`${value}-01T00:00:00Z`);
  return new Intl.DateTimeFormat(language === "es" ? "es-MX" : "en-US", {
    month: "short",
    year: "2-digit",
    timeZone: "UTC"
  }).format(date);
}

function compactNumber(value: number) {
  return new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(value);
}

function formatMetric(value: number, unit: string | null, language: "en" | "es") {
  if (unit?.toUpperCase() === "MXN") {
    return new Intl.NumberFormat(language === "es" ? "es-MX" : "en-US", {
      style: "currency",
      currency: "MXN",
      maximumFractionDigits: 0
    }).format(value);
  }
  if (unit === "ratio") return new Intl.NumberFormat(language === "es" ? "es-MX" : "en-US", {
    style: "percent",
    maximumFractionDigits: 1
  }).format(value);
  return new Intl.NumberFormat(language === "es" ? "es-MX" : "en-US", { maximumFractionDigits: 1 }).format(value);
}
