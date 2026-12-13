import type { ReactNode } from "react";
import { UiSkeleton } from "./UiEmpty";

export function UiMetrics({ children }: { children: ReactNode }) {
  return <div className="ui-metrics">{children}</div>;
}

export function UiMetric(
  props:
    | { label: string; headline: ReactNode; footer: ReactNode; spark?: ReactNode; compact?: boolean }
    | Parameters<typeof StandardMetric>[0],
) {
  if ("headline" in props)
    return (
      <div className="tw:grid tw:gap-1 tw:min-w-0 tw:content-start tw:tabular-nums">
        <span className="tw:text-ui-xs tw:font-medium tw:text-muted-foreground">{props.label}</span>
        <div className="tw:flex tw:items-center tw:gap-2 tw:min-w-0 tw:min-h-9">
          <strong
            className={
              props.compact
                ? "tw:line-clamp-2 tw:text-ui-sm tw:font-semibold tw:leading-snug"
                : "tw:flex tw:items-center tw:gap-2 tw:text-ui-lg tw:tracking-tight tw:font-semibold"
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
  base,
  loading,
  change,
  note,
}: {
  label: string;
  value?: string | null;
  unit?: string;
  base: string;
  loading?: boolean;
  note?: string;
  change?: { direction: "up" | "down"; meaning: "better" | "worse" | "neutral"; text: string };
}) {
  return (
    <div className="ui-metric">
      <span>{label}</span>
      {loading ? (
        <UiSkeleton label={base} lines={1} />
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
          <span className="ui-section__description">{base}</span>
          {note ? <span className="ui-section__description">{note}</span> : null}
        </>
      )}
    </div>
  );
}
