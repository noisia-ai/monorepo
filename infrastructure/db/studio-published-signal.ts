import { and, eq, isNotNull, isNull, or } from "drizzle-orm";
import { brands, publishedOutputs, studyCorpora, themes, userBrandAccess } from "./schema/index";
import type { Pool } from "pg";

type Database = Pick<Pool, "query">;

export function visibleOutput(organizationId: string) {
  return or(
    and(eq(brands.organizationId, organizationId), eq(studyCorpora.brandId, brands.id),
      isNull(publishedOutputs.themeId), isNotNull(userBrandAccess.id)),
    and(eq(themes.organizationId, organizationId), eq(studyCorpora.themeId, themes.id),
      isNull(publishedOutputs.brandId))
  )!;
}

// The caller has authorized this analysis or corpus. Validate every secondary
// identifier before starting the fan-out, including releases without an output.
async function requireAnalysisCut(pool: Database, scope: {
  analysisId: string; snapshotId: string; outputId?: string | null; corpusId?: string;
}) {
  const result = await pool.query(`
    SELECT 1
    FROM tb_analyses a
    JOIN corpus_snapshots s ON s.id = a.snapshot_id AND s.study_corpus_id = a.study_corpus_id
    JOIN study_corpora c ON c.id = a.study_corpus_id
    WHERE a.id = $1::uuid AND s.id = $2::uuid
      AND ($3::uuid IS NULL OR c.id = $3)
      AND ($4::uuid IS NULL OR EXISTS (
        SELECT 1 FROM published_outputs o
        WHERE o.id = $4 AND o.study_corpus_id = c.id AND o.tb_analysis_id = a.id
          AND o.brand_id IS NOT DISTINCT FROM c.brand_id AND o.theme_id IS NOT DISTINCT FROM c.theme_id
      ))
      AND NOT EXISTS (
        SELECT 1 FROM corpus_snapshot_mentions link
        JOIN mentions m ON m.id = link.mention_id
        WHERE link.snapshot_id = s.id AND m.study_corpus_id IS DISTINCT FROM c.id
          AND NOT EXISTS (
            SELECT 1 FROM study_corpora base
            WHERE base.id = c.base_corpus_id AND base.id = m.study_corpus_id
              AND base.brand_id IS NOT DISTINCT FROM c.brand_id AND base.theme_id IS NOT DISTINCT FROM c.theme_id
          )
      )`, [scope.analysisId, scope.snapshotId, scope.corpusId ?? null, scope.outputId ?? null]);
  if (!result.rows.length) throw new Error("signal_cut_unavailable");
}

type MobilityRow = { count: number; movilidad: string | null };

export type PublishedSignalOpportunity = {
  id: string;
  opportunity_id: string;
  title: string;
  decision: string;
  why_now: string;
  level: string;
  source_mix: string[];
  related_finding_ids: string[];
  evidence_summary: string;
  what_to_do: string;
  success_signal: string;
  confidence: string;
  citation_count: number;
  position: number;
};

export type PublishedSignalActionRow = {
  action_id: string;
  target_team: string;
  kind: string;
  title: string;
  finding_ids: string[];
  primary_finding_id: string | null;
  rationale: string;
  action_text: string;
  suggested_channel: string | null;
  suggested_format: string | null;
  success_signal: string;
  estimated_effort: string;
  estimated_impact: string;
  confidence: string;
  priority_rank: number;
  citation_count: number;
};

export type LoadPublishedSignalOverviewArgs = {
  snapshotId: string;
  analysisId: string;
  corpusId: string;
  outputId?: string;
  requireGovernedRef?: boolean;
  dateFrom?: string;
  dateTo?: string;
};

function buildSnapshotMentionFilter(args: LoadPublishedSignalOverviewArgs) {
  const params: unknown[] = [args.snapshotId];
  const where = ["csm.snapshot_id = $1::uuid"];
  if (args.dateFrom) {
    params.push(args.dateFrom);
    where.push(`m.published_at >= $${params.length}::date`);
  }
  if (args.dateTo) {
    params.push(args.dateTo);
    where.push(`m.published_at < ($${params.length}::date + interval '1 day')`);
  }
  return { params, where };
}

function buildSnapshotCodingFilter(args: LoadPublishedSignalOverviewArgs) {
  const params: unknown[] = [args.snapshotId, args.analysisId];
  const where = ["csm.snapshot_id = $1::uuid", "mc.tb_analysis_id = $2::uuid"];
  if (args.dateFrom) {
    params.push(args.dateFrom);
    where.push(`m.published_at >= $${params.length}::date`);
  }
  if (args.dateTo) {
    params.push(args.dateTo);
    where.push(`m.published_at < ($${params.length}::date + interval '1 day')`);
  }
  return { params, where };
}

export async function readPublishedOverview(pool: Database, args: LoadPublishedSignalOverviewArgs) {
  await requireAnalysisCut(pool, args);
  const mentionFilter = buildSnapshotMentionFilter(args);
  const codingFilter = buildSnapshotCodingFilter(args);
  const analysisParams = [args.analysisId];
  const snapshotAnalysisParams = [args.analysisId, args.snapshotId];

  return Promise.all([
    pool.query<{ total_mentions: number; window_start: string | null; window_end: string | null }>(
      `
        SELECT COUNT(*)::int AS total_mentions,
               min(m.published_at)::text AS window_start,
               max(m.published_at)::text AS window_end
        FROM corpus_snapshot_mentions csm
        JOIN mentions m ON m.id = csm.mention_id
        WHERE ${mentionFilter.where.join(" AND ")}
      `,
      mentionFilter.params
    ),
    pool.query<{ platform: string; count: number }>(
      `
        SELECT COALESCE(NULLIF(m.resolved_platform, ''), m.platform, 'unknown') AS platform,
               COUNT(*)::int AS count
        FROM corpus_snapshot_mentions csm
        JOIN mentions m ON m.id = csm.mention_id
        WHERE ${mentionFilter.where.join(" AND ")}
        GROUP BY 1
        ORDER BY count DESC
        LIMIT 30
      `,
      mentionFilter.params
    ),
    pool.query<{ content_type: string; count: number }>(
      `
        SELECT COALESCE(NULLIF(m.content_type, ''), 'unknown') AS content_type,
               COUNT(*)::int AS count
        FROM corpus_snapshot_mentions csm
        JOIN mentions m ON m.id = csm.mention_id
        WHERE ${mentionFilter.where.join(" AND ")}
        GROUP BY 1
        ORDER BY count DESC
        LIMIT 30
      `,
      mentionFilter.params
    ),
    pool.query<{ month: string; mentions: number }>(
      `
        SELECT to_char(date_trunc('month', m.published_at), 'YYYY-MM') AS month,
               COUNT(*)::int AS mentions
        FROM corpus_snapshot_mentions csm
        JOIN mentions m ON m.id = csm.mention_id
        WHERE ${mentionFilter.where.join(" AND ")}
        GROUP BY 1
        ORDER BY 1
      `,
      mentionFilter.params
    ),
    pool.query<{
      findings_total: number;
      triggers_total: number;
      barriers_total: number;
      movable_total: number;
      opportunities_total: number;
    }>(
      `
        SELECT COUNT(*)::int AS findings_total,
               COUNT(*) FILTER (WHERE lower(tf.polarity) = 'trigger')::int AS triggers_total,
               COUNT(*) FILTER (WHERE lower(tf.polarity) = 'barrier')::int AS barriers_total,
               COUNT(*) FILTER (
                 WHERE lower(COALESCE(tf.movilidad, '')) IN
                   ('movable', 'movible', 'movible_por_marca', 'brand_movable')
               )::int AS movable_total,
               (
                 SELECT COUNT(*)::int
                 FROM tb_strategic_opportunities opportunity
                 WHERE opportunity.tb_analysis_id = $1::uuid
               ) AS opportunities_total
        FROM tb_findings tf
        WHERE tf.tb_analysis_id = $1::uuid
      `,
      analysisParams
    ),
    pool.query<{ polarity: string; count: number }>(
      `
        SELECT COALESCE(NULLIF(lower(tf.polarity), ''), 'unknown') AS polarity,
               COUNT(*)::int AS count
        FROM tb_findings tf
        WHERE tf.tb_analysis_id = $1::uuid
        GROUP BY 1
        ORDER BY count DESC
      `,
      analysisParams
    ),
    pool.query<{ month: string; trigger: number; barrier: number }>(
      `
        SELECT to_char(date_trunc('month', m.published_at), 'YYYY-MM') AS month,
               COUNT(DISTINCT m.id) FILTER (WHERE lower(mc.polarity) = 'trigger')::int AS trigger,
               COUNT(DISTINCT m.id) FILTER (WHERE lower(mc.polarity) = 'barrier')::int AS barrier
        FROM corpus_snapshot_mentions csm
        JOIN mentions m ON m.id = csm.mention_id
        JOIN tb_mention_codings mc ON mc.mention_id = m.id
        WHERE ${codingFilter.where.join(" AND ")}
        GROUP BY 1
        ORDER BY 1
      `,
      codingFilter.params
    ),
    pool.query<{
      finding_id: string;
      nombre: string;
      polarity: string;
      layer: string | null;
      movilidad: string | null;
      month: string;
      mentions: number;
      intensidad: string | null;
      score: string | null;
    }>(
      `
        SELECT tf.finding_id,
               tf.nombre_comercial AS nombre,
               COALESCE(NULLIF(lower(tf.polarity), ''), 'unknown') AS polarity,
               tf.layer,
               tf.movilidad,
               to_char(date_trunc('month', m.published_at), 'YYYY-MM') AS month,
               COUNT(DISTINCT m.id)::int AS mentions,
               avg(mc.intensity_score)::text AS intensidad,
               tf.score_compuesto::text AS score
        FROM corpus_snapshot_mentions csm
        JOIN mentions m ON m.id = csm.mention_id
        JOIN tb_mention_codings mc ON mc.mention_id = m.id
        JOIN tb_findings tf ON tf.id = mc.finding_id AND tf.tb_analysis_id = mc.tb_analysis_id
        WHERE ${codingFilter.where.join(" AND ")}
        GROUP BY tf.id, tf.finding_id, tf.nombre_comercial, tf.polarity, tf.layer, tf.movilidad,
                 tf.score_compuesto, date_trunc('month', m.published_at)
        ORDER BY month, mentions DESC
      `,
      codingFilter.params
    ),
    pool.query<{ layer: string; count: number; avg_intensity: string | null }>(
      `
        SELECT COALESCE(NULLIF(lower(tf.layer), ''), 'unknown') AS layer,
               COUNT(*)::int AS count,
               avg(tf.intensidad_promedio)::text AS avg_intensity
        FROM tb_findings tf
        WHERE tf.tb_analysis_id = $1::uuid
        GROUP BY 1
        ORDER BY count DESC
      `,
      analysisParams
    ),
    pool.query<MobilityRow>(
      `
        SELECT tf.movilidad, COUNT(*)::int AS count
        FROM tb_findings tf
        WHERE tf.tb_analysis_id = $1::uuid
        GROUP BY tf.movilidad
        ORDER BY count DESC
      `,
      analysisParams
    ),
    pool.query<{
      finding_id: string;
      nombre: string;
      polarity: string;
      layer: string | null;
      movilidad: string | null;
      frecuencia: number;
      intensidad: string | null;
      score: string | null;
      confidence: string | null;
      predictive_capacity: string | null;
      period_start: string | null;
      period_end: string | null;
      public_quote: string | null;
      citation_count: number;
    }>(
      `
        SELECT tf.finding_id,
               tf.nombre_comercial AS nombre,
               lower(tf.polarity) AS polarity,
               tf.layer,
               tf.movilidad,
               tf.frecuencia::int,
               tf.intensidad_promedio::text AS intensidad,
               tf.score_compuesto::text AS score,
               tf.confidence,
               tf.capacidad_predictiva::text AS predictive_capacity,
               tf.period_start::text AS period_start,
               tf.period_end::text AS period_end,
               CASE
                 WHEN jsonb_typeof(tf.cita_protagonista) = 'string'
                   THEN trim(BOTH '"' FROM tf.cita_protagonista::text)
                 WHEN jsonb_typeof(tf.cita_protagonista) = 'object'
                   THEN COALESCE(tf.cita_protagonista->>'text', tf.cita_protagonista->>'quote')
                 ELSE NULL
               END AS public_quote,
               COUNT(DISTINCT csm.mention_id)::int AS citation_count
        FROM tb_findings tf
        LEFT JOIN tb_finding_citations fc ON fc.finding_id = tf.id
        LEFT JOIN corpus_snapshot_mentions csm
          ON csm.mention_id = fc.mention_id
         AND csm.snapshot_id = $2::uuid
        WHERE tf.tb_analysis_id = $1::uuid
        GROUP BY tf.id
        ORDER BY tf.score_compuesto DESC NULLS LAST, citation_count DESC, tf.finding_id
      `,
      snapshotAnalysisParams
    ),
    pool.query<{ finding_id: string; nombre: string; citation_count: number }>(
      `
        SELECT tf.finding_id,
               tf.nombre_comercial AS nombre,
               COUNT(DISTINCT csm.mention_id)::int AS citation_count
        FROM tb_findings tf
        LEFT JOIN tb_finding_citations fc ON fc.finding_id = tf.id
        LEFT JOIN corpus_snapshot_mentions csm
          ON csm.mention_id = fc.mention_id
         AND csm.snapshot_id = $2::uuid
        WHERE tf.tb_analysis_id = $1::uuid
        GROUP BY tf.id
        ORDER BY citation_count DESC, tf.finding_id
        LIMIT 12
      `,
      snapshotAnalysisParams
    ),
    pool.query<{
      finding_id: string;
      nombre: string;
      movilidad: string | null;
      frecuencia: number;
      intensidad: string | null;
      score: string | null;
      citation_count: number;
    }>(
      `
        SELECT tf.finding_id,
               tf.nombre_comercial AS nombre,
               tf.movilidad,
               tf.frecuencia::int,
               tf.intensidad_promedio::text AS intensidad,
               tf.score_compuesto::text AS score,
               COUNT(DISTINCT csm.mention_id)::int AS citation_count
        FROM tb_findings tf
        LEFT JOIN tb_finding_citations fc ON fc.finding_id = tf.id
        LEFT JOIN corpus_snapshot_mentions csm
          ON csm.mention_id = fc.mention_id
         AND csm.snapshot_id = $2::uuid
        WHERE tf.tb_analysis_id = $1::uuid
          AND lower(tf.polarity) = 'barrier'
        GROUP BY tf.id
        ORDER BY tf.score_compuesto DESC NULLS LAST, citation_count DESC, tf.finding_id
        LIMIT 12
      `,
      snapshotAnalysisParams
    ),
    pool.query<PublishedSignalOpportunity>(
      `
        SELECT opportunity.id::text AS id,
               opportunity.opportunity_id,
               opportunity.title,
               opportunity.decision,
               opportunity.why_now,
               opportunity.level,
               opportunity.source_mix,
               COALESCE((
                 SELECT array_agg(finding.finding_id ORDER BY link.position, finding.finding_id)
                 FROM tb_opportunity_findings link
                 INNER JOIN tb_findings finding ON finding.id = link.finding_id
                 WHERE link.opportunity_id = opportunity.id
                   AND finding.tb_analysis_id = opportunity.tb_analysis_id
               ), ARRAY[]::text[]) AS related_finding_ids,
               opportunity.evidence_summary,
               opportunity.what_to_do,
               opportunity.success_signal,
               opportunity.confidence,
               (
                 SELECT COUNT(DISTINCT snapshot_mention.mention_id)::int
                 FROM tb_opportunity_findings link
                 INNER JOIN tb_findings finding
                   ON finding.id = link.finding_id
                  AND finding.tb_analysis_id = opportunity.tb_analysis_id
                 INNER JOIN tb_finding_citations citation ON citation.finding_id = link.finding_id
                 INNER JOIN corpus_snapshot_mentions snapshot_mention
                   ON snapshot_mention.mention_id = citation.mention_id
                  AND snapshot_mention.snapshot_id = $2::uuid
                 WHERE link.opportunity_id = opportunity.id
               ) AS citation_count,
               opportunity.position::int
        FROM tb_strategic_opportunities opportunity
        WHERE opportunity.tb_analysis_id = $1::uuid
        ORDER BY opportunity.position, opportunity.created_at, opportunity.id
      `,
      snapshotAnalysisParams
    ),
    pool.query<PublishedSignalActionRow>(
      `
        SELECT action.action_id,
               action.target_team,
               action.kind,
               action.title,
               COALESCE((
                 SELECT array_agg(finding.finding_id ORDER BY link.position, finding.finding_id)
                 FROM tb_action_findings link
                 INNER JOIN tb_findings finding ON finding.id = link.finding_id
                 WHERE link.action_id = action.id
                   AND finding.tb_analysis_id = action.tb_analysis_id
               ), ARRAY[]::text[]) AS finding_ids,
               primary_finding.finding_id AS primary_finding_id,
               action.rationale,
               action.action_text,
               action.suggested_channel,
               action.suggested_format,
               action.success_signal,
               action.estimated_effort,
               action.estimated_impact,
               action.confidence,
               action.priority_rank::int,
               (
                 SELECT COUNT(DISTINCT snapshot_mention.mention_id)::int
                 FROM tb_action_findings link
                 INNER JOIN tb_findings finding
                   ON finding.id = link.finding_id
                  AND finding.tb_analysis_id = action.tb_analysis_id
                 INNER JOIN tb_finding_citations citation ON citation.finding_id = link.finding_id
                 INNER JOIN corpus_snapshot_mentions snapshot_mention
                   ON snapshot_mention.mention_id = citation.mention_id
                  AND snapshot_mention.snapshot_id = $2::uuid
                 WHERE link.action_id = action.id
               ) AS citation_count
        FROM tb_action_studio action
        LEFT JOIN tb_findings primary_finding
          ON primary_finding.id = action.primary_finding_id
         AND primary_finding.tb_analysis_id = action.tb_analysis_id
        WHERE action.tb_analysis_id = $1::uuid
        ORDER BY action.priority_rank, action.created_at, action.id
      `,
      snapshotAnalysisParams
    ),
    pool.query<{
      taxonomy_key: string;
      term_key: string;
      label: string;
      count: number;
      avg_score: string | null;
    }>(
      `
        SELECT tx.taxonomy_key,
               tt.term_key,
               tt.label,
               COUNT(DISTINCT rt.subject_id)::int AS count,
               avg(rt.score)::text AS avg_score
        FROM record_tags rt
        JOIN taxonomy_terms tt ON tt.id = rt.taxonomy_term_id
        JOIN taxonomies tx ON tx.id = tt.taxonomy_id
        JOIN corpus_snapshot_mentions csm
          ON csm.mention_id = rt.subject_id
         AND csm.snapshot_id = $2::uuid
        WHERE rt.tb_analysis_id = $1::uuid
          AND rt.subject_type = 'mention'
          AND rt.review_status <> 'rejected'
        GROUP BY tx.taxonomy_key, tt.term_key, tt.label
        ORDER BY count DESC, tx.taxonomy_key, tt.term_key
        LIMIT 100
      `,
      snapshotAnalysisParams
    ),
    pool.query<{
      feature_key: string;
      feature_value: string;
      value_type: string | null;
      count: number;
    }>(
      `
        SELECT rfv.feature_key,
               rfv.feature_value::text AS feature_value,
               rfv.value_type,
               COUNT(DISTINCT rfv.subject_id)::int AS count
        FROM record_feature_values rfv
        JOIN corpus_snapshot_mentions csm
          ON csm.mention_id = rfv.subject_id
         AND csm.snapshot_id = $2::uuid
        WHERE rfv.tb_analysis_id = $1::uuid
          AND rfv.subject_type = 'mention'
        GROUP BY rfv.feature_key, rfv.feature_value, rfv.value_type
        ORDER BY count DESC, rfv.feature_key, feature_value
        LIMIT 100
      `,
      snapshotAnalysisParams
    ),
    pool.query<{
      finding_citations: number;
      coded_mentions: number;
      tagged_mentions: number;
      featured_mentions: number;
    }>(
      `
        SELECT
          (
            SELECT COUNT(DISTINCT (fc.finding_id, fc.mention_id))::int
            FROM tb_finding_citations fc
            JOIN tb_findings tf ON tf.id = fc.finding_id
            JOIN corpus_snapshot_mentions csm
              ON csm.mention_id = fc.mention_id
             AND csm.snapshot_id = $2::uuid
            WHERE tf.tb_analysis_id = $1::uuid
          ) AS finding_citations,
          (
            SELECT COUNT(DISTINCT mc.mention_id)::int
            FROM tb_mention_codings mc
            JOIN corpus_snapshot_mentions csm
              ON csm.mention_id = mc.mention_id
             AND csm.snapshot_id = $2::uuid
            WHERE mc.tb_analysis_id = $1::uuid
          ) AS coded_mentions,
          (
            SELECT COUNT(DISTINCT rt.subject_id)::int
            FROM record_tags rt
            JOIN corpus_snapshot_mentions csm
              ON csm.mention_id = rt.subject_id
             AND csm.snapshot_id = $2::uuid
            WHERE rt.tb_analysis_id = $1::uuid
              AND rt.subject_type = 'mention'
              AND rt.review_status <> 'rejected'
          ) AS tagged_mentions,
          (
            SELECT COUNT(DISTINCT rfv.subject_id)::int
            FROM record_feature_values rfv
            JOIN corpus_snapshot_mentions csm
              ON csm.mention_id = rfv.subject_id
             AND csm.snapshot_id = $2::uuid
            WHERE rfv.tb_analysis_id = $1::uuid
              AND rfv.subject_type = 'mention'
          ) AS featured_mentions
      `,
      snapshotAnalysisParams
    )
  ]);
}

export async function readSignalReadiness(pool: Database, args: {
  analysisId: string; snapshotId: string; outputId?: string | null;
}) {
  await requireAnalysisCut(pool, args);
  const counts = await pool.query<{
    mentions: number;
    findings: number;
    findings_with_evidence: number;
    synthesized_opportunities: number;
    opportunities: number;
    opportunities_with_evidence: number;
    synthesized_actions: number;
    actions: number;
    actions_with_evidence: number;
    citations: number;
    citation_links: number;
    tags: number;
    tag_terms: number;
    features: number;
    feature_keys: number;
    analysis_artifacts: number;
    artifacts_with_evidence_groups: number;
    finding_artifacts: number;
    finding_artifacts_with_evidence: number;
    artifact_relations: number;
    structured_context_artifacts: number;
    structured_context_sources: number;
  }>(
    `
      SELECT
        (SELECT COUNT(*)::int FROM corpus_snapshot_mentions WHERE snapshot_id = $1::uuid) AS mentions,
        (SELECT COUNT(*)::int FROM tb_findings WHERE tb_analysis_id = $2::uuid) AS findings,
        (
          SELECT COUNT(DISTINCT finding.id)::int
          FROM tb_findings finding
          INNER JOIN tb_finding_citations citation ON citation.finding_id = finding.id
          INNER JOIN corpus_snapshot_mentions snapshot_mention
            ON snapshot_mention.snapshot_id = $1::uuid
           AND snapshot_mention.mention_id = citation.mention_id
          WHERE finding.tb_analysis_id = $2::uuid
        ) AS findings_with_evidence,
        (
          SELECT CASE
            WHEN jsonb_typeof(analysis.meta_json->'strategic_opportunities') = 'array'
              THEN jsonb_array_length(analysis.meta_json->'strategic_opportunities')
            ELSE 0
          END
          FROM tb_analyses analysis
          WHERE analysis.id = $2::uuid
        )::int AS synthesized_opportunities,
        (
          SELECT COUNT(*)::int
          FROM tb_strategic_opportunities
          WHERE tb_analysis_id = $2::uuid
        ) AS opportunities,
        (
          SELECT COUNT(DISTINCT opportunity.id)::int
          FROM tb_strategic_opportunities opportunity
          INNER JOIN tb_opportunity_findings link ON link.opportunity_id = opportunity.id
          INNER JOIN tb_findings finding
            ON finding.id = link.finding_id
           AND finding.tb_analysis_id = opportunity.tb_analysis_id
          INNER JOIN tb_finding_citations citation ON citation.finding_id = link.finding_id
          INNER JOIN corpus_snapshot_mentions snapshot_mention
            ON snapshot_mention.snapshot_id = $1::uuid
           AND snapshot_mention.mention_id = citation.mention_id
          WHERE opportunity.tb_analysis_id = $2::uuid
        ) AS opportunities_with_evidence,
        (
          SELECT CASE
            WHEN jsonb_typeof(analysis.meta_json->'action_studio') = 'array'
              THEN jsonb_array_length(analysis.meta_json->'action_studio')
            ELSE 0
          END
          FROM tb_analyses analysis
          WHERE analysis.id = $2::uuid
        )::int AS synthesized_actions,
        (
          SELECT COUNT(*)::int
          FROM tb_action_studio
          WHERE tb_analysis_id = $2::uuid
        ) AS actions,
        (
          SELECT COUNT(DISTINCT action.id)::int
          FROM tb_action_studio action
          INNER JOIN tb_action_findings link ON link.action_id = action.id
          INNER JOIN tb_findings finding
            ON finding.id = link.finding_id
           AND finding.tb_analysis_id = action.tb_analysis_id
          INNER JOIN tb_finding_citations citation ON citation.finding_id = link.finding_id
          INNER JOIN corpus_snapshot_mentions snapshot_mention
            ON snapshot_mention.snapshot_id = $1::uuid
           AND snapshot_mention.mention_id = citation.mention_id
          WHERE action.tb_analysis_id = $2::uuid
        ) AS actions_with_evidence,
        (
          SELECT COUNT(DISTINCT citation.mention_id)::int
          FROM tb_finding_citations citation
          INNER JOIN tb_findings finding ON finding.id = citation.finding_id
          INNER JOIN corpus_snapshot_mentions snapshot_mention
            ON snapshot_mention.snapshot_id = $1::uuid
           AND snapshot_mention.mention_id = citation.mention_id
          WHERE finding.tb_analysis_id = $2::uuid
        ) AS citations,
        (
          SELECT COUNT(*)::int
          FROM tb_finding_citations citation
          INNER JOIN tb_findings finding ON finding.id = citation.finding_id
          INNER JOIN corpus_snapshot_mentions snapshot_mention
            ON snapshot_mention.snapshot_id = $1::uuid
           AND snapshot_mention.mention_id = citation.mention_id
          WHERE finding.tb_analysis_id = $2::uuid
        ) AS citation_links,
        (
          SELECT COUNT(*)::int
          FROM record_tags tag
          INNER JOIN corpus_snapshot_mentions snapshot_mention
            ON snapshot_mention.snapshot_id = $1::uuid
           AND snapshot_mention.mention_id = tag.subject_id
          WHERE tag.tb_analysis_id = $2::uuid
            AND tag.subject_type = 'mention'
            AND COALESCE(tag.review_status, 'unreviewed') <> 'rejected'
        ) AS tags,
        (
          SELECT COUNT(DISTINCT tag.taxonomy_term_id)::int
          FROM record_tags tag
          INNER JOIN corpus_snapshot_mentions snapshot_mention
            ON snapshot_mention.snapshot_id = $1::uuid
           AND snapshot_mention.mention_id = tag.subject_id
          WHERE tag.tb_analysis_id = $2::uuid
            AND tag.subject_type = 'mention'
            AND COALESCE(tag.review_status, 'unreviewed') <> 'rejected'
        ) AS tag_terms,
        (
          SELECT COUNT(*)::int
          FROM record_feature_values feature
          INNER JOIN corpus_snapshot_mentions snapshot_mention
            ON snapshot_mention.snapshot_id = $1::uuid
           AND snapshot_mention.mention_id = feature.subject_id
          WHERE feature.tb_analysis_id = $2::uuid
            AND feature.subject_type = 'mention'
        ) AS features,
        (
          SELECT COUNT(DISTINCT feature.feature_key)::int
          FROM record_feature_values feature
          INNER JOIN corpus_snapshot_mentions snapshot_mention
            ON snapshot_mention.snapshot_id = $1::uuid
           AND snapshot_mention.mention_id = feature.subject_id
          WHERE feature.tb_analysis_id = $2::uuid
            AND feature.subject_type = 'mention'
        ) AS feature_keys,
        (
          SELECT COUNT(*)::int
          FROM analysis_artifacts artifact
          WHERE artifact.tb_analysis_id = $2::uuid
        ) AS analysis_artifacts,
        (
          SELECT COUNT(DISTINCT artifact.id)::int
          FROM analysis_artifacts artifact
          INNER JOIN analysis_evidence_groups evidence_group
            ON evidence_group.artifact_id = artifact.id
          WHERE artifact.tb_analysis_id = $2::uuid
        ) AS artifacts_with_evidence_groups,
        (
          SELECT COUNT(*)::int
          FROM analysis_artifacts artifact
          WHERE artifact.tb_analysis_id = $2::uuid
            AND artifact.artifact_type = 'finding'
        ) AS finding_artifacts,
        (
          SELECT COUNT(DISTINCT artifact.id)::int
          FROM analysis_artifacts artifact
          INNER JOIN analysis_evidence_groups evidence_group
            ON evidence_group.artifact_id = artifact.id
          INNER JOIN analysis_evidence_links evidence_link
            ON evidence_link.evidence_group_id = evidence_group.id
           AND evidence_link.source_type = 'mention'
          INNER JOIN corpus_snapshot_mentions snapshot_mention
            ON snapshot_mention.snapshot_id = $1::uuid
           AND snapshot_mention.mention_id = evidence_link.source_id
          WHERE artifact.tb_analysis_id = $2::uuid
            AND artifact.artifact_type = 'finding'
        ) AS finding_artifacts_with_evidence,
        (
          SELECT COUNT(*)::int
          FROM analysis_artifact_relations relation
          INNER JOIN analysis_artifacts artifact
            ON artifact.id = relation.source_artifact_id
          WHERE artifact.tb_analysis_id = $2::uuid
        ) AS artifact_relations,
        (
          SELECT COUNT(*)::int
          FROM analysis_artifacts artifact
          WHERE artifact.tb_analysis_id = $2::uuid
            AND artifact.artifact_type = 'analysis_context'
        ) AS structured_context_artifacts,
        (
          SELECT COUNT(*)::int
          FROM analysis_evidence_links evidence_link
          INNER JOIN analysis_evidence_groups evidence_group
            ON evidence_group.id = evidence_link.evidence_group_id
          INNER JOIN analysis_artifacts artifact
            ON artifact.id = evidence_group.artifact_id
          WHERE artifact.tb_analysis_id = $2::uuid
            AND artifact.artifact_type = 'analysis_context'
            AND evidence_link.source_type = 'data_asset'
        ) AS structured_context_sources
    `,
    [args.snapshotId, args.analysisId]
  );

  const refRows = args.outputId
    ? await pool.query<{ ref_key: string }>(
        `SELECT ref_key FROM dashboard_data_refs WHERE output_id = $1::uuid`,
        [args.outputId]
      )
    : { rows: [] as Array<{ ref_key: string }> };
  return { counts, refRows };
}

export type PublishedCorpusExplorerFilters = {
  q: string;
  platform: string;
  finding: string;
  lens: string;
  signalIntent: string;
  tag: string;
  feature: string;
  entity: string;
  evidenceRole: "" | "protagonist" | "support" | "counter";
  dateFrom: string;
  dateTo: string;
  sort: "relevance" | "newest" | "oldest";
  page: number;
  limit: number;
};

export type PublishedCorpusExplorerArgs = {
  corpusId: string;
  outputId: string;
  snapshotId: string;
  analysisId: string;
  filters: PublishedCorpusExplorerFilters;
};

type SqlParts = {
  cte: string;
  where: string;
  values: unknown[];
};

function buildSqlParts(args: PublishedCorpusExplorerArgs): SqlParts {
  const values: unknown[] = [args.snapshotId, args.analysisId];
  const conditions: string[] = [];
  const addValue = (value: unknown) => {
    values.push(value);
    return `$${values.length}`;
  };
  const { filters } = args;

  if (filters.q.trim()) {
    const param = addValue(`%${filters.q.trim()}%`);
    conditions.push(`(
      COALESCE(pm.text_clean, pm.text_raw, '') ILIKE ${param}
      OR COALESCE(pm.title, '') ILIKE ${param}
      OR COALESCE(pm.text_snippet, '') ILIKE ${param}
    )`);
  }
  if (filters.platform) {
    const param = addValue(filters.platform);
    conditions.push(`COALESCE(NULLIF(pm.resolved_platform, ''), NULLIF(pm.platform, ''), 'unknown') = ${param}`);
  }
  const findingConditions: string[] = [];
  if (filters.finding) {
    const param = addValue(filters.finding);
    findingConditions.push(`(f_filter.finding_id = ${param} OR f_filter.id::text = ${param})`);
  }
  if (filters.lens) {
    const param = addValue(filters.lens);
    findingConditions.push(`f_filter.layer = ${param}`);
  }
  if (filters.signalIntent) {
    const param = addValue(filters.signalIntent);
    findingConditions.push(`f_filter.polarity = ${param}`);
  }
  if (findingConditions.length > 0) {
    conditions.push(`EXISTS (
      SELECT 1
      FROM tb_mention_codings mc_filter
      JOIN tb_findings f_filter ON f_filter.id = mc_filter.finding_id AND f_filter.tb_analysis_id = mc_filter.tb_analysis_id
      WHERE mc_filter.tb_analysis_id = $2::uuid
        AND mc_filter.mention_id = pm.id
        AND ${findingConditions.join("\n        AND ")}
    )`);
  }
  if (filters.tag) {
    const param = addValue(filters.tag);
    conditions.push(`EXISTS (
      SELECT 1
      FROM record_tags rt_filter
      LEFT JOIN taxonomy_terms tt_filter ON tt_filter.id = rt_filter.taxonomy_term_id
      WHERE rt_filter.subject_type = 'mention'
        AND rt_filter.subject_id = pm.id
        AND rt_filter.tb_analysis_id = $2::uuid
        AND COALESCE(rt_filter.review_status, 'pending') <> 'rejected'
        AND (
          rt_filter.taxonomy_term_id::text = ${param}
          OR tt_filter.term_key = ${param}
          OR rt_filter.value = ${param}
        )
    )`);
  }
  if (filters.feature) {
    const param = addValue(filters.feature);
    conditions.push(`EXISTS (
      SELECT 1
      FROM record_feature_values rfv_filter
      WHERE rfv_filter.subject_type = 'mention'
        AND rfv_filter.subject_id = pm.id
        AND rfv_filter.tb_analysis_id = $2::uuid
        AND rfv_filter.feature_key = ${param}
    )`);
  }
  if (filters.entity) {
    const param = addValue(filters.entity);
    conditions.push(`EXISTS (
      SELECT 1
      FROM record_entity_links rel_filter
      WHERE rel_filter.subject_type = 'mention'
        AND rel_filter.subject_id = pm.id
        AND rel_filter.entity_id::text = ${param}
    )`);
  }
  if (filters.evidenceRole === "protagonist") {
    conditions.push(`EXISTS (
      SELECT 1
      FROM tb_finding_citations fc_filter
      JOIN tb_findings f_filter ON f_filter.id = fc_filter.finding_id
      WHERE f_filter.tb_analysis_id = $2::uuid
        AND fc_filter.mention_id = pm.id
        AND fc_filter.is_protagonist = true
    )`);
  } else if (filters.evidenceRole === "support") {
    conditions.push(`EXISTS (
      SELECT 1
      FROM tb_mention_codings mc_filter
      WHERE mc_filter.tb_analysis_id = $2::uuid
        AND mc_filter.mention_id = pm.id
    ) AND NOT EXISTS (
      SELECT 1
      FROM tb_finding_citations fc_filter
      JOIN tb_findings f_filter ON f_filter.id = fc_filter.finding_id
      WHERE f_filter.tb_analysis_id = $2::uuid
        AND fc_filter.mention_id = pm.id
        AND fc_filter.is_protagonist = true
    )`);
  } else if (filters.evidenceRole === "counter") {
    // T&B does not currently persist a governed counter-evidence role.
    conditions.push("FALSE");
  }
  if (filters.dateFrom) {
    const param = addValue(filters.dateFrom);
    conditions.push(`pm.published_at >= ${param}::timestamptz`);
  }
  if (filters.dateTo) {
    const param = addValue(filters.dateTo);
    conditions.push(`pm.published_at < (${param}::date + INTERVAL '1 day')`);
  }

  return {
    cte: `
      WITH explorer_scope AS (
        SELECT
          $1::uuid AS snapshot_id,
          $2::uuid AS analysis_id
      ),
      published_mentions AS (
        SELECT m.*
        FROM corpus_snapshot_mentions csm
        JOIN explorer_scope scope ON scope.snapshot_id = csm.snapshot_id
        JOIN mentions m ON m.id = csm.mention_id
      )
    `,
    where: conditions.length > 0 ? conditions.join(" AND ") : "TRUE",
    values
  };
}

export async function readPublishedExplorer(pool: Database, args: PublishedCorpusExplorerArgs) {
  await requireAnalysisCut(pool, args);
  const sql = buildSqlParts(args);
  const limitParam = `$${sql.values.length + 1}`;
  const offsetParam = `$${sql.values.length + 2}`;
  const rowValues = [
    ...sql.values,
    args.filters.limit,
    (args.filters.page - 1) * args.filters.limit
  ];
  const orderBy = args.filters.sort === "oldest"
    ? "fm.published_at ASC"
    : args.filters.sort === "newest"
      ? "fm.published_at DESC"
      : "COALESCE(primary_finding.intensity_score, 0) DESC, fm.published_at DESC";

  return Promise.all([
    pool.query<{ total: number }>(
      `
        ${sql.cte}
        SELECT COUNT(*)::int AS total
        FROM published_mentions pm
        WHERE ${sql.where}
      `,
      sql.values
    ),
    pool.query<{ protagonist_count: number; finding_count: number; channel_count: number }>(
      `
        ${sql.cte}
        SELECT
          COUNT(DISTINCT pm.id) FILTER (
            WHERE EXISTS (
              SELECT 1
              FROM tb_finding_citations fc_summary
              JOIN tb_findings f_summary ON f_summary.id = fc_summary.finding_id
              WHERE f_summary.tb_analysis_id = $2::uuid
                AND fc_summary.mention_id = pm.id
                AND fc_summary.is_protagonist = true
            )
          )::int AS protagonist_count,
          COUNT(DISTINCT f_summary.finding_id)::int AS finding_count,
          COUNT(DISTINCT COALESCE(NULLIF(pm.resolved_platform, ''), NULLIF(pm.platform, ''), 'unknown'))::int AS channel_count
        FROM published_mentions pm
        LEFT JOIN tb_mention_codings mc_summary
          ON mc_summary.mention_id = pm.id
          AND mc_summary.tb_analysis_id = $2::uuid
        LEFT JOIN tb_findings f_summary ON f_summary.id = mc_summary.finding_id AND f_summary.tb_analysis_id = mc_summary.tb_analysis_id
        WHERE ${sql.where}
      `,
      sql.values
    ),
    pool.query(
      `
        ${sql.cte},
        filtered_mentions AS (
          SELECT pm.*
          FROM published_mentions pm
          WHERE ${sql.where}
        )
        SELECT
          fm.id AS "mentionId",
          'published_snapshot'::text AS "corpusScope",
          COALESCE(fm.text_clean, fm.text_raw, fm.text_snippet, '') AS text,
          fm.text_snippet AS "textSnippet",
          COALESCE(NULLIF(fm.resolved_platform, ''), NULLIF(fm.platform, ''), 'unknown') AS platform,
          fm.published_at::text AS "publishedAt",
          fm.sentiment_source AS "sentimentSource",
          fm.url,
          fm.content_type AS "contentType",
          fm.language,
          fm.country,
          primary_finding.finding_id AS "findingId",
          primary_finding.finding_name AS "findingName",
          primary_finding.layer AS "lensSlug",
          primary_finding.polarity AS "signalIntent",
          primary_finding.movilidad AS mobility,
          primary_finding.intensity_score AS "intensityScore",
          COALESCE(primary_finding.is_protagonist, false) AS "isProtagonist",
          CASE
            WHEN COALESCE(primary_finding.is_protagonist, false) THEN 'protagonist'
            WHEN primary_finding.finding_uuid IS NOT NULL THEN 'support'
            ELSE NULL
          END AS "evidenceRole",
          COALESCE(all_findings.items, '[]'::jsonb) AS findings,
          COALESCE(governed_tags.items, '[]'::jsonb) AS tags,
          COALESCE(governed_features.items, '[]'::jsonb) AS features,
          COALESCE(governed_entities.items, '[]'::jsonb) AS entities
        FROM filtered_mentions fm
        LEFT JOIN LATERAL (
          SELECT
            f.id AS finding_uuid,
            f.finding_id,
            f.nombre_comercial AS finding_name,
            f.layer,
            f.polarity,
            f.movilidad,
            mc.intensity_score,
            EXISTS (
              SELECT 1
              FROM tb_finding_citations fc
              WHERE fc.finding_id = f.id
                AND fc.mention_id = fm.id
                AND fc.is_protagonist = true
            ) AS is_protagonist
          FROM tb_mention_codings mc
          JOIN tb_findings f ON f.id = mc.finding_id AND f.tb_analysis_id = mc.tb_analysis_id
          WHERE mc.tb_analysis_id = $2::uuid
            AND mc.mention_id = fm.id
          ORDER BY
            EXISTS (
              SELECT 1
              FROM tb_finding_citations fc
              WHERE fc.finding_id = f.id
                AND fc.mention_id = fm.id
                AND fc.is_protagonist = true
            ) DESC,
            mc.intensity_score DESC NULLS LAST,
            f.finding_id
          LIMIT 1
        ) primary_finding ON true
        LEFT JOIN LATERAL (
          SELECT jsonb_agg(
            jsonb_build_object(
              'id', f.id,
              'findingId', f.finding_id,
              'name', f.nombre_comercial,
              'layer', f.layer,
              'polarity', f.polarity,
              'mobility', f.movilidad,
              'intensityScore', mc.intensity_score,
              'ambiguous', mc.ambiguous
            ) ORDER BY mc.intensity_score DESC NULLS LAST, f.finding_id
          ) AS items
          FROM tb_mention_codings mc
          JOIN tb_findings f ON f.id = mc.finding_id AND f.tb_analysis_id = mc.tb_analysis_id
          WHERE mc.tb_analysis_id = $2::uuid
            AND mc.mention_id = fm.id
        ) all_findings ON true
        LEFT JOIN LATERAL (
          SELECT jsonb_agg(
            jsonb_build_object(
              'taxonomyKey', tx.taxonomy_key,
              'termId', tt.id,
              'termKey', tt.term_key,
              'label', COALESCE(tt.label, rt.value),
              'value', rt.value,
              'score', rt.score,
              'confidence', rt.confidence,
              'reviewStatus', rt.review_status
            ) ORDER BY tx.taxonomy_key, tt.term_key, rt.value
          ) AS items
          FROM record_tags rt
          LEFT JOIN taxonomy_terms tt ON tt.id = rt.taxonomy_term_id
          LEFT JOIN taxonomies tx ON tx.id = tt.taxonomy_id
          WHERE rt.subject_type = 'mention'
            AND rt.subject_id = fm.id
            AND rt.tb_analysis_id = $2::uuid
            AND COALESCE(rt.review_status, 'pending') <> 'rejected'
        ) governed_tags ON true
        LEFT JOIN LATERAL (
          SELECT jsonb_agg(
            jsonb_build_object(
              'key', rfv.feature_key,
              'value', rfv.feature_value,
              'valueType', rfv.value_type,
              'confidence', rfv.confidence
            ) ORDER BY rfv.feature_key
          ) AS items
          FROM record_feature_values rfv
          WHERE rfv.subject_type = 'mention'
            AND rfv.subject_id = fm.id
            AND rfv.tb_analysis_id = $2::uuid
        ) governed_features ON true
        LEFT JOIN LATERAL (
          SELECT jsonb_agg(
            jsonb_build_object(
              'id', ie.id,
              'type', ie.entity_type,
              'name', ie.canonical_name,
              'relationType', rel.relation_type,
              'confidence', rel.confidence
            ) ORDER BY ie.entity_type, ie.canonical_name
          ) AS items
          FROM record_entity_links rel
          JOIN intelligence_entities ie ON ie.id = rel.entity_id
          WHERE rel.subject_type = 'mention'
            AND rel.subject_id = fm.id
        ) governed_entities ON true
        ORDER BY ${orderBy}, fm.id
        LIMIT ${limitParam} OFFSET ${offsetParam}
      `,
      rowValues
    ),
    pool.query<{ platform: string; count: number }>(
      `
        ${sql.cte}
        SELECT
          COALESCE(NULLIF(pm.resolved_platform, ''), NULLIF(pm.platform, ''), 'unknown') AS platform,
          COUNT(*)::int AS count
        FROM published_mentions pm
        WHERE ${sql.where}
        GROUP BY 1
        ORDER BY count DESC, platform
        LIMIT 40
      `,
      sql.values
    ),
    pool.query<{ finding_id: string; finding_name: string; count: number }>(
      `
        ${sql.cte}
        SELECT f.finding_id, max(f.nombre_comercial) AS finding_name, COUNT(DISTINCT pm.id)::int AS count
        FROM published_mentions pm
        JOIN tb_mention_codings mc ON mc.mention_id = pm.id AND mc.tb_analysis_id = $2::uuid
        JOIN tb_findings f ON f.id = mc.finding_id AND f.tb_analysis_id = mc.tb_analysis_id
        WHERE ${sql.where}
        GROUP BY f.finding_id
        ORDER BY count DESC, f.finding_id
        LIMIT 160
      `,
      sql.values
    ),
    pool.query<{ lens_slug: string; signal_intent: string; count: number }>(
      `
        ${sql.cte}
        SELECT
          COALESCE(NULLIF(f.layer, ''), 'unmapped') AS lens_slug,
          COALESCE(NULLIF(f.polarity, ''), 'unmapped') AS signal_intent,
          COUNT(DISTINCT pm.id)::int AS count
        FROM published_mentions pm
        JOIN tb_mention_codings mc
          ON mc.mention_id = pm.id
          AND mc.tb_analysis_id = $2::uuid
        JOIN tb_findings f ON f.id = mc.finding_id AND f.tb_analysis_id = mc.tb_analysis_id
        WHERE ${sql.where}
        GROUP BY 1, 2
        ORDER BY count DESC, lens_slug, signal_intent
        LIMIT 80
      `,
      sql.values
    ),
    pool.query<{ id: string; taxonomy_key: string; term_key: string; label: string; count: number }>(
      `
        ${sql.cte}
        SELECT
          COALESCE(tt.id::text, rt.value) AS id,
          COALESCE(tx.taxonomy_key, 'uncatalogued') AS taxonomy_key,
          COALESCE(tt.term_key, rt.value) AS term_key,
          COALESCE(tt.label, rt.value) AS label,
          COUNT(DISTINCT pm.id)::int AS count
        FROM published_mentions pm
        JOIN record_tags rt
          ON rt.subject_type = 'mention'
          AND rt.subject_id = pm.id
          AND rt.tb_analysis_id = $2::uuid
          AND COALESCE(rt.review_status, 'pending') <> 'rejected'
        LEFT JOIN taxonomy_terms tt ON tt.id = rt.taxonomy_term_id
        LEFT JOIN taxonomies tx ON tx.id = tt.taxonomy_id
        WHERE ${sql.where}
        GROUP BY 1, 2, 3, 4
        ORDER BY count DESC, label
        LIMIT 160
      `,
      sql.values
    ),
    pool.query<{ feature_key: string; count: number }>(
      `
        ${sql.cte}
        SELECT rfv.feature_key, COUNT(DISTINCT pm.id)::int AS count
        FROM published_mentions pm
        JOIN record_feature_values rfv
          ON rfv.subject_type = 'mention'
          AND rfv.subject_id = pm.id
          AND rfv.tb_analysis_id = $2::uuid
        WHERE ${sql.where}
        GROUP BY rfv.feature_key
        ORDER BY count DESC, rfv.feature_key
        LIMIT 120
      `,
      sql.values
    ),
    pool.query<{ entity_id: string; entity_label: string; entity_type: string; count: number }>(
      `
        ${sql.cte}
        SELECT
          ie.id::text AS entity_id,
          ie.canonical_name AS entity_label,
          ie.entity_type,
          COUNT(DISTINCT pm.id)::int AS count
        FROM published_mentions pm
        JOIN record_entity_links rel ON rel.subject_type = 'mention' AND rel.subject_id = pm.id
        JOIN intelligence_entities ie ON ie.id = rel.entity_id
        WHERE ${sql.where}
        GROUP BY 1, 2, 3
        ORDER BY count DESC, entity_label
        LIMIT 120
      `,
      sql.values
    )
  ]);
}
