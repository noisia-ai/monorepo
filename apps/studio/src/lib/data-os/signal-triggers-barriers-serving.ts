import { readPublishedCut, readCurrentRelease, readStrategicFinding, readStrategicEvidence, readFindingMetrics, readCodedMentionCount, type PeriodFindingMetric, type CutRow } from "@noisia/db/studio-strategic-reports";
import {
  SIGNAL_BACKEND_CONTRACT_VERSION,
  SignalBackendContractError,
  type SignalComparisonV1,
  type SignalFilterV1
} from "@noisia/query-engine";

import { pool } from "@/lib/db";
import type { ResolvedSignalWorkspace } from "@/lib/data-os/signal-workspace";
import { hasSignalWorkspaceReportIdentityV1 } from "@/lib/data-os/signal-strategic-releases";
import {
  assessSignalServingReadiness,
  getSignalServingReadiness
} from "@/lib/data-os/signal-serving";
import {
  loadPublishedSignalOverview,
  mapPublishedSignalActions,
  type PublishedSignalOverview
} from "@/lib/data-os/published-signal-overview";
import type { PublicActionCard, PublicTbFinding } from "@/lib/signal/contracts";
import { SIGNAL_SERVING_CONTRACT_VERSION } from "@/lib/signal/semantics";

export const SIGNAL_TRIGGERS_BARRIERS_CONTRACT_VERSION = "signal-triggers-barriers-v2" as const;

type CutSource = "workspace_release" | "published_output";

export type SignalTriggersBarriersCutV2 = {
  source: CutSource;
  source_id: string;
  output_id: string | null;
  analysis_id: string;
  snapshot_id: string;
  study_corpus_id: string;
  title: string;
  period_start: string;
  period_end: string;
  corpus_revision: number;
  published_at: string | null;
};

export type SignalTriggersBarriersEvidenceRecordV2 = {
  mention_id: string;
  text: string;
  title: string | null;
  platform: string;
  content_type: string | null;
  occurred_at: string;
  source_url: string | null;
  is_protagonist: boolean;
};

export type SignalTriggersBarriersEvidencePageV2 = {
  contract_version: typeof SIGNAL_TRIGGERS_BARRIERS_CONTRACT_VERSION;
  finding_id: string;
  evidence_authority: {
    state: "available" | "withheld";
    required_usage_purposes: readonly ["client-mention-list", "client-text-or-excerpt"];
    withheld_count: number;
  };
  records: SignalTriggersBarriersEvidenceRecordV2[];
  page: {
    limit: number;
    total_count: number;
    next_cursor: string | null;
  };
};

export type SignalTriggersBarriersFindingDetailV2 = {
  contract_version: typeof SIGNAL_TRIGGERS_BARRIERS_CONTRACT_VERSION;
  finding_id: string;
  finding_name: string;
  polarity: PublicTbFinding["polarity"];
  layer: PublicTbFinding["layer"];
  mobility: PublicTbFinding["mobility"];
  confidence: PublicTbFinding["confidence"];
  frequency_mentions: number;
  intensity_score: number | null;
  predictive_capacity: number | null;
  composite_score: number;
  evidence_count: number;
  platforms: string[];
  public_quote: string | null;
  actions: PublicActionCard[];
  reading: {
    title: string;
    description: string;
    mobility_reason: string | null;
    channel_insight: string | null;
    format_insight: string | null;
    period_insight: string | null;
    competitor_insight: string | null;
    limitation: string | null;
  };
};

export type SignalTriggersBarriersOverviewV2 = {
  contract_version: typeof SIGNAL_TRIGGERS_BARRIERS_CONTRACT_VERSION;
  workspace_id: string;
  study: {
    id: string;
    title: string;
  };
  cut: Omit<SignalTriggersBarriersCutV2, "source" | "source_id" | "study_corpus_id">;
  coverage: {
    date_from: string;
    date_through: string;
  };
  filter: SignalFilterV1;
  comparison: SignalComparisonV1;
  corpus: PublishedSignalOverview["corpus"];
  metrics?: PublishedSignalOverview["metrics"];
  findings: Array<Omit<PublicTbFinding, "share_of_findings_pct"> & { share_of_findings_pct?: number }>;
  finding_time_series: PublishedSignalOverview["finding_time_series"];
  initial_finding: SignalTriggersBarriersFindingDetailV2 | null;
  initial_evidence: SignalTriggersBarriersEvidencePageV2 | null;
};

export type SignalTriggersBarriersSeriesV2 = {
  contract_version: typeof SIGNAL_TRIGGERS_BARRIERS_CONTRACT_VERSION;
  finding_id: string | null;
  records: PublishedSignalOverview["finding_time_series"];
};

export async function resolveSignalTriggersBarriersCutV2(args: {
  workspace: ResolvedSignalWorkspace;
  reportKey?: string;
  studyCorpusId?: string;
}): Promise<SignalTriggersBarriersCutV2 | null> {
  const reportKey = args.reportKey ?? "triggers-barriers";
  if (args.studyCorpusId) {
    const membership = args.workspace.corpora.find((corpus) => (
      corpus.id === args.studyCorpusId
      && corpus.methodologySlug === "triggers-barriers"
    ));
    if (!membership) return null;
  }

  const hasReportIdentity = await hasSignalWorkspaceReportIdentityV1();
  const release = await readCurrentRelease(pool, args.workspace.id, hasReportIdentity, reportKey);
  if (release.rows[0]) return normalizeCut(release.rows[0]);

  if (!args.studyCorpusId) return null;

  const published = await readPublishedCut(pool, args.workspace.id, args.studyCorpusId, SIGNAL_SERVING_CONTRACT_VERSION);
  return published.rows[0] ? normalizeCut(published.rows[0]) : null;
}

export async function loadSignalTriggersBarriersOverviewV2(args: {
  workspace: ResolvedSignalWorkspace;
  studyCorpusId?: string;
  dateFrom?: string | null;
  dateTo?: string | null;
  preferredFindingId?: string | null;
}): Promise<SignalTriggersBarriersOverviewV2 | null> {
  const cut = await loadSignalTriggersBarriersCutV2(args);
  if (!cut) return null;
  const period = resolveSignalTriggersBarriersPeriodV2(cut, args.dateFrom, args.dateTo);

  const [overview, periodMetrics, codedMentions] = await Promise.all([
    loadPublishedSignalOverview({
      analysisId: cut.analysis_id,
      snapshotId: cut.snapshot_id,
      corpusId: cut.study_corpus_id,
      dateFrom: period.start,
      dateTo: period.end,
      outputId: cut.output_id ?? undefined,
      requireGovernedRef: cut.source === "published_output"
    }),
    loadPeriodFindingMetrics(cut, period),
    loadPeriodCodedMentionCount(cut, period)
  ]);
  const findings = applyPeriodFindingMetrics(overview.findings, periodMetrics);
  const activeFindings = findings.filter((finding) => finding.frequency_mentions > 0);
  const preferredFinding = activeFindings.find(
    (finding) => finding.finding_id === args.preferredFindingId
  );
  const initialFinding = preferredFinding ?? [...activeFindings].sort(compareFindings)[0] ?? null;
  const [initialDetail, initialEvidence] = initialFinding
    ? await Promise.all([
        loadSignalTriggersBarriersFindingV2({
          cut,
          findingId: initialFinding.finding_id,
          dateFrom: period.start,
          dateTo: period.end
        }),
        loadSignalTriggersBarriersEvidenceV2({
          cut,
          findingId: initialFinding.finding_id,
          dateFrom: period.start,
          dateTo: period.end,
          limit: 5
        })
      ])
    : [null, null];
  const study = args.studyCorpusId
    ? args.workspace.corpora.find((corpus) => corpus.id === args.studyCorpusId)
    : null;
  const periodMetricsSummary = {
    ...overview.metrics,
    findings_total: activeFindings.length,
    triggers_total: activeFindings.filter((finding) => finding.polarity === "trigger").length,
    barriers_total: activeFindings.filter((finding) => finding.polarity === "barrier").length,
    movable_total: activeFindings.filter((finding) => finding.mobility === "movible_por_marca").length,
    citations_total: activeFindings.reduce(
      (total, finding) => total + finding.evidence_count,
      0
    ),
    coded_mentions_total: codedMentions
  };

  return {
    contract_version: SIGNAL_TRIGGERS_BARRIERS_CONTRACT_VERSION,
    workspace_id: args.workspace.id,
    study: {
      id: "triggers-barriers",
      title: study?.name?.trim() || cut.title || "Triggers & Barriers"
    },
    cut: {
      output_id: cut.output_id,
      analysis_id: cut.analysis_id,
      snapshot_id: cut.snapshot_id,
      title: cut.title,
      period_start: cut.period_start,
      period_end: cut.period_end,
      corpus_revision: cut.corpus_revision,
      published_at: cut.published_at
    },
    coverage: {
      date_from: cut.period_start,
      date_through: cut.period_end
    },
    filter: {
      contract_version: SIGNAL_BACKEND_CONTRACT_VERSION,
      date_range: period,
      timezone: args.workspace.timezone,
      granularity: preferredGranularity(period.start, period.end),
      dimensions: {}
    },
    comparison: { mode: "none", date_range: null },
    corpus: overview.corpus,
    metrics: periodMetricsSummary,
    findings,
    finding_time_series: overview.finding_time_series,
    initial_finding: initialDetail,
    initial_evidence: initialEvidence
  };
}

export async function loadSignalTriggersBarriersCutV2(args: {
  workspace: ResolvedSignalWorkspace;
  studyCorpusId?: string;
}) {
  const cut = await resolveSignalTriggersBarriersCutV2(args);
  if (!cut) return null;
  await assertCutReady(cut);
  return cut;
}

export async function loadSignalTriggersBarriersSeriesV2(args: {
  cut: SignalTriggersBarriersCutV2;
  findingId?: string | null;
  dateFrom?: string | null;
  dateTo?: string | null;
}): Promise<SignalTriggersBarriersSeriesV2> {
  const period = resolveSignalTriggersBarriersPeriodV2(args.cut, args.dateFrom, args.dateTo);
  const overview = await loadPublishedSignalOverview({
    analysisId: args.cut.analysis_id,
    snapshotId: args.cut.snapshot_id,
    corpusId: args.cut.study_corpus_id,
    dateFrom: period.start,
    dateTo: period.end,
    outputId: args.cut.output_id ?? undefined,
    requireGovernedRef: args.cut.source === "published_output"
  });
  return {
    contract_version: SIGNAL_TRIGGERS_BARRIERS_CONTRACT_VERSION,
    finding_id: args.findingId ?? null,
    records: args.findingId
      ? overview.finding_time_series.filter((record) => record.finding_id === args.findingId)
      : overview.finding_time_series
  };
}

export async function loadSignalTriggersBarriersFindingV2(args: {
  cut: SignalTriggersBarriersCutV2;
  findingId: string;
  dateFrom?: string | null;
  dateTo?: string | null;
}): Promise<SignalTriggersBarriersFindingDetailV2 | null> {
  const period = resolveSignalTriggersBarriersPeriodV2(args.cut, args.dateFrom, args.dateTo);
  const [result, actionsResult] = await readStrategicFinding(pool, args, period);
  const row = result.rows[0];
  if (!row) return null;
  const content = recordValue(row.reading_content);
  return {
    contract_version: SIGNAL_TRIGGERS_BARRIERS_CONTRACT_VERSION,
    finding_id: row.finding_id,
    finding_name: row.finding_name,
    polarity: normalizePolarity(row.polarity),
    layer: normalizeLayer(row.layer),
    mobility: normalizeMobility(row.mobility),
    confidence: normalizeConfidence(row.confidence),
    frequency_mentions: numeric(row.frequency_mentions),
    intensity_score: nullableNumeric(row.intensity_score),
    predictive_capacity: nullableNumeric(row.predictive_capacity),
    composite_score: numeric(row.composite_score),
    evidence_count: numeric(row.evidence_count),
    platforms: [...row.platforms].sort((left, right) => left.localeCompare(right)),
    public_quote: row.public_quote,
    actions: mapPublishedSignalActions(actionsResult.rows),
    reading: {
      title: row.reading_title?.trim() || row.finding_name,
      description: row.reading_description?.trim() || row.mobility_reason?.trim() || "",
      mobility_reason: row.mobility_reason,
      channel_insight: stringValue(content.channel_insight),
      format_insight: stringValue(content.format_insight),
      period_insight: stringValue(content.period_insight),
      competitor_insight: stringValue(content.competitor_insight),
      limitation: row.limitation
    }
  };
}

export async function loadSignalTriggersBarriersEvidenceV2(args: {
  cut: SignalTriggersBarriersCutV2;
  findingId: string;
  cursor?: string | null;
  limit?: number;
  dateFrom?: string | null;
  dateTo?: string | null;
}): Promise<SignalTriggersBarriersEvidencePageV2> {
  const period = resolveSignalTriggersBarriersPeriodV2(args.cut, args.dateFrom, args.dateTo);
  const limit = boundedLimit(args.limit);
  const cursor = args.cursor ? decodeEvidenceCursor(args.cursor, args) : null;
  const result = await readStrategicEvidence(pool, args, period, cursor, limit);
  const evidenceAllowed = result.rows[0]?.evidence_allowed !== false;
  const authorizedRows = evidenceAllowed
    ? result.rows.filter((row): row is typeof row & {
        mention_id: string; text: string; platform: string; occurred_at: Date;
        is_protagonist: boolean; citation_position: number;
      } => row.mention_id != null && row.text != null && row.platform != null
        && row.occurred_at != null && row.is_protagonist != null
        && row.citation_position != null)
    : [];
  const hasNext = evidenceAllowed && authorizedRows.length > limit;
  const pageRows = authorizedRows.slice(0, limit);
  const last = pageRows.at(-1);
  return {
    contract_version: SIGNAL_TRIGGERS_BARRIERS_CONTRACT_VERSION,
    finding_id: args.findingId,
    evidence_authority: {
      state: evidenceAllowed ? "available" : "withheld",
      required_usage_purposes: ["client-mention-list", "client-text-or-excerpt"],
      withheld_count: evidenceAllowed ? 0 : numeric(result.rows[0]?.total_count)
    },
    records: pageRows.map((row) => ({
      mention_id: row.mention_id,
      text: row.text,
      title: row.title,
      platform: row.platform,
      content_type: row.content_type,
      occurred_at: row.occurred_at.toISOString(),
      source_url: row.source_url,
      is_protagonist: row.is_protagonist
    })),
    page: {
      limit,
      total_count: numeric(result.rows[0]?.total_count),
      next_cursor: hasNext && last
        ? encodeEvidenceCursor({
            analysis_id: args.cut.analysis_id,
            finding_id: args.findingId,
            position: last.citation_position,
            mention_id: last.mention_id
          })
        : null
    }
  };
}

type SignalTriggersBarriersPeriodV2 = { start: string; end: string };

export function resolveSignalTriggersBarriersPeriodV2(
  cut: Pick<SignalTriggersBarriersCutV2, "period_start" | "period_end">,
  requestedStart?: string | null,
  requestedEnd?: string | null
): SignalTriggersBarriersPeriodV2 {
  const start = requestedStart?.trim() || cut.period_start;
  const end = requestedEnd?.trim() || cut.period_end;
  if (!isIsoDate(start) || !isIsoDate(end) || start > end) {
    throw new SignalBackendContractError(
      "invalid_filter",
      "The Triggers & Barriers period is invalid.",
      { start, end }
    );
  }
  if (start < cut.period_start || end > cut.period_end) {
    throw new SignalBackendContractError(
      "invalid_filter",
      "The selected period must stay inside the published cut.",
      { start, end, cut_start: cut.period_start, cut_end: cut.period_end }
    );
  }
  return { start, end };
}

async function loadPeriodFindingMetrics(
  cut: SignalTriggersBarriersCutV2,
  period: SignalTriggersBarriersPeriodV2
) {
  const result = await readFindingMetrics(pool, cut, period);
  return new Map(result.rows.map((row) => [row.finding_id, row]));
}

async function loadPeriodCodedMentionCount(
  cut: SignalTriggersBarriersCutV2,
  period: SignalTriggersBarriersPeriodV2
) {
  const result = await readCodedMentionCount(pool, cut, period);
  return numeric(result.rows[0]?.count);
}

function applyPeriodFindingMetrics(
  findings: PublicTbFinding[],
  periodMetrics: Map<string, PeriodFindingMetric>
) {
  const mapped = findings.map((finding) => {
    const metric = periodMetrics.get(finding.finding_id);
    return {
      ...finding,
      frequency_mentions: numeric(metric?.frequency_mentions),
      intensity_score: numeric(metric?.intensity_score),
      evidence_count: numeric(metric?.evidence_count)
    };
  });
  const totalFrequency = mapped.reduce((sum, finding) => sum + finding.frequency_mentions, 0);
  return mapped.map((finding) => ({
    ...finding,
    share_of_findings_pct: totalFrequency > 0
      ? finding.frequency_mentions / totalFrequency * 100
      : 0
  }));
}

async function assertCutReady(cut: SignalTriggersBarriersCutV2) {
  const readiness = await getSignalServingReadiness({
    analysisId: cut.analysis_id,
    snapshotId: cut.snapshot_id,
    outputId: cut.output_id,
    requireDataRefs: cut.source === "published_output"
  });
  const assessment = assessSignalServingReadiness(readiness);
  if (!assessment.ready) {
    throw new SignalBackendContractError(
      "not_available",
      "The published Triggers & Barriers cut is not ready for relational serving.",
      { hard_blocks: assessment.hardBlocks }
    );
  }
}

function normalizeCut(row: CutRow): SignalTriggersBarriersCutV2 {
  if (!row.period_start || !row.period_end) {
    throw new SignalBackendContractError(
      "not_available",
      "The published Triggers & Barriers cut has no frozen period.",
      { source_id: row.source_id }
    );
  }
  return {
    ...row,
    corpus_revision: numeric(row.corpus_revision),
    period_start: row.period_start,
    period_end: row.period_end
  };
}

function compareFindings(left: PublicTbFinding, right: PublicTbFinding) {
  return right.composite_score - left.composite_score
    || right.frequency_mentions - left.frequency_mentions
    || left.finding_id.localeCompare(right.finding_id);
}

function preferredGranularity(start: string, end: string): SignalFilterV1["granularity"] {
  const days = Math.round((Date.parse(`${end}T12:00:00Z`) - Date.parse(`${start}T12:00:00Z`)) / 86_400_000) + 1;
  if (days <= 90) return "day";
  if (days <= 365) return "week";
  return "month";
}

function isIsoDate(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/u.test(value)
    && !Number.isNaN(Date.parse(`${value}T12:00:00Z`));
}

function normalizePolarity(value: string): PublicTbFinding["polarity"] {
  if (value === "trigger" || value === "barrier") return value;
  return "mixed";
}

function normalizeLayer(value: string): PublicTbFinding["layer"] {
  if (value === "psicologico" || value === "psychological") return "psicologico";
  if (value === "social" || value === "cultural") return value;
  return "personal";
}

function normalizeMobility(value: string | null): PublicTbFinding["mobility"] {
  if (value === "movible_por_marca" || value === "parcialmente_movible" || value === "estructural") {
    return value;
  }
  return null;
}

function normalizeConfidence(value: string | null): PublicTbFinding["confidence"] {
  if (value === "alta" || value === "baja_direccional") return value;
  return "media";
}

function boundedLimit(value: number | undefined) {
  const parsed = Number(value ?? 20);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 50) {
    throw new SignalBackendContractError(
      "invalid_filter",
      "limit must be between 1 and 50.",
      { field: "limit" }
    );
  }
  return parsed;
}

type EvidenceCursor = {
  analysis_id: string;
  finding_id: string;
  position: number;
  mention_id: string;
};

export function encodeSignalTriggersBarriersEvidenceCursorV2(cursor: EvidenceCursor) {
  return encodeEvidenceCursor(cursor);
}

export function decodeSignalTriggersBarriersEvidenceCursorV2(value: string) {
  return parseEvidenceCursor(value);
}

function encodeEvidenceCursor(cursor: EvidenceCursor) {
  return Buffer.from(JSON.stringify(cursor), "utf8").toString("base64url");
}

function decodeEvidenceCursor(
  value: string,
  scope: { cut: SignalTriggersBarriersCutV2; findingId: string }
) {
  const cursor = parseEvidenceCursor(value);
  if (
    cursor.analysis_id !== scope.cut.analysis_id
    || cursor.finding_id !== scope.findingId
  ) {
    throw new SignalBackendContractError(
      "invalid_filter",
      "Evidence cursor does not match the active release and finding.",
      { field: "cursor" }
    );
  }
  return cursor;
}

function parseEvidenceCursor(value: string): EvidenceCursor {
  try {
    const parsed = JSON.parse(Buffer.from(value, "base64url").toString("utf8")) as Partial<EvidenceCursor>;
    if (
      typeof parsed.analysis_id !== "string"
      || typeof parsed.finding_id !== "string"
      || !Number.isInteger(parsed.position)
      || typeof parsed.mention_id !== "string"
    ) throw new Error("invalid");
    return parsed as EvidenceCursor;
  } catch {
    throw new SignalBackendContractError(
      "invalid_filter",
      "Evidence cursor is invalid.",
      { field: "cursor" }
    );
  }
}

function numeric(value: unknown) {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function nullableNumeric(value: unknown) {
  if (value === null || value === undefined || value === "") return null;
  return numeric(value);
}

function recordValue(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function stringValue(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}
