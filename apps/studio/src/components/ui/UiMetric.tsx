import {UiCardHeader, type MetricHelpContent} from "./primitives/surfaces";
import type { ReactNode } from "react";
import { UiSkeleton } from "./UiEmpty";

export function UiMetrics({ children, columns }: { children: ReactNode; columns?: 4 }) {
  return <div className={columns === 4 ? "tw:grid tw:grid-cols-2 tw:lg:grid-cols-4 tw:gap-4" : "ui-metrics"}>{children}</div>;
}

export function UiMetric(
  props:
    | { label: string; help?: MetricHelpContent; headline: ReactNode; footer: ReactNode; spark?: ReactNode; compact?: boolean }
    | Parameters<typeof StandardMetric>[0],
) {
  if ("headline" in props)
    return (
      <div className="tw:grid tw:gap-1 tw:min-w-0 tw:content-start tw:tabular-nums">
        <UiCardHeader title={props.label} help={props.help}/>
        <div className="tw:flex tw:items-center tw:gap-2 tw:min-w-0 tw:min-h-9">
          <strong
            className={
              props.compact
                ? "tw:line-clamp-2 tw:text-ui-sm tw:font-bold tw:leading-snug"
                : "tw:flex tw:items-center tw:gap-2 ui-kpi"
            }
          >
            {props.headline}
          </strong>
          {props.spark && <div className="tw:flex-1 tw:min-w-0">{props.spark}</div>}
        </div>
        <div className="tw:text-ui-xs tw:text-muted-foreground">{props.footer}</div>
      </div>
    );
  return <StandardMetric {...props} />;
}
function StandardMetric({
  label,
  value,
  unit,
  sharedBase,
  base,
  loading,
  change,
  note,
}: {
  label: string;
  value?: string | null;
  unit?: string;
  /** One explanation under the entire group, still available on each help button. */
  sharedBase?: boolean;
  base: string;
  loading?: boolean;
  note?: string;
  change?: { direction: "up" | "down"; meaning: "better" | "worse" | "neutral"; text: string };
}) {
  return (
    <div className="ui-metric">
      <UiCardHeader title={label} help={{title:label,body:base,reading:note}}/>
      {loading ? (
        <UiSkeleton ariaLabel={label} label={sharedBase ? undefined : base} lines={1} />
      ) : (
        <>
          <strong>
            {value ?? "—"}
            {value && unit ? <small>{unit}</small> : null}
          </strong>
          {value && change ? (
            <span data-change={change.meaning}>
              {change.direction === "up" ? "↑" : "↓"} {change.text}
            </span>
          ) : null}
          {!sharedBase && <span className="ui-section__description">{base}</span>}
          {note ? <span className="ui-section__description">{note}</span> : null}
        </>
      )}
    </div>
  );
}

/** Responsive grid. A child can request two slots or the entire row via data-span. */
export function UiDashboardGrid({ children, label }: { children: ReactNode; label: string }) {
  return <section aria-label={label} className="ui-dashboard">{children}</section>;
}
