import type { Pool } from "pg";

type SummaryRow = {
  brand_os_profiles: number | string;
  objectives: number | string;
  briefs: number | string;
  audiences: number | string;
  knowledge_sources: number | string;
  processed_knowledge_sources: number | string;
  failed_knowledge_sources: number | string;
  data_sources: number | string;
  data_assets: number | string;
  data_fields: number | string;
  active_contracts: number | string;
  quality_checks: number | string;
  observations: number | string;
  accepted_observations: number | string;
  observations_needing_review: number | string;
  temporal_observations: number | string;
  snapshot_observations: number | string;
  canonical_records: number | string;
  accepted_records: number | string;
  records_needing_review: number | string;
  rejected_records: number | string;
  included_mentions: number | string;
  analyses: number | string;
  analysis_artifacts: number | string;
  reviewed_analysis_artifacts: number | string;
  unresolved_analysis_artifacts: number | string;
  structured_evidence_refs: number | string;
  claim_specific_structured_evidence_refs: number | string;
  outputs: number | string;
  published_outputs: number | string;
  dashboard_refs: number | string;
  period_start: string | null;
  period_end: string | null;
  snapshot_start: string | null;
  snapshot_end: string | null;
  metric_families: number | string;
  metric_keys: number | string;
  observation_months: number | string;
  listening_months: number | string;
  overlapping_months: number | string;
  analysis_consumed_structured_data: boolean;
  latest_consumption_at: string | null;
  structured_findings: number | string;
  structured_findings_with_evidence: number | string;
};

type MetricFamilyRow = {
  metric_family: string;
  observations: number | string;
  accepted: number | string;
  metrics: number | string;
  assets: number | string;
  temporal_observations: number | string;
  snapshot_observations: number | string;
  period_start: string | null;
  period_end: string | null;
  snapshot_start: string | null;
  snapshot_end: string | null;
  grains: string[] | null;
};

type MonthlySeriesRow = {
  month: string;
  metric_family: string;
  metric_key: string;
  metric_unit: string | null;
  metric_value: number | string;
  observations: number | string;
};

export function readCorpusReadiness(pool: Pool, corpusId: string) {
  return Promise.all([
      pool.query<SummaryRow>(READINESS_SUMMARY_SQL, [corpusId]),
      pool.query<MetricFamilyRow>(METRIC_FAMILIES_SQL, [corpusId]),
      pool.query<MonthlySeriesRow>(OBSERVATION_SERIES_SQL, [corpusId]),
      pool.query<MonthlySeriesRow>(MENTION_SERIES_SQL, [corpusId])
    ]);
}

const READINESS_SUMMARY_SQL = `
  WITH scope AS (
    SELECT id, brand_id, theme_id
    FROM study_corpora
    WHERE id = $1::uuid
  ),
  scoped_profiles AS (
    SELECT p.id
    FROM brand_os_profiles p
    CROSS JOIN scope s
    WHERE (s.brand_id IS NOT NULL AND p.brand_id = s.brand_id)
       OR (s.theme_id IS NOT NULL AND p.theme_id = s.theme_id)
  ),
  scoped_knowledge AS (
    SELECT ks.id, ks.status
    FROM brand_knowledge_sources ks
    CROSS JOIN scope s
    WHERE ks.study_corpus_id = s.id
       OR (s.brand_id IS NOT NULL AND ks.brand_id = s.brand_id AND ks.study_corpus_id IS NULL)
  ),
  observation_months AS (
    SELECT DISTINCT date_trunc('month', period_start)::date AS month
    FROM data_observations
    WHERE study_corpus_id = $1::uuid
      AND period_start IS NOT NULL
      AND quality_status = 'accepted'
      AND period_semantics IN ('measurement', 'event')
  ),
  listening_months AS (
    SELECT DISTINCT date_trunc('month', published_at)::date AS month
    FROM mentions
    WHERE study_corpus_id = $1::uuid
      AND inclusion_status = 'included'
      AND published_at IS NOT NULL
  )
  SELECT
    (SELECT COUNT(*) FROM scoped_profiles) AS brand_os_profiles,
    (SELECT COUNT(*) FROM brand_os_objectives o WHERE o.brand_os_profile_id IN (SELECT id FROM scoped_profiles) AND o.status = 'active') AS objectives,
    (SELECT COUNT(*) FROM brand_os_briefs b WHERE b.brand_os_profile_id IN (SELECT id FROM scoped_profiles) AND (b.study_corpus_id = $1::uuid OR b.study_corpus_id IS NULL) AND b.status = 'active') AS briefs,
    (SELECT COUNT(*) FROM brand_os_audiences a WHERE a.brand_os_profile_id IN (SELECT id FROM scoped_profiles) AND a.status = 'active') AS audiences,
    (SELECT COUNT(*) FROM scoped_knowledge) AS knowledge_sources,
    (SELECT COUNT(*) FROM scoped_knowledge WHERE status IN ('processed', 'profiled', 'active')) AS processed_knowledge_sources,
    (SELECT COUNT(*) FROM scoped_knowledge WHERE status IN ('failed', 'error')) AS failed_knowledge_sources,
    (SELECT COUNT(*) FROM data_sources WHERE study_corpus_id = $1::uuid) AS data_sources,
    (SELECT COUNT(*) FROM data_assets WHERE study_corpus_id = $1::uuid AND status <> 'archived') AS data_assets,
    (SELECT COUNT(*) FROM data_asset_fields f JOIN data_assets a ON a.id = f.data_asset_id WHERE a.study_corpus_id = $1::uuid AND a.status <> 'archived') AS data_fields,
    (SELECT COUNT(*) FROM data_contracts c JOIN data_assets a ON a.id = c.data_asset_id WHERE a.study_corpus_id = $1::uuid AND c.status = 'active') AS active_contracts,
    (SELECT COUNT(*) FROM data_quality_results q JOIN data_assets a ON a.id = q.data_asset_id WHERE a.study_corpus_id = $1::uuid) AS quality_checks,
    (SELECT COUNT(*) FROM data_observations WHERE study_corpus_id = $1::uuid) AS observations,
    (SELECT COUNT(*) FROM data_observations WHERE study_corpus_id = $1::uuid AND quality_status = 'accepted') AS accepted_observations,
    (SELECT COUNT(*) FROM data_observations WHERE study_corpus_id = $1::uuid AND quality_status NOT IN ('accepted', 'rejected')) AS observations_needing_review,
    (SELECT COUNT(*) FROM data_observations WHERE study_corpus_id = $1::uuid AND period_start IS NOT NULL AND quality_status = 'accepted' AND period_semantics IN ('measurement', 'event')) AS temporal_observations,
    (SELECT COUNT(*) FROM data_observations WHERE study_corpus_id = $1::uuid AND period_start IS NOT NULL AND quality_status = 'accepted' AND period_semantics = 'snapshot') AS snapshot_observations,
    (SELECT COUNT(*) FROM data_asset_records WHERE study_corpus_id = $1::uuid) AS canonical_records,
    (SELECT COUNT(*) FROM data_asset_records WHERE study_corpus_id = $1::uuid AND quality_status = 'accepted') AS accepted_records,
    (SELECT COUNT(*) FROM data_asset_records WHERE study_corpus_id = $1::uuid AND quality_status NOT IN ('accepted', 'rejected')) AS records_needing_review,
    (SELECT COUNT(*) FROM data_asset_records WHERE study_corpus_id = $1::uuid AND quality_status = 'rejected') AS rejected_records,
    (SELECT COUNT(*) FROM mentions WHERE study_corpus_id = $1::uuid AND inclusion_status = 'included') AS included_mentions,
    (SELECT COUNT(*) FROM tb_analyses WHERE study_corpus_id = $1::uuid) AS analyses,
    (SELECT COUNT(*) FROM analysis_artifacts WHERE study_corpus_id = $1::uuid) AS analysis_artifacts,
    (
      SELECT COUNT(*)
      FROM analysis_artifacts artifact
      WHERE artifact.study_corpus_id = $1::uuid
        AND artifact.review_status IN ('accepted', 'corrected', 'limited', 'rejected')
    ) AS reviewed_analysis_artifacts,
    (
      SELECT COUNT(*)
      FROM analysis_artifacts artifact
      WHERE artifact.study_corpus_id = $1::uuid
        AND artifact.review_status IN ('draft', 'needs_review')
        AND NOT EXISTS (
          SELECT 1
          FROM analysis_artifacts newer
          WHERE newer.study_corpus_id = artifact.study_corpus_id
            AND newer.artifact_key = artifact.artifact_key
            AND newer.revision > artifact.revision
            AND newer.tb_analysis_id IS NOT DISTINCT FROM artifact.tb_analysis_id
            AND newer.engine_analysis_id IS NOT DISTINCT FROM artifact.engine_analysis_id
        )
    ) AS unresolved_analysis_artifacts,
    (
      SELECT COUNT(*)
      FROM tb_finding_structured_evidence_refs ref
      JOIN tb_findings finding ON finding.id = ref.finding_id
      JOIN tb_analyses analysis ON analysis.id = finding.tb_analysis_id
      WHERE analysis.study_corpus_id = $1::uuid
    ) AS structured_evidence_refs,
    (
      SELECT COUNT(*)
      FROM tb_finding_structured_evidence_refs ref
      JOIN tb_findings finding ON finding.id = ref.finding_id
      JOIN tb_analyses analysis ON analysis.id = finding.tb_analysis_id
      WHERE analysis.study_corpus_id = $1::uuid
        AND ref.evidence_role = 'claim_specific'
    ) AS claim_specific_structured_evidence_refs,
    (SELECT COUNT(*) FROM published_outputs WHERE study_corpus_id = $1::uuid AND archived_at IS NULL) AS outputs,
    (SELECT COUNT(*) FROM published_outputs WHERE study_corpus_id = $1::uuid AND status = 'published' AND archived_at IS NULL) AS published_outputs,
    (SELECT COUNT(*) FROM dashboard_data_refs WHERE study_corpus_id = $1::uuid) AS dashboard_refs,
    (SELECT MIN(period_start)::text FROM data_observations WHERE study_corpus_id = $1::uuid AND period_start IS NOT NULL AND quality_status = 'accepted' AND period_semantics IN ('measurement', 'event')) AS period_start,
    (SELECT MAX(COALESCE(period_end, period_start))::text FROM data_observations WHERE study_corpus_id = $1::uuid AND period_start IS NOT NULL AND quality_status = 'accepted' AND period_semantics IN ('measurement', 'event')) AS period_end,
    (SELECT MIN(period_start)::text FROM data_observations WHERE study_corpus_id = $1::uuid AND period_start IS NOT NULL AND quality_status = 'accepted' AND period_semantics = 'snapshot') AS snapshot_start,
    (SELECT MAX(COALESCE(period_end, period_start))::text FROM data_observations WHERE study_corpus_id = $1::uuid AND period_start IS NOT NULL AND quality_status = 'accepted' AND period_semantics = 'snapshot') AS snapshot_end,
    (SELECT COUNT(DISTINCT metric_family) FROM data_observations WHERE study_corpus_id = $1::uuid AND quality_status = 'accepted') AS metric_families,
    (SELECT COUNT(DISTINCT metric_key) FROM data_observations WHERE study_corpus_id = $1::uuid AND quality_status = 'accepted') AS metric_keys,
    (SELECT COUNT(*) FROM observation_months) AS observation_months,
    (SELECT COUNT(*) FROM listening_months) AS listening_months,
    (SELECT COUNT(*) FROM observation_months o JOIN listening_months l USING (month)) AS overlapping_months,
    EXISTS (
      SELECT 1
      FROM tb_analyses ta
      WHERE ta.study_corpus_id = $1::uuid
        AND COALESCE((ta.meta_json #>> '{data_os_context,consumed}')::boolean, false) = true
    ) AS analysis_consumed_structured_data,
    (
      SELECT MAX(NULLIF(ta.meta_json #>> '{data_os_context,consumed_at}', '')::timestamptz)::text
      FROM tb_analyses ta
      WHERE ta.study_corpus_id = $1::uuid
    ) AS latest_consumption_at,
    (
      SELECT COUNT(*)
      FROM tb_findings finding
      JOIN tb_analyses analysis ON analysis.id = finding.tb_analysis_id
      WHERE analysis.study_corpus_id = $1::uuid
    ) AS structured_findings,
    (
      SELECT COUNT(*)
      FROM tb_findings finding
      JOIN tb_analyses analysis ON analysis.id = finding.tb_analysis_id
      WHERE analysis.study_corpus_id = $1::uuid
        AND EXISTS (
          SELECT 1
          FROM tb_finding_structured_evidence_refs ref
          WHERE ref.finding_id = finding.id
            AND ref.evidence_role = 'claim_specific'
        )
    ) AS structured_findings_with_evidence
  FROM scope
`;

const METRIC_FAMILIES_SQL = `
  SELECT
    metric_family,
    COUNT(*) AS observations,
    COUNT(*) FILTER (WHERE quality_status = 'accepted') AS accepted,
    COUNT(DISTINCT metric_key) AS metrics,
    COUNT(DISTINCT data_asset_id) AS assets,
    COUNT(*) FILTER (WHERE period_semantics IN ('measurement', 'event')) AS temporal_observations,
    COUNT(*) FILTER (WHERE period_semantics = 'snapshot') AS snapshot_observations,
    MIN(period_start) FILTER (WHERE period_semantics IN ('measurement', 'event'))::text AS period_start,
    MAX(COALESCE(period_end, period_start)) FILTER (WHERE period_semantics IN ('measurement', 'event'))::text AS period_end,
    MIN(period_start) FILTER (WHERE period_semantics = 'snapshot')::text AS snapshot_start,
    MAX(COALESCE(period_end, period_start)) FILTER (WHERE period_semantics = 'snapshot')::text AS snapshot_end,
    ARRAY_AGG(DISTINCT period_grain ORDER BY period_grain) AS grains
  FROM data_observations
  WHERE study_corpus_id = $1::uuid
    AND quality_status = 'accepted'
  GROUP BY metric_family
  ORDER BY observations DESC, metric_family ASC
  LIMIT 24
`;

const OBSERVATION_SERIES_SQL = `
  SELECT *
  FROM (
    SELECT
      to_char(date_trunc('month', period_start), 'YYYY-MM') AS month,
      metric_family,
      metric_key,
      metric_unit,
      ROUND((CASE
        WHEN metric_unit = 'ratio'
          OR metric_family IN ('average_order_value', 'margin', 'conversion_rate', 'sentiment', 'score', 'price', 'search_position')
          THEN AVG(metric_value)
        ELSE SUM(metric_value)
      END)::numeric, 4) AS metric_value,
      COUNT(*) AS observations
    FROM data_observations
    WHERE study_corpus_id = $1::uuid
      AND period_start IS NOT NULL
      AND quality_status = 'accepted'
      AND period_semantics IN ('measurement', 'event')
    GROUP BY 1, metric_family, metric_key, metric_unit
    ORDER BY 1 DESC, metric_family, metric_key
    LIMIT 180
  ) series
  ORDER BY month ASC, metric_family, metric_key
`;

const MENTION_SERIES_SQL = `
  SELECT
    to_char(date_trunc('month', published_at), 'YYYY-MM') AS month,
    'mentions'::text AS metric_family,
    'mentions_monthly'::text AS metric_key,
    'count'::text AS metric_unit,
    COUNT(*)::numeric AS metric_value,
    COUNT(*) AS observations
  FROM mentions
  WHERE study_corpus_id = $1::uuid
    AND inclusion_status = 'included'
    AND published_at IS NOT NULL
  GROUP BY 1
  ORDER BY 1 ASC
  LIMIT 60
`;
