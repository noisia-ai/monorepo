import type { ReactNode } from "react";
import { UiSkeleton } from "./UiEmpty";

export function UiMetrics({ children }: { children: ReactNode }) {
  return <div className="ui-metrics">{children}</div>;
}

export function UiMetric({ label, value, unit, base, loading, change, note }: {
  label: string; value?: string | null; unit?: string; base: string; loading?: boolean; note?: string;
  change?: { direction: "up" | "down"; meaning: "better" | "worse" | "neutral"; text: string };
}) {
  return <div className="ui-metric">
    <span>{label}</span>
    {loading ? <UiSkeleton label={base} lines={1} /> : <>
      <strong>{value ?? "—"}{value && unit ? <small>{unit}</small> : null}</strong>
      {value && change ? <span data-change={change.meaning}>{change.direction === "up" ? "↑" : "↓"} {change.text}</span> : null}
      <span className="ui-section__description">{base}</span>
      {note ? <span className="ui-section__description">{note}</span> : null}
    </>}
  </div>;
}
