import { readsConsumerSignalV1 } from "./signal-consumer-signal-reader";
import type { SignalTopicsNarrativesOverviewV1 } from "@noisia/query-engine";
import { clientTaxonomy } from "./legacy-listening-reader";

import { clientFields } from "./client-reader";
import type { ClientContract } from "./client-contracts";
export { validReaderView } from "./client-reader";

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function decisionForClient(row: Record<string, unknown>) {
  const failed = row.status === "ready" && row.manifest_complete && Number(row.terminal_failed_roots) > 0
    && Number(row.accepted_roots) + Number(row.terminal_failed_roots) >= Number(row.expected_roots)
    && row.unknown_batches === 0 && row.unsettled_calls === 0;
  const phase = row.status === "completed"
    ? row.classification_status === "ready" && row.generation_status === "ready" ? "complete"
      : row.classification_status === "failed" ? "materializationFailed" : "materializing"
    : failed ? "technicalFailed" : row.status;
  return { status: row.status, owner_id: row.owner_id, phase };
}

const classifiedTotals = new Set(["topic.volume", "narrative.volume", "governed_entity.volume"]);
export function signalReaderPayload(payload: unknown, team: boolean, collected?: number | null, contract?: ClientContract): unknown {
  if (team) return payload;
  if (!contract || !record(payload)) return {};
  if (contract === "GET topics/[termKey]/decision") return clientFields(contract, decisionForClient(payload));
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
  if (contract === "GET series" && metric !== "conversation.volume" && metric !== "conversation.velocity"
    && Array.isArray(result.points)) {
    result.points = result.points.map(point => ({ ...point, sample_size: undefined, denominator: null }));
  }
  // Metric definitions describe the public base, even when storage uses another one.
  const output = clientFields(contract, result) as Record<string, unknown>;
  for (const groups of [output.groups, output.metric_groups]) {
    if (Array.isArray(groups)) {
      for (const group of groups) {
        if (!Array.isArray(group.metrics)) continue;
        for (const item of group.metrics) {
          if (String(item.denominator?.key).startsWith("mentions_classified_by_")) {
            item.denominator = { kind: "count", key: "included_mentions", description: "Included mentions in this filter." };
          }
        }
      }
    }
  }
  return output;
}

/** Non-cacheable routes use the same projection after tenant authorization. */
export function signalReaderResponse(request: Request, context: {
  session: { appUser: { userType: string; primaryRole: string } };
  workspace: { id: string };
}, contract: ClientContract, payload: unknown, status = 200) {
  const team = readsConsumerSignalV1(context.session.appUser, request, context.workspace.id);
  return Response.json(signalReaderPayload(payload, team, undefined, contract), { status, headers: { "Cache-Control": "private, no-store" } });
}
