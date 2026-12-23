import { readPublishedOverview, type LoadPublishedSignalOverviewArgs, type PublishedSignalOpportunity, type PublishedSignalActionRow } from "@noisia/db/studio-published-signal";
export type { LoadPublishedSignalOverviewArgs, PublishedSignalOpportunity, PublishedSignalActionRow };
import { pool } from "@/lib/db";
import {
  normalizeSignalMobility,
  SIGNAL_SEMANTIC_DEFINITIONS,
  SIGNAL_SERVING_CONTRACT_VERSION,
  type SignalMobility
} from "@/lib/signal/semantics";
import type {
  PublicActionCard,
  PublicTbFinding,
  StrategicOpportunity,
  TbConfidence,
  TbLayer,
  TbMobility,
  TbPolarity
} from "@/lib/signal/contracts";
import {
  loadSignalDataOsTimeline,
  type SignalDataOsTimelineModel
} from "@/lib/data-os/signal-timeline";

type DistributionRow = { count: number };
type MobilityRow = DistributionRow & { movilidad: string | null };

function toNumber(value: unknown): number {
  const parsed = typeof value === "number" ? value : Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

export type PublishedSignalOverview = {
  ok: true;
  contract: {
    version: typeof SIGNAL_SERVING_CONTRACT_VERSION;
    source_of_truth: "relational";
    snapshot_id: string;
    analysis_id: string;
    payload_role: "manifest_only";
    definitions: typeof SIGNAL_SEMANTIC_DEFINITIONS;
  };
  filters: { dateFrom: string; dateTo: string };
  corpus: {
    total_mentions: number;
    window: { start: string | null; end: string | null };
  };
  metrics: {
    findings_total: number;
    triggers_total: number;
    barriers_total: number;
    movable_total: number;
    opportunities_total: number;
    coded_mentions_total: number;
    citations_total: number;
    tags_total: number;
    features_total: number;
  };
  polarity_distribution: Array<{ polarity: string; count: number }>;
  layer_distribution: Array<{ layer: string; count: number; avg_intensity: string | null }>;
  mobility_distribution: Array<{ movilidad: SignalMobility; count: number }>;
  platform_distribution: Array<{ platform: string; count: number }>;
  content_type_distribution: Array<{ content_type: string; count: number }>;
  volume_timeline: Array<{ month: string; mentions: number }>;
  polarity_time_series: Array<{ month: string; trigger: number; barrier: number }>;
  finding_time_series: Array<{
    finding_id: string;
    nombre: string;
    polarity: string;
    layer: string | null;
    movilidad: SignalMobility;
    month: string;
    mentions: number;
    intensidad: string | null;
    score: string | null;
  }>;
  findings_scatter: Array<{
    finding_id: string;
    nombre: string;
    polarity: string;
    layer: string | null;
    movilidad: SignalMobility;
    frecuencia: number;
    intensidad: string | null;
    score: string | null;
    confidence: string | null;
    citation_count: number;
  }>;
  findings: PublicTbFinding[];
  top_findings_by_voice: Array<{ finding_id: string; nombre: string; citation_count: number }>;
  top_barriers: Array<{
    finding_id: string;
    nombre: string;
    movilidad: SignalMobility;
    frecuencia: number;
    intensidad: string | null;
    score: string | null;
    citation_count: number;
  }>;
  opportunities: StrategicOpportunity[];
  action_studio: PublicActionCard[];
  tag_distribution: Array<{
    taxonomy_key: string;
    term_key: string;
    label: string;
    count: number;
    avg_score: string | null;
  }>;
  feature_distribution: Array<{
    feature_key: string;
    feature_value: string;
    value_type: string | null;
    count: number;
  }>;
  evidence: {
    finding_citations: number;
    coded_mentions: number;
    tagged_mentions: number;
    featured_mentions: number;
  };
  cross_source_timeline: SignalDataOsTimelineModel | null;
};

function normalizeOpportunityConfidence(value: string | null): TbConfidence {
  const normalized = value?.trim().toLowerCase();
  if (normalized === "alta" || normalized === "high") return "alta";
  if (normalized === "media" || normalized === "medium") return "media";
  return "baja_direccional";
}

function normalizeFindingPolarity(value: string | null): TbPolarity {
  const normalized = value?.trim().toLowerCase();
  if (normalized === "trigger") return "trigger";
  if (normalized === "barrier") return "barrier";
  return "mixed";
}

function normalizeFindingLayer(value: string | null): TbLayer {
  const normalized = value?.trim().toLowerCase();
  if (normalized === "psicologico" || normalized === "psychological") return "psicologico";
  if (normalized === "social") return "social";
  if (normalized === "cultural") return "cultural";
  return "personal";
}

function normalizeFindingMobility(value: string | null): TbMobility | null {
  const normalized = normalizeSignalMobility(value);
  if (normalized === "movable") return "movible_por_marca";
  if (normalized === "partial") return "parcialmente_movible";
  if (normalized === "structural") return "estructural";
  return null;
}

export function mapPublishedSignalOpportunities(
  rows: PublishedSignalOpportunity[]
): StrategicOpportunity[] {
  return rows.map((row) => ({
    opportunity_id: row.opportunity_id,
    title: row.title,
    decision: row.decision,
    why_now: row.why_now,
    level: requiredEnum(row.level, OPPORTUNITY_LEVELS, "Strategic opportunity level"),
    source_mix: Array.from(new Set([
      ...row.source_mix,
      "published_snapshot",
      "tb_strategic_opportunities",
      ...(row.citation_count > 0 ? ["finding_citations"] : [])
    ])),
    related_finding_ids: row.related_finding_ids,
    evidence_summary: row.evidence_summary,
    what_to_do: row.what_to_do,
    success_signal: row.success_signal,
    confidence: requiredEnum(row.confidence, CONFIDENCE_LEVELS, "Strategic opportunity confidence")
  }));
}

export function mapPublishedSignalActions(rows: PublishedSignalActionRow[]): PublicActionCard[] {
  return rows.map((row) => ({
    action_id: row.action_id,
    target_team: requiredEnum(row.target_team, ACTION_TEAMS, "Action Studio target_team"),
    kind: requiredEnum(row.kind, ACTION_KINDS, "Action Studio kind"),
    title: row.title,
    finding_ids: row.finding_ids,
    primary_finding_id: row.primary_finding_id,
    action_text: row.action_text,
    rationale: row.rationale,
    suggested_channel: row.suggested_channel,
    suggested_format: row.suggested_format,
    success_signal: row.success_signal,
    estimated_effort: requiredEnum(row.estimated_effort, ACTION_EFFORTS, "Action Studio estimated_effort"),
    estimated_impact: requiredEnum(row.estimated_impact, ACTION_IMPACTS, "Action Studio estimated_impact"),
    confidence: requiredEnum(row.confidence, CONFIDENCE_LEVELS, "Action Studio confidence"),
    priority_rank: row.priority_rank
  }));
}

const ACTION_TEAMS = [
  "brand_strategy",
  "creative_content",
  "product_cx",
  "retail_media",
  "measurement",
  "cultural_guardrails"
] as const;

const ACTION_KINDS = [
  "activation",
  "friction_removal",
  "alignment",
  "experiment",
  "guardrail",
  "structural_note"
] as const;

const ACTION_EFFORTS = ["baja", "media", "alta"] as const;
const ACTION_IMPACTS = ["bajo", "medio", "alto"] as const;

const OPPORTUNITY_LEVELS = [
  "brand",
  "content",
  "product_cx",
  "competitive",
  "measurement",
  "category"
] as const;

const CONFIDENCE_LEVELS = ["alta", "media", "baja_direccional"] as const;

function requiredEnum<const T extends readonly string[]>(value: string, allowed: T, label: string): T[number] {
  if (!(allowed as readonly string[]).includes(value)) {
    throw new Error(`${label} has an invalid canonical value: ${value}`);
  }
  return value as T[number];
}

function normalizeMobilityDistribution(rows: MobilityRow[]) {
  const distribution = new Map<SignalMobility, number>([
    ["movable", 0],
    ["partial", 0],
    ["structural", 0],
    ["unknown", 0]
  ]);

  for (const row of rows) {
    const mobility = normalizeSignalMobility(row.movilidad);
    distribution.set(mobility, (distribution.get(mobility) ?? 0) + Number(row.count ?? 0));
  }

  return Array.from(distribution, ([movilidad, count]) => ({ movilidad, count })).filter((row) => row.count > 0);
}

export async function loadPublishedSignalOverview(
  args: LoadPublishedSignalOverviewArgs
): Promise<PublishedSignalOverview> {
  const [readings, crossSourceTimeline] = await Promise.all([
    readPublishedOverview(pool, args),
    loadSignalDataOsTimeline({ corpusId: args.corpusId, outputId: args.outputId, requireGovernedRef: args.requireGovernedRef })
  ]);
  const [
    corpus,
    platformDistribution,
    contentTypeDistribution,
    volumeTimeline,
    signalMetrics,
    polarityDistribution,
    polarityTimeline,
    findingTimeSeries,
    layerDistribution,
    mobilityDistribution,
    findingsScatter,
    topVoice,
    topBarriers,
    opportunities,
    actionStudio,
    tagDistribution,
    featureDistribution,
    evidence
  ] = readings;

  const corpusRow = corpus.rows[0] ?? { total_mentions: 0, window_start: null, window_end: null };
  const metricsRow = signalMetrics.rows[0] ?? {
    findings_total: 0,
    triggers_total: 0,
    barriers_total: 0,
    movable_total: 0,
    opportunities_total: 0
  };
  const evidenceRow = evidence.rows[0] ?? {
    finding_citations: 0,
    coded_mentions: 0,
    tagged_mentions: 0,
    featured_mentions: 0
  };
  const totalFindingFrequency = findingsScatter.rows.reduce(
    (total, row) => total + toNumber(row.frecuencia),
    0
  );
  const relationalFindings: PublicTbFinding[] = findingsScatter.rows.map((row) => {
    const frequency = toNumber(row.frecuencia);
    return {
      finding_id: row.finding_id,
      finding_name: row.nombre,
      polarity: normalizeFindingPolarity(row.polarity),
      layer: normalizeFindingLayer(row.layer),
      mobility: normalizeFindingMobility(row.movilidad),
      confidence: normalizeOpportunityConfidence(row.confidence),
      frequency_mentions: frequency,
      intensity_score: toNumber(row.intensidad),
      predictive_capacity: row.predictive_capacity === null ? null : toNumber(row.predictive_capacity),
      composite_score: toNumber(row.score),
      share_of_findings_pct: totalFindingFrequency > 0 ? (frequency / totalFindingFrequency) * 100 : 0,
      evidence_count: toNumber(row.citation_count),
      period_start: row.period_start,
      period_end: row.period_end,
      public_quote: row.public_quote
    };
  });

  return {
    ok: true,
    contract: {
      version: SIGNAL_SERVING_CONTRACT_VERSION,
      source_of_truth: "relational",
      snapshot_id: args.snapshotId,
      analysis_id: args.analysisId,
      payload_role: "manifest_only",
      definitions: SIGNAL_SEMANTIC_DEFINITIONS
    },
    filters: { dateFrom: args.dateFrom ?? "", dateTo: args.dateTo ?? "" },
    corpus: {
      total_mentions: Number(corpusRow.total_mentions ?? 0),
      window: { start: corpusRow.window_start, end: corpusRow.window_end }
    },
    metrics: {
      findings_total: toNumber(metricsRow.findings_total),
      triggers_total: toNumber(metricsRow.triggers_total),
      barriers_total: toNumber(metricsRow.barriers_total),
      movable_total: toNumber(metricsRow.movable_total),
      opportunities_total: toNumber(metricsRow.opportunities_total),
      coded_mentions_total: toNumber(evidenceRow.coded_mentions),
      citations_total: toNumber(evidenceRow.finding_citations),
      tags_total: toNumber(evidenceRow.tagged_mentions),
      features_total: toNumber(evidenceRow.featured_mentions)
    },
    polarity_distribution: polarityDistribution.rows.map((row) => ({
      polarity: row.polarity,
      count: toNumber(row.count)
    })),
    layer_distribution: layerDistribution.rows.map((row) => ({
      layer: row.layer,
      count: toNumber(row.count),
      avg_intensity: row.avg_intensity
    })),
    mobility_distribution: normalizeMobilityDistribution(mobilityDistribution.rows),
    platform_distribution: platformDistribution.rows.map((row) => ({
      platform: row.platform,
      count: toNumber(row.count)
    })),
    content_type_distribution: contentTypeDistribution.rows.map((row) => ({
      content_type: row.content_type,
      count: toNumber(row.count)
    })),
    volume_timeline: volumeTimeline.rows.map((row) => ({
      month: row.month,
      mentions: toNumber(row.mentions)
    })),
    polarity_time_series: polarityTimeline.rows.map((row) => ({
      month: row.month,
      trigger: Number(row.trigger ?? 0),
      barrier: Number(row.barrier ?? 0)
    })),
    finding_time_series: findingTimeSeries.rows.map((row) => ({
      ...row,
      mentions: toNumber(row.mentions),
      movilidad: normalizeSignalMobility(row.movilidad)
    })),
    findings_scatter: findingsScatter.rows.map((row) => ({
      ...row,
      frecuencia: toNumber(row.frecuencia),
      citation_count: toNumber(row.citation_count),
      movilidad: normalizeSignalMobility(row.movilidad)
    })),
    findings: relationalFindings,
    top_findings_by_voice: topVoice.rows.map((row) => ({
      ...row,
      citation_count: toNumber(row.citation_count)
    })),
    top_barriers: topBarriers.rows.map((row) => ({
      ...row,
      frecuencia: toNumber(row.frecuencia),
      citation_count: toNumber(row.citation_count),
      movilidad: normalizeSignalMobility(row.movilidad)
    })),
    opportunities: mapPublishedSignalOpportunities(opportunities.rows.map((row) => ({
      ...row,
      citation_count: toNumber(row.citation_count),
      position: toNumber(row.position)
    }))),
    action_studio: mapPublishedSignalActions(actionStudio.rows.map((row) => ({
      ...row,
      priority_rank: toNumber(row.priority_rank),
      citation_count: toNumber(row.citation_count)
    }))),
    tag_distribution: tagDistribution.rows.map((row) => ({
      ...row,
      count: toNumber(row.count)
    })),
    feature_distribution: featureDistribution.rows.map((row) => ({
      ...row,
      count: toNumber(row.count)
    })),
    evidence: {
      finding_citations: toNumber(evidenceRow.finding_citations),
      coded_mentions: toNumber(evidenceRow.coded_mentions),
      tagged_mentions: toNumber(evidenceRow.tagged_mentions),
      featured_mentions: toNumber(evidenceRow.featured_mentions)
    },
    cross_source_timeline: crossSourceTimeline
  };
}
