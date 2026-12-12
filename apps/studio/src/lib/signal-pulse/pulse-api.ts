import {
  type SignalPulseResolvedVisibility
} from "@/lib/signal-pulse/runtime-contracts";

type JsonRecord = Record<string, unknown>;

export type PulseOutputLike = {
  id: string;
  title: string | null;
  headline: string | null;
  summary: string | null;
  payload: unknown;
  visibilityConfig?: unknown;
  methodologySlug: string | null;
  kind: string | null;
  brandName?: string | null;
  brandFallbackName?: string | null;
  themeName?: string | null;
};

export function isSignalPulseOutput(output: PulseOutputLike | null | undefined): output is PulseOutputLike & {
  methodologySlug: "signal-pulse";
  kind: "signal_pulse";
} {
  return output?.methodologySlug === "signal-pulse" && output.kind === "signal_pulse";
}

export function sanitizePulsePeriodsForVisibility(periods: JsonRecord[], visibility: SignalPulseResolvedVisibility): JsonRecord[] {
  if (visibility.showPaidOrganic) return periods;
  return periods.map((period) => ({
    ...period,
    coverage: stripPaidCoverage(asRecord(period.coverage))
  }));
}

export function sanitizePulseChartRefsForVisibility(chartRefsInput: JsonRecord, visibility: SignalPulseResolvedVisibility): JsonRecord {
  if (visibility.showPaidOrganic) return chartRefsInput;
  const output: JsonRecord = {};
  for (const [key, value] of Object.entries(chartRefsInput)) {
    const normalizedKey = chartAlias(key);
    if (isPaidChartKey(normalizedKey)) continue;
    if (normalizedKey === "source_coverage_strip") {
      const chart = asRecord(value);
      output[key] = {
        ...chart,
        rows: arrayOfRecords(chart.rows).map((row) => ({
          ...row,
          coverage: stripPaidCoverage(asRecord(row.coverage))
        }))
      };
      continue;
    }
    output[key] = value;
  }
  return output;
}

function chartAlias(value: string) {
  const aliases: Record<string, string> = {
    galaxy: "semantic_signal_galaxy",
    semantic_galaxy: "semantic_signal_galaxy",
    impact_polarity: "impact_polarity_map",
    momentum: "signal_momentum_stream",
    coverage: "source_coverage_strip"
  };
  return aliases[value] ?? value;
}

function isPaidChartKey(value: string) {
  const key = value.toLowerCase();
  return key.includes("paid") || key.includes("organic") || key.includes("performance") || key.includes("campaign");
}

function stripPaidCoverage(coverage: JsonRecord) {
  const output = { ...coverage };
  delete output.performance;
  delete output.spend;
  delete output.impressions;
  delete output.clicks;
  delete output.conversions;
  return output;
}

function asRecord(value: unknown): JsonRecord {
  return value && typeof value === "object" && !Array.isArray(value) ? value as JsonRecord : {};
}

function arrayValue(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function arrayOfRecords(value: unknown): JsonRecord[] {
  return arrayValue(value).map(asRecord);
}
