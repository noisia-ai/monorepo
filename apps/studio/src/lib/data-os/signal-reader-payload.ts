import { readsConsumerSignalV1 } from "./signal-consumer-signal-reader";
import type { SignalTopicsNarrativesOverviewV1 } from "@noisia/query-engine";
import { clientTaxonomy } from "./legacy-listening-reader";

// Operational measures can also occur inside persisted cards, records and lineage.
// Keep the typed projections for fields whose meaning depends on the surface.
const privateFields = new Set([
  "classified_mentions", "unclassified_mentions", "processed_mentions", "pending_mentions",
  "rejected_mentions", "analyzed_mentions", "coded_mentions_total", "share_of_classified",
  "share_of_findings_pct", "classified_sentiment", "tag_assertions", "source_coverage",
  "membership_population", "interpretation_coverage", "assigned_unique", "evidence_visible_total",
  "evidence_constituent_count", "evidence_withheld_count", "evidence_visible_count", "metric_denominator_count",
  "classified", "unclassified", "emotion_classified", "sentiment_known", "measured_mentions",
  "classification_processed_roots", "classification_total_roots", "processed_roots", "classified_roots",
  "pending_roots", "rejected_roots", "answered", "analyzed_roots", "sentiment_denominator"
]);

type Row = Record<string, unknown>;
function record(value: unknown): value is Row {
  return value !== null && typeof value === "object" && !Array.isArray(value) && !(value instanceof Date);
}

type Sample = "label" | "volume" | "chart";
function publicFields(value: unknown, sample?: Sample): unknown {
  if (Array.isArray(value)) return value.map(item => publicFields(item, sample));
  if (!record(value)) return value;
  const entries: [string, unknown][] = [];
  for (const [key, item] of Object.entries(value)) {
    // Null placeholders on the native overview mean "not measured".
    if (item != null && (privateFields.has(key) || (key === "coverage" && typeof item === "number"))) continue;
    // In a breakdown sample_size is the count of a label. On legacy charts
    // clientMonitoring has already replaced both fields with that same count.
    if (key === "sample_size" && sample !== "label" && sample !== "volume"
      && !(sample === "chart" && item === value.value)) continue;
    if (key === "denominator" && record(item) && String(item.key).startsWith("mentions_classified_by_")) {
      entries.push([key, { kind: "count", key: "included_mentions", description: "Included mentions in this filter." }]);
    } else {
      let child: Sample | undefined;
      if (sample === "chart") child = "chart";
      if (key === "buckets" && typeof value.metric_key === "string") child = "label";
      if (key === "points" && (value.metric_key === "conversation.volume" || value.metric_key === "conversation.velocity")) child = "volume";
      entries.push([key, publicFields(item, child)]);
    }
  }
  return Object.fromEntries(entries);
}

const classifiedTotals = new Set(["topic.volume", "narrative.volume", "governed_entity.volume"]);
export function signalReaderPayload(payload: unknown, team: boolean, collected?: number | null): unknown {
  if (team) return payload;
  if (!record(payload)) return publicFields(payload);
  const result = { ...payload };
  if (result.topics_narratives) {
    result.topics_narratives = clientTaxonomy(result.topics_narratives as SignalTopicsNarrativesOverviewV1);
  }

  const metric = result.metric_key;
  if (typeof metric === "string") {
    const share = metric.endsWith(".share");
    if (share && Array.isArray(result.buckets)) {
      result.buckets = result.buckets.map(bucket => {
        const count = bucket.sample_size;
        const available = collected != null && collected > 0 && Number.isSafeInteger(count)
          && count >= 0 && count <= collected && bucket.state !== "not_available";
        return { ...bucket, denominator: collected ?? null, value: available ? count / collected : null,
          state: available ? bucket.state : "not_available" };
      });
    }
    if (metric === "engagement.average_per_mention" && Array.isArray(result.points)) {
      result.points = result.points.map(point => ({ ...point, denominator: null }));
    }
    // Unlabelled taxonomy totals count assigned mentions. A comparison or
    // delta would disclose the same totals even without the original series.
    if (share || classifiedTotals.has(metric)) {
      if (Array.isArray(result.points)) result.points = [];
      if (record(result.current) && record(result.comparison)) {
        result.current = { ...result.current, value: null };
        result.comparison = { ...result.comparison, value: null };
        result.delta = result.delta_ratio = null;
      }
    }
  }
  return publicFields(result, "conversation_structure" in result ? "chart" : undefined);
}

/** Non-cacheable routes use the same projection after tenant authorization. */
export function signalReaderResponse(request: Request, context: {
  session: { appUser: { userType: string; primaryRole: string } };
  workspace: { id: string };
}, payload: unknown, status = 200) {
  const team = readsConsumerSignalV1(context.session.appUser, request, context.workspace.id);
  return Response.json(signalReaderPayload(payload, team), { status, headers: { "Cache-Control": "private, no-store" } });
}
