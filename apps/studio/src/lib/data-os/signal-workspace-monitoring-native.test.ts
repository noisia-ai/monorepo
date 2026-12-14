import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import type { SignalWorkspaceTopicsOverviewV1, SignalWorkspaceImportedOverviewV1 } from "@noisia/query-engine";

import { monitoringCalendar } from "../signal-v2/monitoring-calendar";
import type { SignalBrandMonitoringV1 } from "../signal-v2/brand-monitoring";
import { buildNativeSignalMonitoringV1, isNativeSignalTopicsOverviewV1 } from "./signal-workspace-monitoring-native";
import { monitoringOverviewForReaderV1 } from "./signal-consumer-signal-reader";

const workspace = {
  id: "00000000-0000-4000-8000-000000000001",
  slug: "alexa-plus",
  timezone: "America/Mexico_City"
};
const base = {
  contract_version: "signal-brand-monitoring-v1",
  workspace,
  filter: { contract_version: "signal-backend-v1", date_range: { start: "2026-09-01", end: "2026-09-12" },
    timezone: workspace.timezone, granularity: "day", dimensions: {} },
  comparison: { mode: "previous_period", date_range: null },
  conversation_structure: { state: "not_available", reason: "empty", points: [], summary: {}, previous_points: [], previous_summary: null },
  sentiment: { state: "not_available" }, platforms: { state: "not_available" }, narratives: { state: "not_available" }
} as unknown as SignalBrandMonitoringV1;

const native: SignalWorkspaceTopicsOverviewV1 = {
  contract_version: "signal-workspace-topics-serving-v1",
  source: "workspace_computed",
  workspace_id: workspace.id,
  corpus_id: null,
  scope: "all_conversations",
  generation_id: "00000000-0000-4000-8000-000000000002",
  source_engine_execution_id: "00000000-0000-4000-8000-000000000003",
  is_current: true,
  is_processing: false,
  selection_revision: 1,
  filters: { date_from: null, date_to: null },
  available_dates: { date_from: "2026-08-01", date_to: "2026-09-01" },
  scope_digest: "sha256:scope",
  observed_at: "2026-09-12T00:00:00.000000Z",
  denominator: 43_159,
  coverage: { processed: 43_159, assigned_unique: 67, abstained: 12_603, noise: null, unresolved: 30_377, withheld: 0 },
  interpretation_coverage: { interpreted_unit_count: 36, expected_unit_count: 1_652, complete: false },
  quality: "not_calibrated",
  terms: [{ term_key: "early-access", kind: "topic", label: "Acceso anticipado a Alexa+", definition: "Experiencias de acceso anticipado.",
    definition_revision: 1, definition_digest: "sha256:def", selected: true, mention_count: 67, share_of_corpus: 67 / 43_159,
    basis: "computed_cluster" }],
  series: [{ date: "2026-08-31", mention_count: 100, assigned_unique: 12 },
    { date: "2026-09-01", mention_count: 120, assigned_unique: 15 }],
  limitations: ["computed_memberships_not_semantic_precision"]
};

test("native workspace data enters the shared Signal dashboard without inventing unavailable metrics", () => {
  const result = buildNativeSignalMonitoringV1(base, native);
  assert.equal(result.contract_version, "signal-brand-monitoring-v1");
  assert.equal(result.coverage.mentions, 43_159);
  assert.equal(result.volume.current_value, 43_159);
  assert.equal(result.filter.timezone, workspace.timezone);
  assert.equal(result.freshness.data.unit, "canonical_mention");
  assert.equal(result.conversation_structure.state, "not_available");
  assert.deepEqual(result.conversation_structure.points, []);
  assert.deepEqual(result.topics.buckets.map(bucket => [bucket.label, bucket.value]), [["Acceso anticipado a Alexa+", 67]]);
  assert.equal(result.sentiment.state, "not_available");
  assert.equal(result.platforms.state, "not_available");
  assert.equal(result.narratives.reason, "workspace_narrative_consolidation_pending");
  assert.equal(result.comparison.mode, "none");
});

test("consolidated native monitoring publishes narrative buckets separately from Topics", () => {
  const result = buildNativeSignalMonitoringV1(base, { ...native, coverage: { ...native.coverage, noise: 2, unresolved: 3 },
    terms: [...native.terms, { ...native.terms[0]!, term_key: "routine-change", kind: "narrative",
      label: "Alexa+ changes routines", mention_count: 41, share_of_corpus: 41 / 43_159 }] });
  assert.deepEqual(result.topics.buckets.map(bucket => bucket.key), ["early-access"]);
  assert.equal(result.narratives.state, "fresh");
  assert.deepEqual(result.narratives.buckets.map(bucket => [bucket.label, bucket.value]), [["Alexa+ changes routines", 41]]);
});

test("a client's Monitoring page keeps its narratives when the counts of what was processed stay on the server", () => {
  const consolidated = { ...native, coverage: { ...native.coverage, noise: 2, unresolved: 3 },
    terms: [...native.terms, { ...native.terms[0]!, term_key: "routine-change", kind: "narrative" as const,
      label: "Alexa+ changes routines", mention_count: 41, share_of_corpus: 41 / 43_159 }] };
  // The answer as a client receives it: the page was told whether an editor consolidated the topics by a count that no longer travels.
  const forClient = monitoringOverviewForReaderV1(consolidated, false);
  assert.equal(forClient.coverage.noise, null);
  const result = buildNativeSignalMonitoringV1(base, forClient);
  assert.equal(result.narratives.state, "fresh", "the narratives are not taken for pending");
  assert.deepEqual(result.narratives.buckets.map(bucket => [bucket.label, bucket.value]), [["Alexa+ changes routines", 41]]);
  // The page a client is drawn is the one the team is drawn, less what the page carried about the processing: how many
  // units were interpreted, and which run of the engine the map came from.
  const withoutProcessed = (page: ReturnType<typeof buildNativeSignalMonitoringV1>) => JSON.parse(JSON.stringify(page, (key, value) => key === "source_engine_execution_id" ? null
    : key === "coverage" && value && typeof value === "object" && "interpreted_unit_count" in value ? null : value));
  assert.deepEqual(JSON.parse(JSON.stringify(result)), withoutProcessed(buildNativeSignalMonitoringV1(base, consolidated)));
  assert.equal(JSON.stringify(result).includes("interpreted_unit_count"), false);
  assert.equal(result.freshness.interpretation.source_engine_execution_id, null);
  assert.equal(JSON.stringify(result).includes(native.source_engine_execution_id!), false, "the run of the engine does not travel in the page");
  assert.equal(buildNativeSignalMonitoringV1(base, consolidated).freshness.interpretation.source_engine_execution_id, native.source_engine_execution_id, "the team's page keeps it");
  assert.equal(result.freshness.data.generation_id, native.generation_id, "the id pages navigate with stays");
  // A map that no editor consolidated is told so too, and its page is the same for both readers.
  assert.deepEqual(JSON.parse(JSON.stringify(buildNativeSignalMonitoringV1(base, monitoringOverviewForReaderV1(native, false)))), withoutProcessed(buildNativeSignalMonitoringV1(base, native)));
});

test("native monitoring accepts only the exact workspace overview contract", () => {
  assert.equal(isNativeSignalTopicsOverviewV1(native, workspace.id), true);
  assert.equal(isNativeSignalTopicsOverviewV1({ ...native, workspace_id: "00000000-0000-4000-8000-000000000099" }, workspace.id), false);
  assert.equal(isNativeSignalTopicsOverviewV1({ ...native, contract_version: "signal-topics-narratives-v1" }, workspace.id), false);
  assert.equal(isNativeSignalTopicsOverviewV1(null, workspace.id), false);
});

test("stale native generations remain visibly stale in the shared dashboard", () => {
  const result = buildNativeSignalMonitoringV1(base, { ...native, is_current: false });
  assert.equal(result.freshness.state, "stale");
  assert.equal(result.volume.state, "stale");
  assert.equal(result.topics.state, "stale");
});


test("the last valid map with newer data waiting stays fresh in the shared dashboard, and says that data is waiting", () => {
  const result = buildNativeSignalMonitoringV1(base, { ...native, limitations: [...native.limitations, "new_data_not_processed"] });
  assert.equal(result.freshness.state, "fresh", "what is on screen still holds: it is not shown as stale");
  assert.equal((result.freshness.data as { new_data_pending?: boolean }).new_data_pending, true);
  // Without newer data, or once the map is really stale, there is no such notice.
  assert.equal("new_data_pending" in buildNativeSignalMonitoringV1(base, native).freshness.data, false);
  const stale = buildNativeSignalMonitoringV1(base, { ...native, is_current: false, limitations: [...native.limitations, "new_data_not_processed"] });
  assert.equal(stale.freshness.state, "stale"); assert.equal("new_data_pending" in stale.freshness.data, false);
});

test("accepted import supplies shared volume before Engine without invented classification or sentiment", () => {
  const imported: SignalWorkspaceImportedOverviewV1 = { ...native, source: "workspace_imported",
    classification_state: "pending", generation_id: null, source_engine_execution_id: null,
    quality: "not_analyzed", interpretation_coverage: null, terms: [], evidence_visible_total: 20,
    series: native.series.map(point => ({ ...point, assigned_unique: null })),
    coverage: { processed: null, assigned_unique: null, abstained: null, noise: null, unresolved: null, withheld: null } };
  const result = buildNativeSignalMonitoringV1(base, imported);
  assert.equal(result.volume.current_value, imported.denominator);
  assert.deepEqual(result.volume.points.map(point => point.value), [100, 120]);
  assert.equal(result.freshness.data.generation_id, null);
  assert.equal(result.freshness.interpretation.quality, "not_analyzed");
  assert.equal(result.topics.state, "not_available");
  assert.equal(result.sentiment.state, "not_available");
  assert.equal(result.narratives.state, "not_available");
  assert.deepEqual(result.topics.buckets, []);
});

test("a kept view served while it is computed again says so on the page, and only then", () => {
  const meanwhile = buildNativeSignalMonitoringV1(base, { ...native, kept_view: { updating: true, computed_at: "2026-12-12T06:42:00.000Z" } });
  assert.deepEqual([(meanwhile.freshness.data as { view_updating?: boolean }).view_updating, (meanwhile.freshness.data as { view_computed_at?: string }).view_computed_at],
    [true, "2026-12-12T06:42:00.000Z"]);
  // Everything else of the page is the kept view's.
  const plain = buildNativeSignalMonitoringV1(base, native);
  assert.equal("view_updating" in plain.freshness.data, false);
  assert.deepEqual({ ...meanwhile.freshness.data, view_updating: undefined, view_computed_at: undefined }, { ...plain.freshness.data, view_updating: undefined, view_computed_at: undefined });
  assert.deepEqual({ ...meanwhile, freshness: null }, { ...plain, freshness: null });
  // The page says it in the place it says how current the data is, after new data waiting and never beside «up to date».
  const page = readFileSync(new URL("../../components/signal-v2/SignalV2BrandMonitoring.tsx", import.meta.url), "utf8");
  assert.match(page, /const viewUpdating = \(data\.freshness\.data as \{ view_updating\?: boolean \}\)\.view_updating === true;/u);
  assert.match(page, /: viewUpdating \? <span className="ui-secondary"\s+title=\{t\("freshness\.updatingBody"\)\}><span \/>\{t\("freshness\.updating"\)\}<\/span>/u);
  for (const locale of ["es-MX", "en-US"]) {
    const messages = readFileSync(new URL(`../../../messages/${locale}.json`, import.meta.url), "utf8");
    assert.match(messages, /"freshness": \{\s+"updating": "[^"]+",\s+"updatingBody": "[^"]+",\s+"newData": /u, locale);
  }
});

test("the daily chart keeps the selected end even when the last observation is in September", () => {
  const rows = Array.from({ length: 16 }, (_, i) => ({
    day: `2026-09-${String(i+1).padStart(2,"0")}`, value: i
  }));
  const { days, values, gaps } = monitoringCalendar(rows, { start: "2026-09-01", end: "2026-11-29" });
  assert.equal(days.length, 90);
  assert.equal(days.at(-1), "2026-11-29");
  assert.equal(values[0], 0);
  assert.equal(values[15], 15);
  assert.ok(values.slice(16).every(value => value === null));
  assert.deepEqual(gaps, [{ start: "2026-09-17", end: "2026-11-29" }]);
});

test("missing days stay distinct from measured zero across DST and sparse periods stay sparse", () => {
  const rows = [{day:"2026-03-09",value:0},{day:"2026-03-07",value:4}];
  const { values, gaps } = monitoringCalendar(rows, {start:"2026-03-06",end:"2026-03-09"});
  assert.deepEqual(values,[null,4,null,0]);
  assert.equal(gaps.length,2);
  assert.deepEqual(monitoringCalendar(rows).values,[0,4]);
  assert.equal(monitoringCalendar(rows,{start:"0001-01-01",end:"9999-12-31"}).days.length,2);
});
