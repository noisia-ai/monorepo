import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import test from "node:test";
import ts from "typescript";
import { clientFields, readerViews } from "./client-reader";
import { clientContracts, type ClientContract } from "./client-contracts";
import { type ReaderShape, leaf, pickReaderFields } from "./reader-shape";
import { apiGuardPolicies, denied } from "../auth/api-guard-policies.test-data";
import { readsConsumerSignalV1 } from "./signal-consumer-signal-reader";

const testUrl = process.env.DATABASE_URL;
process.env.DATABASE_URL = "postgres://unit:test@127.0.0.1:1/noisia_test";
const serving = await import("./signal-workspace-serving");

const { signalClientServingViewFromRequestV1 } = await import("./signal-module-serving-scope");
const { SIGNAL_CLIENT_GOVERNED_VIEW_KEYS, SignalBackendContractError } = await import("@noisia/query-engine");
const root = join(process.cwd(), "src/app/api/data-os/signal");
const workspaceId = "workspace";
const topic = "topics-narratives/[kind]/[termKey]";
const finding = "triggers-barriers/findings/[findingId]";
const query = "start=2026-09-01&end=2026-09-02&granularity=day";
const native = "view=all_conversations";
const comparison = "&comparison_start=2026-08-01&comparison_end=2026-08-02";
const readers = ["client_viewer", "client_admin", "preview"] as const;
type Reader = typeof readers[number] | "team";

// Each private number is distinct from public volume (100) and label count (23).
const internal = { future_private_measure: "internal-only", classified_mentions: 71, processed_mentions: 81, pending_mentions: 11,
  rejected_mentions: 13, share_of_classified: 23 / 71, analyzed_mentions: 79, sample_size: 67 };
const visibleCoding = { polarity: "trigger", layer: "personal", ambiguous: false, emergent_tags: ["Delivery"] };
const mention = { tb_classification: { analysis_id: "private", codings: [{ ...visibleCoding, ...internal }] } };
const health = { assets: 2, passed: 1, warnings: 1, failed: 0, total_sources: 2, active_sources: 2, unhealthy_sources: 0 };
const coverage = { included_mentions: 100, ...internal };
const term = { mention_count: 23, share_of_classified: 23 / 71 };
const section = { coverage, terms: [term], series: [{ mention_count: 71, denominator: 100, share_of_included: 0.71 }] };
const taxonomy = { topics: section, narratives: section };
const evidence = { items: [{ mention_id: "example", text: "Synthetic", ...internal }], evidence_access: { state: "available", metric_denominator_count: 71, evidence_withheld_count: 11 },
  records: [{ mention_id: "example", nested: [internal] }], page: { total_count: 1, next_cursor: null } };
const overview = { denominator: 100, coverage: { processed: 81 }, series: [{ assigned_unique: 71 }], nested: [internal] };
const detail = { term, coverage, sentiment: { positive: 23, classified_mentions: 71 }, series: [] };
const cards = { items: [
  { kind: "volume_momentum", metric: { current: 100, previous: null }, chart: { items: [internal] } },
  { kind: "sentiment_balance", metric: { current: 23 / 71 }, evidence: { evidence_count: 71 },
    chart: { type: "donut", items: [{ key: "positive", value: 23 }, { key: "neutral", value: 48 }], previous_items: [] } }
] };
const buckets = [{ key: "positive", label: "positive", state: "available", denominator: 71, sample_size: 23, value: 23 / 71 }];
const breakdown = { buckets, previous_buckets: [] };
const monitoring = { volume: { current_value: 100, points: [], previous_points: [] }, freshness: { data: {} },
  conversation_structure: { points: [], previous_points: [], summary: { mentions: 100, classified_sentiment: 71 }, attention: {} },
  attention: {}, sentiment: breakdown, platforms: breakdown, emotions: breakdown, topics: { buckets: [] },
  narratives: { buckets: [] }, monthly_insights: cards };
const groups = [{ metrics: [{ key: "sentiment.share", denominator: { key: "mentions_classified_by_sentiment_polarity" } }] }];
const ready = (payload: object) => ({ status: "ready", payload, etagSeed: "same-materialization" });
const scope = { rollout_mode: "legacy" };
const shadow = async () => ({ outbox_duration_ms: 0 });
const require = createRequire(import.meta.url);
type Handler = (req: Request, context: object) => Promise<Response>;
const compiled = new Map<string, string>();

// Execute the route itself, including its response helpers. Replace authorization and
// storage at the module boundary so neither Postgres nor a worker can be contacted.
async function get(path: string, reader: Reader, params = query, volume: number | null = 100, etag = "", method = "GET", body: object = {}) {
  const request = new Request("https://studio.invalid/" + path + "?" + params, {
    method, body: method === "GET" ? undefined : JSON.stringify(body), headers: {
    "sec-fetch-site": "same-origin", "x-studio-export": "1", "content-type": "application/json", "idempotency-key": key,
    cookie: reader === "preview" ? "noisia-listening-preview-workspace=1" : "", "if-none-match": etag
  } });
  const staff = reader === "team" || reader === "preview";
  const appUser = { id: "reader", primaryRole: staff ? "analyst" : reader, userType: staff ? "noisia_internal" : "client" };
  const context = async () => ({ isInternalUser: readsConsumerSignalV1(appUser, request, workspaceId),
    workspace: { id: workspaceId, timezone: "UTC", subject: { type: "brand", id } }, session: { appUser }, servingScope: scope, readScope: scope });
  const metric_key = new URL(request.url).searchParams.get("metric_key");
  const load = {
    ...serving, ...operations, loadSignalWorkspaceContextForImport: context, loadSignalWorkspaceContextForSourceRead: context,
    requireIdempotencyKey: () => key, semanticContextResponse: (body: object, status = 200) => Response.json(body, {status}),
    loadSignalWorkspaceModuleContext: async (_id: string, _module: string, req: Request) => {
      try { signalClientServingViewFromRequestV1(req); }
      catch (error) { return { response: serving.signalBackendErrorResponse(error) }; }
      return context();
    }, loadSignalWorkspaceContext: context, loadSignalWorkspaceContextForTopics: context,
    signalBackendErrorResponse: (e: Error) => { throw e; }, topicError: (e: Error) => { throw e; },
    resolveSignalModuleServingScopeV1: async () => scope, signalModuleServingEtagSeedV1: (v: string) => v,
    loadSignalWorkspaceHomeV1: async () => ({ topics_narratives: taxonomy, metric_groups: groups, strategic: { current: null } }),
    loadSignalBootstrapV1: async () => ({ coverage: { mentions: 100 }, metric_groups: [internal] }),
    loadSignalMetricGroupsV1: async () => ({ groups }),
    loadSignalFacetsV1: async () => ({ facets: { emotion: [internal] } }),
    loadSignalLineageV1: async () => ({ materializations: [internal] }),
    loadSignalInterpretationsV1: async () => ({ interpretations: [internal] }),
    loadSignalStrategicReleasesV1: async () => ({ history: [internal] }),
    loadSignalBreakdownV1: async () => ready({ metric_key, buckets }),
    loadSignalServingMaterializationRowsV1: async (args: { readScope: object; filter: {date_range:{start:string}}; metricKey:string }) => {
      assert.equal(args.readScope, scope);
      assert.equal(args.filter.date_range.start, "2026-09-01");
      assert.equal(args.metricKey, "conversation.volume");
      return volume == null ? [] : [{ value: String(volume / 2) }, { value: volume / 2 }];
    },
    loadSignalSeriesV1: async () => ready({ metric_key, points: [{ value: metric_key?.endsWith(".share") ? null : 71, denominator: 71, sample_size: 71 }] }),
    loadSignalComparisonV1: async () => ready({ metric_key, current: { value: 71 }, comparison: { value: 67 }, delta: 4, delta_ratio: 4/67 }),
    loadSignalBrandMonitoringV1: async () => monitoring,
    loadWorkspaceMonitoringInsightsV1: async () => ({ monthly_insights: cards }),
    scheduleSignalBrandMonitoringShadowV1: shadow, scheduleSignalTopicsNarrativesShadowV1: shadow, scheduleSignalMentionsShadowV1: shadow,
    loadSignalMentionsV1: async () => ({ ...evidence, records: [mention] }),
    loadNativeSignalMentionsV1: async () => ({ ...evidence, records: [mention],
      native: { source: "workspace_imported", classification_state: "pending", ...internal } }),
    loadSignalWorkspaceMentionAttributeOptionsV1: async () => [internal],
    loadSignalTopicsNarrativesOverviewV1: async () => taxonomy, signalTopicsNarrativesOverviewContentHashV1: JSON.stringify,
    signalTaxonomyComparisonRangeV1: () => null, signalTaxonomyKindV1: () => "topic", loadSignalTaxonomyTermDetailV1: async () => detail,
    loadSignalTaxonomyLineageV1: async () => ({ materializations: [internal] }),
    loadSignalTaxonomyEvidenceV1: async () => evidence, loadNativeSignalTopicEvidenceV1: async () => evidence,
    loadNativeSignalTopicsV1: async () => overview, loadNativeSignalTopicDetailV1: async () => detail,
    loadNativeSignalTopicReadBundleV1: async () => ({ overview, detail }), loadNativeSignalTopicsPageV1: async () => ({ overview }),
    nativeTopicsViewV1: () => params === native, allowImportedSignalFallbackV1: () => true,
    loadSignalTaxonomyInsightsV1: async () => ({ state: "ready", enrichment: internal,
      result: { sample: internal, window: { start: "2026-09-01", end: "2026-09-02", days: 2 }, calculated_through: "2026-09-02", items: [] } }),
    loadSignalTriggersBarriersOverviewV2: async () => ({ cut: {}, filter: {}, findings: [], metrics: { coded_mentions_total: 71 },
      initial_evidence: evidence, corpus: { total_mentions: 100 } }),
    loadSignalTriggersBarriersCutV2: async () => ({}), loadSignalTriggersBarriersFindingV2: async () => ({ actions: [internal] }),
    loadSignalTriggersBarriersEvidenceV2: async () => evidence, loadSignalTriggersBarriersSeriesV2: async () => evidence
  };
  const published = /^(auth|corpora|signal|pulse|data-os|signal-v2)\//.test(path);
  const file = published ? join(root, "../..", path, "route.ts") : join(root, "[workspaceId]", path, "route.ts");
  const chain = { from: async () => [{ id, name: "One", ...internal }] };
  const live = { total: 100, rows: [{ text: "Synthetic", mentionId: id, ...internal }], ...internal };
  Object.assign(load, {
    getAuthenticatedAppUser: async () => ({ appUser: { ...appUser, status: "active" }, kindeUser: { id } }),
    db: { select: () => chain }, brands: {}, userBrandAccess: {}, organizations: {},
    loadDataOsPulseContext: async () => ({ session: { appUser }, output: { id, studyCorpusId: id } }),
    getPulseLiveData: async () => ({ ...internal, source_health: { ...health, ...internal },
      dashboard_data_refs: [{ ref_key: "public-summary", visibility: { internal: false, ...internal }, ...internal }], signals: [{ canonical_title: "One", ...internal }] }),
    parsePulseLiveMetricFilters: () => ({}), parsePulseLiveCorpusFilters: () => ({}),
    listPulseLiveMetrics: async () => ({ ...internal, metrics: [{ volume: 100, ...internal }] }),
    listPulseLiveCorpus: async () => ({ ...internal, mentions: [{ title: "One", ...internal }] }),
    resolveLegacyOutputSignalWorkspaceForUser: async () => ({ id }),
    readMonthlyInsightRun: async () => ({ status: "completed", ...internal }),
    retrieveSignalSemanticContext: async () => ({ embeddingAvailable: true, matches: [] }),
    isSignalChatLlmEnabled: () => false,
    readSignalHistory: async () => ({ rows: [] }), groupHistorySignals: () => [{ title: "One", ...internal }],
    buildHistoryTimeline: () => [], getPublishedCorpusExplorer: async () => live,
    readLiveExplorer: async () => [{ rows: [{ total: 100 }] }, live, ...Array(5).fill({ rows: [] })],
    readComposerCandidates: async () => ({ rows: [] }), normalizeStudyAnalysisPlan: () => ({ selected_lenses: [] }),
    normalizeComposerRow: (row: unknown) => row, filterComposerSignals: () => [], dedupeComposerSignals: () => [], buildComposerModules: () => [],
    readComposerEditorial: async () => ({ rows: [] }), buildComposerDraft: () => ({}),
    applyComposerEditorialCut: () => ({ modules: [], opportunities: [], risks: [], draft: {} }),
    getSignalOutputForUser: async () => ({ methodologySlug: "signal-pulse", kind: "signal_pulse", snapshotId: id, tbAnalysisId: id, studyCorpusId: id }),
    getSignalServingContractVersion: () => null, hasSignalServingContract: () => false,
    loadPublishedSignalOverview: async () => body, isUndefinedTableError: () => false });
  function handlers(file: string) {
    if (!compiled.has(file)) compiled.set(file, ts.transpileModule(readFileSync(file, "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
    }).outputText);
    const api: Record<string, Handler> = {};
    const local = createRequire(file);
    new Function("require", "exports", compiled.get(file)! )((id: string) => {
      if (id.endsWith("/corpus-explorer-route")) return handlers(join(root, "../../../../lib/live-intelligence/corpus-explorer-route.ts"));
      if (id === "@noisia/query-engine") return { ...require(id),
        validateSignalAcquisitionImportInputV2: () => ({ supersedes_import_key: null, query_evidence: { class: "unavailable" } }) };
      if (id === "zod" || id === "next/server") return require(id);
      if (id === "@noisia/db/signal-listening-display") return { ...local(id), ...load };
      const helpers = ["listening-preview", "workspace-monitoring-insights", "operation-view", "api/responses",
        "app-navigation", "auth/roles", "import-receipt-projection", "signal-labeling-settings", "signal-listening-api",
        "signal-study-api", "study-visibility", "signal-strategic-releases", "_lib"];
      if (id.includes("reader") || helpers.some(helper => id.endsWith("/" + helper))) return { ...local(id), ...load };
      return load;
    }, api);
    return api;
  }
  const response = await handlers(file)[method]!(request, { params: Promise.resolve({ workspaceId, outputId: id, importBatchId: id, studyId: id, kind: "topic", termKey: "example", findingId: "one" }) });
  if (reader !== "team" && response.ok) {
    const base = method + " " + (path || "home");
    const url = new URL(request.url);
    const variant = url.searchParams.has("dashboard") ? "?dashboard=1" : url.searchParams.has("detail") ? "?detail"
      : url.searchParams.get("view") === "all_conversations" ? "?view=all_conversations" : "";
    const contract = base + variant in clientContracts ? base + variant : base;
    assert.ok(Object.hasOwn(clientContracts, contract), contract);
    assertPublished(await response.clone().json(), clientContracts[contract as ClientContract], contract);
  }
  return response;
}

const surfaces = ["", "bootstrap", "metric-groups", "facets", "interpretations", "lineage", "releases",
  "brand-monitoring", "mentions", "mentions/attributes", "monitoring/monthly-insights", "topics-narratives",
  "topics-narratives/insights", "topics-narratives/monitoring", "topics-narratives/page",
  topic, topic + "/inspection", topic + "/evidence", topic + "/lineage",
  "triggers-barriers", "triggers-barriers/series", finding, finding + "/evidence"];
// Independent of the production projector. Check actual JSON keys and aliases
// such as value, denominator, evidence_count and a ratio using the private base.
const forbidden = new Set([...Object.keys(internal).filter(key => key !== "sample_size"),
  "coded_mentions_total", "classified_sentiment", "unclassified_mentions", "classification_processed_roots",
  "assigned_unique", "source_coverage", "metric_denominator_count", "evidence_withheld_count"]);
function clean(body: unknown, path = "$") {
  if (typeof body === "number") {
    assert.ok(![71, 81, 67, 79, 11, 13, 23 / 71, 4 / 67].includes(body), path + " = " + body);
  } else if (typeof body === "string") {
    assert.doesNotMatch(body, /mentions_classified_by_|^(?:71|81|67|79|11|13)$/, path);
  } else if (body && typeof body === "object") {
    for (const [key, item] of Object.entries(body)) {
      if (item != null) assert.ok(!forbidden.has(key), path + "." + key);
      clean(item, path + "." + key);
    }
  }
}
for (const reader of readers) {
  for (const path of surfaces) {
    const variants = ["topics-narratives", topic, topic + "/evidence", "mentions"].includes(path) ? [query, native]
      : [/inspection$|\/monitoring$|\/page$/.test(path) ? native : path === "monitoring/monthly-insights" || path === "mentions/attributes" ? "" : query];
    for (const params of variants) test(reader + " GET /" + path + (params === native ? " native" : ""), async () => {
      const response = await get(path, reader, params);
      assert.equal(response.status, 200);
      const body = await response.json();
      clean(body);
      if (path === "") {
        assert.deepEqual(body.topics_narratives.topics.coverage, { included_mentions: 100 });
        assert.equal(body.topics_narratives.narratives.terms[0].mention_count, 23);
        assert.deepEqual(body.topics_narratives.topics.series, []);
      }
      if (path.endsWith("/evidence") && params === native) {
        assert.equal(body.items[0].mention_id, "example");
      } else if (path.endsWith("/evidence")) {
        assert.equal(body.records[0].mention_id, "example");
        if (path.startsWith("topics-narratives")) assert.equal(body.evidence_access.state, "available");
      }
      if (path === "brand-monitoring" || path === "monitoring/monthly-insights")
        assert.equal(body.monthly_insights.items[1].metric.current, 0.23);
    });
  }
  for (const [metric, dimension] of [["sentiment.share", "sentiment_polarity"], ["emotion.share", "emotion"], ["platform.share", "platform"]]) {
    test(reader + " breakdown " + metric, async () => {
      const params = query + "&metric_key=" + metric + "&dimension=" + dimension;
      const response = await get("breakdowns", reader, params);
      const body = await response.json();
      clean(body);
      assert.equal(body.buckets[0].denominator, 100);
      assert.equal(body.buckets[0].value, 0.23);
      assert.equal(body.buckets[0].sample_size, 23);
      for (const missing of [0, null]) {
        const empty = await (await get("breakdowns", reader, params, missing)).json();
        assert.equal(empty.buckets[0].value, null);
        assert.equal(empty.buckets[0].state, "not_available");
      }
    });
  }
  for (const metric of ["sentiment.share", "emotion.share", "topic.volume", "narrative.volume", "governed_entity.volume"]) {
    test(reader + " series and comparison " + metric, async () => {
      const params = query + "&metric_key=" + metric;
      const series = await (await get("series", reader, params)).json();
      clean(series);
      assert.deepEqual(series.points, []);
      const result = await (await get("comparison", reader, params + comparison)).json();
      clean(result);
      assert.equal(result.current.value, null);
      assert.equal(result.delta, null);
      assert.equal(result.delta_ratio, null);
    });
  }
}
test("team sees the original cut and its ETag cannot validate a client response", async () => {
  const home = await (await get("", "team")).json();
  assert.equal(home.topics_narratives.topics.coverage.classified_mentions, 71);
  const params = query + "&metric_key=sentiment.share&dimension=sentiment_polarity";
  const original = await get("breakdowns", "team", params);
  assert.deepEqual((await original.json()).buckets, buckets);
  const client = await get("breakdowns", "client_admin", params, 100, original.headers.get("etag")!);
  assert.equal(client.status, 200);
  assert.equal((await get("breakdowns", "client_admin", params, 200, client.headers.get("etag")!)).status, 200);
});

const id = "10000000-0000-4000-8000-000000000001";
const digest = "sha256:" + "a".repeat(64);
const key = "synthetic-intent";
const topicKey = "t" + "a".repeat(32);
const ticket = "a".repeat(48);
const receipt = { id, ...internal };
const importResult = { batch: receipt, replayed: false };
const result = async () => ({ status: "ready", items: [{ ...internal, classification_processed_roots: 81 }] });
const decision = { owner_id: id, status: "completed", expected_roots: 71, manifest_roots: 71, accepted_roots: 71,
  unsettled_calls: 0, unknown_batches: 0, classification_status: "running", classification_processed_roots: 11,
  classification_total_roots: 71, generation_status: "pending", future_private_measure: "internal-only" };
const facets = { counts: [{ status: "pending", count: 11 }], pending: 11, stale_count: 13,
  latest: { id, cap_micro_usd: 71, actual_micro_usd: 11 }, estimated_micro_usd: 81 };
const operations = {
  isSignalListeningEnabled: () => true, nativeTopicsQueryV1: () => ({}),
  getSignalListeningStateV1: async () => ({ ...internal, configuration: { questions: [] } }),
  readSignalListeningQuestionMetricsV1: async () => ({ question_key: "q", answered: 71,
    distribution: [{ option: "one", roots: 23, ...internal }], by_topic: [], trend: [] }),
  readTopicsDashboard: async () => ({ editable: false, map_status: "ready", groups: [{ key: topicKey,
    name: { es: "Uno", en: "One", ...internal }, current: { mentions: 23, ...internal }, topics: [], ...internal }], ...internal }), offerExport: async () => false,
  readSignalDisplayMapV1: async () => ({ workspace_id: workspaceId, themes: [], cycle_id: null, ...internal }),
  readSignalTopicDetailStatsV1: async () => ({ total: 23, daily: [], platforms: [], shareOfMap: 23/71 }),
  readSignalDisplayMentionsV1: async () => ({ mentions: evidence.records, total: 1 }),
  applySignalDisplayEditV1: async () => ({ updated: 1 }),
  loadMentionFacetsStatusForActorV1: async () => facets, loadMentionFacetsAvailabilityV1: async () => ({}),
  loadMentionFacetBrowserForActorV1: async () => ({ distributions: [{ dimension: "status", value: "pending", count: 11 }], items: [], next_cursor: null }), confirmMentionFacetsForActorV1: result,
  overrideMentionFacetsForActorV1: async () => ({ updated: 1 }),
  selectMembershipForActorV1: async () => ({ selected: true, selection_revision: 2, ...internal }),
  loadSignalWorkspaceCapabilitiesStoreV1: async () => ({ can_view: true, ...internal }),
  loadSignalTopicsManagementProductV1: async () => ({ topics: [{ label: "One", counts: { relevant: 71, doubt: 11, excluded: 13 } }], execution: { progress: 81 } }), createSignalTopicProductV1: result, updateSignalTopicProductV1: result,
  loadNativeTopicSelectionV1: result, selectNativeTopicSignalV1: result,
  definedInterestDecisionV2Enabled: () => true, loadDefinedInterestDecisionProductV2: async () => decision,
  startDefinedInterestDecisionSelfServiceV2: result, loadDefinedInterestSelectionProductV1: result,
  parseDefinedInterestSelectionCommandV1: () => ({}), mutateDefinedInterestSelectionProductV1: result,
  loadWorkspaceTopicConsolidationActivationV1: result, mutateWorkspaceTopicConsolidationActivationV1: result,
  editSignalTopicConsolidationConceptV1: result,
  mapEditorialSettingsV1: async () => ({ category: "example", lexicon_terms: [] }),
  readSignalStudiesV1: async () => ({ studies: [{ id, name: "Example", status: "completed", ...internal }] }),
  publishedStudyRows: async (_db: unknown, _args: unknown, rows: unknown) => rows,
  drill: async () => evidence.records, featureEnabled: async () => false,
  exportSpec: () => ({ source: "topics" }), enqueueExport: async () => ({ ticket, ...internal }),
  exportStatus: async () => ({ status: "queued" }),
  loadSignalAcquisitionPlanProductV1: async () => ({ slots: [] }),
  listWorkspaceDataSources: async () => [{ ...internal, createdAt: new Date(0), updatedAt: new Date(0) }],
  prepareWorkspaceManualImportInTransactionV1: async () => ({ sources: [] }),
  loadWorkspaceManualImportSetupProductV1: async () => ({ sources: [] }), validateWorkspaceManualImportSetupInputV1: () => ({}),
  resolveWorkspaceImportConnectorV1: async () => ({ id }), resolveWorkspaceConnectorByKeyV1: async () => ({ id }),
  parseWorkspaceImportHistoryPageV1: () => ({}), loadWorkspaceImportV1: async () => receipt,
  loadWorkspaceAcquisitionImportHistoryV1: async () => ({ imports: [receipt], summary: { totals: receipt, slots: [] } }),
  createWorkspaceImportUploadV1: async () => importResult, failWorkspaceImportUploadV1: async () => importResult,
  SIGNAL_SEMANTIC_CONTEXT_RECONCILIATION_REASONS: ["brand_updated"],
  brandContextPreparationIntentSchema: { safeParse: () => ({ success: true, data: { idempotency_key: key } }) },
  reconcileClientBrandContextForWorkspaceV1: async () => ({ accepted: true })
};

type Case = [string, string?, object?, number?];
const additional: Case[] = [
  ["GET acquisition-plan"], ["GET acquisition-plan/imports"], ["POST acquisition-plan/imports", "", {}, 202],
  ["GET acquisition-plan/imports/[importBatchId]"], ["POST acquisition-plan/imports/[importBatchId]", "", { action: "fail-upload" }],
  ["GET imports/setup"], ["POST imports/setup"], ["GET sources"],
  ["GET facets", "view=labeling", {}, 403], ["GET facets", "view=mentions", {}, 403],
  ["POST facets", "", { confirm_run_id: id, entity_context_digest: digest }],
  ["PATCH facets", "", { overrides: [{ root_id: id, dimension: "language", value: "en" }] }],
  ["GET labeling/settings"], ["PUT labeling/settings", "", { expected_revision: 0, category: "sample", lexicon_terms: [] }],
  ["GET listening", "view=estimate", {}, 403], ["GET listening"], ["GET listening/map"], ["GET listening/map", "dashboard=1"], ["GET listening/map", "detail=" + topicKey],
  ["GET listening/map/mentions", "topic=" + topicKey], ["GET listening/metrics", "question=sample"],
  ["POST listening/map/edits", "", { operation: "remove_label", root_id: "m" + "a".repeat(32), topic_key: topicKey }],
  ["PATCH memberships", "", { idempotency_key: key, selection: { concept_key: "example", selected: true, expected_selection_revision: 0 } }],
  ["GET conversation-exports", "ticket=" + ticket], ["POST conversation-exports", "", {}, 202],
  ["POST semantic-context/reconcile", "", { reason: "brand_updated" }],
  ["GET studies"], ["GET studies/[studyId]"], ["POST studies/[studyId]/drill", "", { token: "row." + "a".repeat(64) }],
  ["GET topics"], ["POST topics", "", { action: "create" }, 201], ["POST topics/[termKey]"],
  ["GET topics/[termKey]/commands"], ["POST topics/[termKey]/commands", "", { action: "select_signal", selected: true,
    expected_selection_revision: 0, expected_definition_revision: 1, expected_definition_digest: digest, generation_id: null, idempotency_key: key }],
  ["GET topics/[termKey]/decision"], ["POST topics/[termKey]/decision", "", { action: "classify_interest" }, 202],
  ["GET topics/[termKey]/defined-interest-selection"], ["POST topics/[termKey]/defined-interest-selection"],
  ["GET topics/analysis"], ["GET topics/consolidation/activation"], ["POST topics/consolidation/activation"],
  ["POST topics/consolidation/edition", "", { concept_key: "example", definition: "sample", expected_revision_digest: digest, expected_revision_id: id, label: "Example" }]
];
// Workspace access alone is insufficient on these actions. Check the denial in the handler.

for (const reader of readers) for (const [action, params = "", body, expected = 200] of additional) {
  test(reader + " " + action + " " + params, async () => {
    const [method, path] = action.split(" ");
    const response = await get(path!, reader, params, 100, "", method, body);
    const output = await response.json();
    const restricted = (reader !== "client_admin" && ["labeling/settings", "memberships"].includes(path!))
      || reader === "preview" && ["conversation-exports", "semantic-context/reconcile"].includes(path!);
    assert.equal(response.status, restricted ? 403 : expected, JSON.stringify(output));
    clean(output);
  });
}
for (const reader of readers) for (const action of denied) test("refuses " + reader + " " + action, async () => {
  const [method, path] = action.split(" ");
  const response = await get(path!, reader, "", 100, "", method);
  assert.equal(response.status, path?.endsWith("/evidence") ? 404 : 403);
  clean(await response.json());
});

test("every client-capable Signal method in the API tree has a response case", () => {
  const covered = new Set([...surfaces, "series", "comparison", "breakdowns"].map(path => "GET " + path)
    .concat(additional.map(([action]) => action), denied));
  const policies = new Map<string, string>();
  for (const [policy, routes] of Object.entries(apiGuardPolicies)) for (const route of routes) policies.set(route, policy);
  const found = new Set<string>();
  for (const file of readdirSync(root, { recursive: true, encoding: "utf8" }).filter(name => name.endsWith("/route.ts") || name === "route.ts")) {
    const path = file.replace(/\/?route\.ts$/, "");
    for (const method of Object.keys(require(join(root, file))).filter(name => /^[A-Z]+$/.test(name))) {
      const action = method + " data-os/signal" + (path ? "/" + path : "");
      const policy = policies.get(action);
      if (policy === "team" || policy === "manager") continue;
      assert.equal(policy, "scoped", action);
      assert.ok(path === "[workspaceId]" || path.startsWith("[workspaceId]/"), action);
      found.add(method + " " + path.replace(/^\[workspaceId\]\/?/, ""));
    }
  }
  assert.deepEqual(found, covered);
});

test("public series keep collected totals and omit the number of measured mentions", async () => {
  function points(metric_key: string, point: object) {
    const request = new Request("https://studio.invalid/series");
    return serving.signalJsonResponse(request, { metric_key, points: [point] }, { contract: "GET series" }).json();
  }
  const volume = await points("conversation.volume", { value: 100, sample_size: 100, denominator: null });
  assert.equal(volume.points[0].value, 100);
  assert.equal(volume.points[0].sample_size, 100);
  const measured = await points("engagement.average_per_mention", { value: 1.5, denominator: 71, sample_size: 71 });
  clean(measured);
  assert.equal(measured.points[0].value, 1.5);
  assert.equal(measured.points[0].denominator, null);
});
test("a 202 response never bypasses the projection", async () => {
  const response = serving.signalMaterializationResultResponse(new Request("https://studio.invalid/series"),
    { status: "pending", payload: { state: "pending", nested: [internal] } });
  assert.equal(response.status, 202);
  clean(await response.json());
});

for (const reader of readers) {
  for (const view of ["labeling", "mentions", "future", "mentions&view=labeling"]) {
    test(reader + " cannot inspect operational facets " + view, async () => {
      const response = await get("facets", reader, "view=" + view);
      assert.ok([400, 403, 422].includes(response.status));
    });
  }
  test(reader + " sees decision phase without operational counters", async () => {
    const response = await get("topics/[termKey]/decision", reader, "");
    assert.deepEqual(await response.json(), { owner_id: id, status: "completed", phase: "materializing" });
  });
  test(reader + " gets editable topics without operational counts", async () => {
    const body = await (await get("topics", reader, "")).json();
    assert.deepEqual(body.topics, [{ label: "One" }]);
    assert.ok(!body.execution);
    assert.deepEqual(await (await get("topics/analysis", reader, "")).json(), { can_view: true, can_execute: false });
  });
}
test("published overview keeps collected volume and drops unknown fields at every level", {
  skip: process.env.NOISIA_NATIONAL_IMPORT_TEST_APPROVED !== "true"
}, async () => {
  const url = new URL(testUrl!);
  assert.ok(["localhost", "127.0.0.1"].includes(url.hostname) && url.pathname.startsWith("/noisia_national_import_test_"));
  const pg = await import("pg");
  const db = new pg.default.Client({ connectionString: url.href });
  await db.connect();
  try {
    const { rows: [data] } = await db.query(`SELECT true AS ok, 81 AS future_private_measure,
      jsonb_build_object('total_mentions',100,'future_private_measure',81) AS corpus,
      jsonb_build_object('coded_mentions_total',71,'future_private_measure',81) AS metrics`);
    for (const reader of readers) {
      const body = await (await get("signal/[outputId]/overview", reader, "", 100, "", "GET", data)).json();
      assert.equal(body.corpus.total_mentions, 100);
      clean(body);
    }
    const team = await (await get("signal/[outputId]/overview", "team", "", 100, "", "GET", data)).json();
    assert.equal(team.metrics.coded_mentions_total, 71);
  } finally { await db.end(); }
});

const otherRoutes = [
  "GET auth/me", "GET corpora/[id]/engine-analysis/selected", "GET data-os/pulse/[outputId]/corpus",
  "GET data-os/pulse/[outputId]/metrics", "GET data-os/pulse/[outputId]/live", "GET pulse/[outputId]/corpus",
  "GET signal-v2/[outputId]/monthly-insights", "GET signal/[outputId]/composer", "GET signal/[outputId]/history",
  "GET signal/[outputId]/corpus", "GET signal/[outputId]/overview", "POST signal/[outputId]/chat"
];
test("all other scoped Studio endpoints have an audience test", () => {
  assert.deepEqual(new Set(apiGuardPolicies.scoped.filter(item => !item.includes(" data-os/signal/"))), new Set(otherRoutes));
});
for (const reader of readers) {
  for (const action of otherRoutes) test(reader + " " + action, async () => {
    const [method, path] = action.split(" ");
    const response = await get(path!, reader, "", 100, "", method, {
      question: "Example", corpus: { total_mentions: 100 }, metrics: { coded_mentions_total: 71 }, ...internal
    });
    const payload = await response.json();
    assert.equal(response.status, path!.startsWith("corpora/") ? 403 : 200, JSON.stringify(payload));
    clean(payload);
    if (path!.endsWith("/corpus") && !path!.startsWith("data-os")) assert.equal(payload.rows[0].text, "Synthetic");
    if (path!.endsWith("/overview")) assert.equal(payload.corpus.total_mentions, 100);
  });
  test(reader + " rejects unregistered and duplicate views across Studio", async () => {
    for (const action of apiGuardPolicies.scoped) {
      const [method, route] = action.split(" ");
      const path = route!.replace(/^data-os\/signal\/\[workspaceId\]\/?/, "");
      for (const view of ["view=future_operation", "view=all_conversations&view=future_operation"]) {
        const response = await get(path, reader, view, 100, "", method);
        assert.ok([400, 403, 404, 422].includes(response.status), action + " " + response.status);
      }
    }
  });
}

// Independent walk of the serialized response. A route that bypasses the
// boundary must fail even when its new property has a perfectly ordinary name.
function assertPublished(value: unknown, shape: ReaderShape, path: string) {
  if (value == null) return;
  if (shape === leaf) {
    assert.notEqual(typeof value, "object", path);
  } else if (shape.kind === "list") {
    assert.ok(Array.isArray(value), path);
    value.forEach(item => assertPublished(item, shape.item, path + "[]"));
  } else {
    assert.ok(typeof value === "object" && !Array.isArray(value), path);
    for (const [key, item] of Object.entries(value)) {
      const field = shape.properties.get(key);
      assert.ok(field, path + "." + key);
      assertPublished(item, field, path + "." + key);
    }
  }
}

test("every level of every contract strips future keys, including objects placed in scalar slots", () => {
  const unknown = "field_" + crypto.randomUUID();
  function sample(shape: ReaderShape, inject: boolean): unknown {
    if (shape === leaf) return "value";
    if (shape.kind === "list") return [sample(shape.item, inject)];
    return Object.fromEntries([...Array.from(shape.properties, ([key, child]) => [key, sample(child, inject)]),
      ...(inject ? [[unknown, { count: 7 }]] : [])]);
  }
  for (const [name, shape] of Object.entries(clientContracts)) {
    const clean = sample(shape, false);
    const dirty = sample(shape, true);
    assert.throws(() => assertPublished(dirty, shape, name), new RegExp(unknown));
    assert.deepEqual(pickReaderFields(shape, dirty), clean, name);
  }
  assert.equal(pickReaderFields(leaf, { nested: true }), undefined);
  assert.equal(pickReaderFields(leaf, [{ nested: true }]), undefined);
});

test("a new governed view needs an explicit review of its audience cases", () => {
  assert.deepEqual(SIGNAL_CLIENT_GOVERNED_VIEW_KEYS, ["brand", "competition", "category", "all-governed"]);
  const nativePaths = ["mentions", "mentions/attributes", "listening/metrics", "topics-narratives",
    "topics-narratives/page", "topics-narratives/monitoring", topic, topic + "/inspection", topic + "/evidence"];
  assert.deepEqual(readerViews, { facets: ["mentions", "labeling"], listening: ["estimate"],
    ...Object.fromEntries(nativePaths.map(path => [path, ["all_conversations"]])) });
  for (const action of apiGuardPolicies.scoped) {
    const [method, route] = action.split(" ");
    if (method !== "GET") continue;
    const source = readFileSync(join(root, "../..", route!, "route.ts"), "utf8");
    const path = route!.replace(/^data-os\/signal\/\[workspaceId\]\//, "");
    if (Object.hasOwn(readerViews, path)) assert.ok(source.includes('validReaderView(request, "' + path + '")'), path);
    else assert.doesNotMatch(source, /\.get(?:All)?\(["']view["']\)/, path);
  }
});
for (const reader of readers) test(reader + " retains the four governed views after authorization", async () => {
  for (const view of SIGNAL_CLIENT_GOVERNED_VIEW_KEYS) {
    for (const path of ["", "brand-monitoring", "facets", "topics-narratives", "mentions"]) {
      const response = await get(path, reader, query + "&view=" + view);
      assert.equal(response.status, 200, path + " " + view);
      clean(await response.json());
    }
  }
  assert.equal((await get("facets", reader, "view=brand&view=category")).status, 400);
});
test("the team keeps operational facet status without monetary fields", async () => {
  const body = await (await get("facets", "team", "view=labeling")).json();
  assert.deepEqual(body.counts, facets.counts);
  assert.equal(body.pending, 11);
  assert.equal(body.stale_count, 13);
  assert.doesNotMatch(JSON.stringify(body), /usd/i);
});

test("a backend error does not publish an open details object", async () => {
  const error = new SignalBackendContractError("invalid_filter", "Invalid filter", {
    field: "view", reason: "duplicate_view", ...internal, nested: [internal]
  });
  const response = serving.signalBackendErrorResponse(error);
  assert.equal(response.status, 400);
  assert.deepEqual((await response.json()).details, { field: "view", reason: "duplicate_view" });
});

for (const reader of readers) {
  test(reader + " can read visible T&B codings without the analysis or any private keys", async () => {
    for (const params of [query, native]) {
      const body = await (await get("mentions", reader, params)).json();
      assert.deepEqual(body.records[0].tb_classification, { codings: [visibleCoding] });
    }
  });
  test(reader + " sees pending topics on imports without a map", async () => {
    const body = await (await get("mentions", reader, native)).json();
    assert.equal(body.native.classification_state, "pending");
  });
  test(reader + " reads the visible Pulse summary and typed dashboard references", async () => {
    const body = await (await get("data-os/pulse/[outputId]/live", reader, "")).json();
    assert.deepEqual(body.source_health, health);
    assert.deepEqual(body.dashboard_data_refs, [{ ref_key: "public-summary", visibility: { internal: false } }]);
  });
}

test("the manager routes use the same public preparation as reconcile", () => {
  const raw = { preparation: { state: "ready", semantic_run_id: id, prototype_run_id: id, operation_id: id,
    active_elements: 71, exceptions: 11 }, advancement: [{ operation_id: id, state: "ready" }], error_code: null };
  const safe = clientFields("POST semantic-context/reconcile", raw);
  assert.doesNotMatch(JSON.stringify(safe), /run_id|operation_id|active_elements|exceptions/);
  for (const key of apiGuardPolicies.manager) {
    assert.ok(Object.hasOwn(clientContracts, key), key);
    if (!key.includes("competitors") && !key.includes("knowledge") && !["PATCH brands/[id]", "POST brands"].includes(key)) continue;
    if (key.startsWith("GET ")) continue;
    const output = clientFields(key as ClientContract, { data: { ...internal }, brand_context_preparation: raw }) as Record<string,unknown>;
    assert.deepEqual(output.brand_context_preparation, safe, key);
    clean(output);
  }
});

test("omitted field diagnostics identify the route and field, never the value", t => {
  const log = t.mock.method(console, "warn", () => {});
  const env = process.env;
  const original = env.NODE_ENV;
  try {
    for (const mode of ["test", "development", "production"]) {
      Object.assign(env, { NODE_ENV: mode });
      log.mock.resetCalls();
      clientFields("GET mentions", { records: [{ future_field: "do-not-log", author: { unexpected: "do-not-log" } }] });
      const messages = log.mock.calls.flatMap(call => call.arguments).join(" ");
      if (mode === "production") assert.equal(messages, "");
      else {
        assert.match(messages, /GET mentions.*records.*future_field/);
        assert.match(messages, /records.*author/);
      }
      assert.doesNotMatch(messages, /do-not-log/);
    }
  } finally {
    if (original === undefined) Reflect.deleteProperty(env, "NODE_ENV");
    else Object.assign(env, { NODE_ENV: original });
  }
});

test("competitor mutations serialize the public preparation for the admin and preview only", async () => {
  const code = readFileSync(join(root, "../../brands/[id]/competitors/route.ts"), "utf8");
  const preparation = { preparation: { state: "ready", operation_id: id, prototype_run_id: id, active_elements: 71 },
    advancement: [{ state: "done", semantic_run_id: id }], error_code: null };
  for (const reader of ["client_admin", "preview", "team"]) {
    const admin = reader === "client_admin";
    const bindings = {
      ...await import("./client-reader"), ...await import("../validation/brand"),
      getAuthenticatedAppUser: async () => ({ appUser: { id, primaryRole: admin ? reader : "analyst",
        userType: admin ? "client" : "noisia_internal" } }),
      canCreateBrandOrTheme: () => !admin, clientBrandCreationDecisionV1: () => ({ allowed: admin }),
      loadClientBrandContextAccessV1: async () => true, getBrandDetailForUser: async () => ({ id }),
      createOrReactivateSignalCompetitorsV1: async () => ({ created_count: 1, ...internal }),
      retireSignalCompetitorsV1: async () => ({ retired_count: 1, ...internal }),
      refreshAutomaticBrandContextKnowledgeV1: async () => {},
      reconcileAndEnsureBrandContextAfterCommittedMutationV1: async () => preparation
    };
    const api: Record<string, (request: Request, context: unknown) => Promise<Response>> = {};
    new Function("require", "exports", ts.transpileModule(code, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
    }).outputText)(() => bindings, api);
    for (const method of ["POST", "DELETE"]) {
      const response = await api[method]!(new Request("https://studio.invalid", { method,
        headers: { "Idempotency-Key": "competitor-test", cookie: reader === "preview" ? "noisia-listening-preview-test=1" : "" },
        body: JSON.stringify({ competitors: ["Synthetic"] }) }), { params: Promise.resolve({ id }) });
      const body = await response.json();
      assert.deepEqual(body.brand_context_preparation, reader === "team" ? preparation :
        { preparation: { state: "ready" }, advancement: [{ state: "done" }], error_code: null });
      if (reader !== "team") assert.deepEqual(body.data, method === "POST" ? { created_count: 1 } : { retired_count: 1 });
    }
  }
});
