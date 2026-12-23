import * as store from "@noisia/db/studio-corpus-serving";
import type {
  DataOsListOptions,
  DataOsTagFilters,
  DataOsReviewQueueFilters,
  DataOsTagReviewAction,
  DataOsTagReviewInput,
  DataOsAssertionReviewAction,
  DataOsAssertionReviewInput,
  DataOsMetricFilters,
  DataOsLineageFilters,
  DataOsCorpusFilters
} from "@noisia/db/studio-corpus-serving";
export type {
  DataOsListOptions,
  DataOsTagFilters,
  DataOsReviewQueueFilters,
  DataOsTagReviewAction,
  DataOsTagReviewInput,
  DataOsAssertionReviewAction,
  DataOsAssertionReviewInput,
  DataOsMetricFilters,
  DataOsLineageFilters,
  DataOsCorpusFilters
};
import { pool } from "@/lib/db";
import type { SignalPulseResolvedVisibility } from "@/lib/signal-pulse/runtime-contracts";

type JsonRecord = Record<string, unknown>;

export type DataOsEnv = Record<string, string | undefined>;

export type PulseLiveVisibilityOptions = {
  visibility?: SignalPulseResolvedVisibility;
};

export function isDataOsServingEnabled(env: DataOsEnv = process.env) {
  return env.NOISIA_DATA_OS_ENABLED === "true" && env.NOISIA_DATA_OS_SERVING_ENABLED === "true";
}

export function isSignalPulseLiveApiEnabled(env: DataOsEnv = process.env) {
  return env.NOISIA_SIGNAL_PULSE_LIVE_API_ENABLED === "true";
}

export function isSignalWorkspaceApiEnabled(env: DataOsEnv = process.env) {
  return isDataOsServingEnabled(env) && env.NOISIA_SIGNAL_WORKSPACE_API_ENABLED === "true";
}

export function isSignalAdHocMaterializationEnabled(env: DataOsEnv = process.env) {
  return isSignalWorkspaceApiEnabled(env) && env.NOISIA_SIGNAL_AD_HOC_MATERIALIZATION_ENABLED === "true";
}

export function isSignalPulseLiveRenderEnabled(env: DataOsEnv = process.env) {
  return isDataOsServingEnabled(env) && isSignalPulseLiveApiEnabled(env) && env.NOISIA_SIGNAL_PULSE_LIVE_RENDER_ENABLED === "true";
}

export function parsePagination(searchParams: URLSearchParams): Required<DataOsListOptions> {
  const limit = Number(searchParams.get("limit") ?? "100");
  const offset = Number(searchParams.get("offset") ?? "0");
  return {
    limit: Number.isFinite(limit) ? Math.min(Math.max(Math.trunc(limit), 1), 500) : 100,
    offset: Number.isFinite(offset) ? Math.max(Math.trunc(offset), 0) : 0
  };
}

export function optionalSearchParam(searchParams: URLSearchParams, key: string) {
  const value = searchParams.get(key)?.trim();
  return value ? value : null;
}

export function parseDataOsTagFilters(searchParams: URLSearchParams): DataOsTagFilters {
  return {
    ...parsePagination(searchParams),
    subjectType: optionalSearchParam(searchParams, "subject_type"),
    taxonomy: optionalSearchParam(searchParams, "taxonomy"),
    reviewStatus: optionalSearchParam(searchParams, "review_status")
  };
}

export function parseDataOsReviewQueueFilters(searchParams: URLSearchParams): DataOsReviewQueueFilters {
  return {
    ...parsePagination(searchParams),
    assertionStatus: optionalSearchParam(searchParams, "assertion_status"),
    confidence: optionalSearchParam(searchParams, "confidence"),
    reviewStatus: optionalSearchParam(searchParams, "review_status"),
    taxonomy: optionalSearchParam(searchParams, "taxonomy")
  };
}

export function parsePulseLiveMetricFilters(searchParams: URLSearchParams): DataOsMetricFilters {
  return {
    ...parsePagination(searchParams),
    period: optionalSearchParam(searchParams, "period"),
    signalId: optionalSearchParam(searchParams, "signal_id")
  };
}

export function parseDataOsLineageFilters(searchParams: URLSearchParams): DataOsLineageFilters {
  return {
    ...parsePagination(searchParams),
    sourceType: optionalSearchParam(searchParams, "source_type"),
    targetType: optionalSearchParam(searchParams, "target_type"),
    relationType: optionalSearchParam(searchParams, "relation_type")
  };
}

export function parsePulseLiveCorpusFilters(searchParams: URLSearchParams): DataOsCorpusFilters {
  return {
    ...parsePagination(searchParams),
    period: optionalSearchParam(searchParams, "period"),
    platform: optionalSearchParam(searchParams, "platform"),
    sourceType: optionalSearchParam(searchParams, "source_type"),
    inclusionStatus: optionalSearchParam(searchParams, "inclusion_status"),
    taxonomy: optionalSearchParam(searchParams, "taxonomy"),
    term: optionalSearchParam(searchParams, "term"),
    lifecycle: optionalSearchParam(searchParams, "lifecycle"),
    audience: optionalSearchParam(searchParams, "audience"),
    demographic: optionalSearchParam(searchParams, "demographic"),
    journeyStage: optionalSearchParam(searchParams, "journey_stage"),
    signalId: optionalSearchParam(searchParams, "signal_id"),
    query: optionalSearchParam(searchParams, "q")
  };
}

export function disabledDataOsResponse() {
  return Response.json(
    {
      error: "data_os_disabled",
      message: "Noisia Data OS serving APIs are disabled. Enable NOISIA_DATA_OS_ENABLED and NOISIA_DATA_OS_SERVING_ENABLED.",
      fallback: "published_outputs.payload",
      required_flags: ["NOISIA_DATA_OS_ENABLED", "NOISIA_DATA_OS_SERVING_ENABLED"]
    },
    { status: 503 }
  );
}

export function disabledSignalPulseLiveResponse() {
  return Response.json(
    {
      error: "signal_pulse_live_api_disabled",
      message: "Signal Pulse live Data OS APIs are disabled. Enable NOISIA_SIGNAL_PULSE_LIVE_API_ENABLED.",
      fallback: "published_outputs.payload",
      required_flags: ["NOISIA_SIGNAL_PULSE_LIVE_API_ENABLED"]
    },
    { status: 503 }
  );
}

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hiddenLiveSection(section: string) {
  return {
    status: "hidden",
    section,
    reason: "visibility_config",
    fallback: "published_outputs.payload"
  };
}

function isClientVisibleDashboardRef(ref: unknown) {
  if (!isRecord(ref)) return false;
  const visibility = isRecord(ref.visibility) ? ref.visibility : {};
  return visibility.internal !== true;
}

export function applyPulseLiveVisibility<T extends { dashboard_data_refs?: unknown; source_health?: unknown }>(
  data: T,
  visibility: SignalPulseResolvedVisibility
) {
  const canSeeSourceHealth = visibility.showSources || visibility.showQuality;
  return {
    ...data,
    dashboard_data_refs: visibility.showRawMetadata
      ? data.dashboard_data_refs
      : Array.isArray(data.dashboard_data_refs)
        ? data.dashboard_data_refs.filter(isClientVisibleDashboardRef)
        : [],
    source_health: canSeeSourceHealth ? data.source_health : hiddenLiveSection("source_health"),
    visibility: {
      paid_organic: visibility.showPaidOrganic,
      competitive: visibility.showCompetitive,
      evidence: visibility.showEvidence,
      corpus: visibility.showCorpus,
      sources: visibility.showSources,
      quality: visibility.showQuality,
      raw_metadata: visibility.showRawMetadata
    }
  };
}

export function listDataOsSources(corpusId: string) {
  return store.listDataOsSources(pool, corpusId);
}

export function getDataOsSourceHealth(corpusId: string) {
  return store.getDataOsSourceHealth(pool, corpusId);
}

export function getDataOsCatalog(corpusId: string) {
  return store.getDataOsCatalog(pool, corpusId);
}

export function listDataOsLineage(corpusId: string, filters: DataOsLineageFilters = {}) {
  return store.listDataOsLineage(pool, corpusId, filters);
}

export function listDataOsTaxonomies(corpusId: string) {
  return store.listDataOsTaxonomies(pool, corpusId);
}

export function listDataOsTags(corpusId: string, filters: DataOsTagFilters = {}) {
  return store.listDataOsTags(pool, corpusId, filters);
}

export function getDataOsReviewQueue(corpusId: string, filters: DataOsReviewQueueFilters = {}) {
  return store.getDataOsReviewQueue(pool, corpusId, filters);
}

export function reviewDataOsTag(corpusId: string, input: DataOsTagReviewInput) {
  return store.reviewDataOsTag(pool, corpusId, input);
}

export function reviewDataOsAssertion(corpusId: string, input: DataOsAssertionReviewInput) {
  return store.reviewDataOsAssertion(pool, corpusId, input);
}

export function getDataOsBrandOs(corpusId: string) {
  return store.getDataOsBrandOs(pool, corpusId);
}

export function getDataOsKnowledge(corpusId: string, options: DataOsListOptions = {}) {
  return store.getDataOsKnowledge(pool, corpusId, options);
}

export function listPulseLiveCorpus(corpusId: string, filters: DataOsCorpusFilters = {}) {
  return store.listPulseLiveCorpus(pool, corpusId, filters);
}

export async function getPulseLiveData(outputId: string, corpusId: string, options: PulseLiveVisibilityOptions = {}) {
  const live = await store.getPulseLiveData(pool, outputId, corpusId);
  return options.visibility ? applyPulseLiveVisibility(live, options.visibility) : live;
}

export function listPulseLiveMetrics(corpusId: string, filters: DataOsMetricFilters = {}) {
  return store.listPulseLiveMetrics(pool, corpusId, filters);
}
