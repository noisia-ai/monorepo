import type { Pool } from "pg";

type Reader = Pick<Pool, "query">;
type Publication = {
  id: string;
  studyCorpusId: string;
};

export type ComposerRow = {
  canonical_signal_id: string;
  methodology_slug: string;
  signal_type: string;
  semantic_key?: string | null;
  canonical_title: string;
  signal_status: string;
  dimensions: Record<string, unknown>;
  observation_id: string | null;
  frequency: number | null;
  share_pct: string | null;
  intensity: string | null;
  sentiment: string | null;
  composite_score: string | null;
  confidence: string | null;
  delta_vs_previous: string | null;
  evidence_count: number;
  evidence_examples?: unknown;
};

const SIGNAL_PULSE_COMPOSER_BLOCKERS = [
  "source_presence",
  "signal_min_evidence",
  "chart_data_available",
  "move_has_signal",
  "cost_within_budget",
  "no_invented_numbers"
];

export function reusableComposerEngineAnalysisSql(alias = "live_ea") {
  return `(
    (
      ${alias}.methodology_slug = 'signal-pulse'
      AND ${alias}.status IN ('needs_review', 'approved')
      AND (
        SELECT COUNT(DISTINCT gate->>'id')::int
        FROM jsonb_array_elements(COALESCE(${alias}.meta_json->'quality_gates', '[]'::jsonb)) gate
        WHERE gate->>'id' = ANY(ARRAY[${SIGNAL_PULSE_COMPOSER_BLOCKERS.map((gate) => `'${gate}'`).join(", ")}])
          AND gate->>'passed' = 'true'
      ) = ${SIGNAL_PULSE_COMPOSER_BLOCKERS.length}
    )
    OR (
      ${alias}.methodology_slug <> 'signal-pulse'
      AND CASE
        WHEN COALESCE(${alias}.meta_json->'retrieval'->>'retrieved_units', '') ~ '^[0-9]+$'
        THEN (${alias}.meta_json->'retrieval'->>'retrieved_units')::int
        ELSE 0
      END > 0
      AND ${alias}.meta_json->'engine_coding'->>'provider' = 'anthropic'
      AND COALESCE((${alias}.meta_json->'engine_coding'->>'fixture')::boolean, true) = false
    )
  )`;
}

export type HistoryRow = {
  canonical_signal_id: string;
  canonical_title: string;
  signal_type: string;
  signal_status: string;
  first_seen_at: string | null;
  last_seen_at: string | null;
  observation_id: string;
  window_start: string | null;
  window_end: string | null;
  frequency: number;
  intensity: string | null;
  sentiment: string | null;
  composite_score: string | null;
  confidence: string | null;
  rank: number | null;
  delta_vs_previous: string | null;
  evidence_count: number;
  evidence_quote: string | null;
};

// Apply the ownership boundary before ranking, and again when expanding history.
// A link to another corpus, observation or mention is never itself a grant.
const publicationScope = `authorized AS (
  SELECT sc.id, sc.base_corpus_id, sc.brand_id, sc.theme_id,
    (po.brand_id IS NULL AND po.theme_id IS NULL) AS unowned, COALESCE(b.organization_id, t.organization_id) AS organization_id
  FROM published_outputs po
  JOIN study_corpora sc ON sc.id = po.study_corpus_id
  LEFT JOIN brands b ON b.id = sc.brand_id
  LEFT JOIN themes t ON t.id = sc.theme_id
  WHERE po.id = $1 AND sc.id = $2 AND po.status = 'published' AND po.archived_at IS NULL
    AND ((po.brand_id IS NULL AND po.theme_id IS NULL)
      OR (po.brand_id IS NOT DISTINCT FROM sc.brand_id AND po.theme_id IS NOT DISTINCT FROM sc.theme_id))
), allowed_corpora AS (
  SELECT sc.id, a.organization_id, a.brand_id, a.theme_id
  FROM study_corpora sc JOIN authorized a
    ON sc.brand_id IS NOT DISTINCT FROM a.brand_id
   AND sc.theme_id IS NOT DISTINCT FROM a.theme_id
   AND (NOT a.unowned OR sc.id = a.id OR sc.id = a.base_corpus_id)
), visible_observations AS (
  SELECT so.* FROM signal_observations so
  JOIN allowed_corpora c ON c.id = so.study_corpus_id
  JOIN canonical_signals cs ON cs.id = so.canonical_signal_id
    AND (cs.brand_id IS NULL OR cs.brand_id = c.brand_id)
    AND (cs.theme_id IS NULL OR cs.theme_id = c.theme_id)
    AND (cs.organization_id IS NULL OR cs.organization_id = c.organization_id)
    AND (cs.study_corpus_id IS NULL OR cs.study_corpus_id IN (SELECT id FROM allowed_corpora))
  WHERE so.published_output_id IS NULL OR EXISTS (
    SELECT 1 FROM published_outputs po
    WHERE po.id = so.published_output_id AND po.study_corpus_id = so.study_corpus_id
      AND ((po.brand_id IS NULL AND po.theme_id IS NULL)
        OR (po.brand_id IS NOT DISTINCT FROM c.brand_id AND po.theme_id IS NOT DISTINCT FROM c.theme_id))
  )
), visible_evidence AS (
  SELECT e.* FROM signal_observation_evidence e
  JOIN visible_observations so ON so.id = e.signal_observation_id
  WHERE e.mention_id IS NULL OR EXISTS (
    SELECT 1 FROM mentions m JOIN allowed_corpora c ON c.id = m.study_corpus_id WHERE m.id = e.mention_id
  )
)`;

export function readComposerCandidates(pool: Reader, output: Publication, dateFrom: string, dateTo: string) {
  const params: unknown[] = [output.id, output.studyCorpusId];
  const observationClauses: string[] = ["1 = 1"];
  if (dateFrom) {
    params.push(dateFrom);
    observationClauses.push(`COALESCE(so.window_end, so.window_start) >= $${params.length}::date`);
  }
  if (dateTo) {
    params.push(dateTo);
    observationClauses.push(`COALESCE(so.window_start, so.window_end) <= $${params.length}::date`);
  }

  return pool.query<ComposerRow>(
    `
      WITH ${publicationScope}, latest_observation AS (
        SELECT DISTINCT ON (so.canonical_signal_id)
          so.*
        FROM visible_observations so
        LEFT JOIN published_outputs po ON po.id = so.published_output_id
        WHERE ${observationClauses.join(" AND ")}
          AND (
            so.engine_analysis_id IS NULL
            OR EXISTS (
              SELECT 1
            FROM engine_analyses live_ea
            WHERE live_ea.id = so.engine_analysis_id AND live_ea.study_corpus_id = so.study_corpus_id
              AND ${reusableComposerEngineAnalysisSql("live_ea")}
            )
          )
          AND (
            so.published_output_id IS NULL
            OR (po.status = 'published' AND po.archived_at IS NULL)
          )
        ORDER BY so.canonical_signal_id, so.window_end DESC NULLS LAST, so.created_at DESC
      ),
      evidence_counts AS (
        SELECT signal_observation_id, COUNT(*)::int AS evidence_count
        FROM visible_evidence
        GROUP BY signal_observation_id
      )
      SELECT
        cs.id::text AS canonical_signal_id,
        cs.methodology_slug,
        cs.signal_type,
        cs.semantic_key,
        cs.canonical_title,
        cs.status AS signal_status,
        cs.dimensions,
        lo.id::text AS observation_id,
        lo.frequency,
        lo.share_pct::text,
        lo.intensity::text,
        lo.sentiment::text,
        lo.composite_score::text,
        lo.confidence,
        lo.delta_vs_previous::text,
        COALESCE(ec.evidence_count, 0)::int AS evidence_count,
        COALESCE(ex.evidence_examples, '[]'::jsonb) AS evidence_examples
      FROM canonical_signals cs
      LEFT JOIN latest_observation lo ON lo.canonical_signal_id = cs.id
      LEFT JOIN evidence_counts ec ON ec.signal_observation_id = lo.id
      LEFT JOIN LATERAL (
        SELECT jsonb_agg(
          jsonb_build_object(
            'observation_id', e.signal_observation_id::text,
            'mention_id', e.mention_id::text,
            'source_id', e.source_id::text,
            'quote', COALESCE(e.quote, m.text_snippet, m.text_clean),
            'platform', COALESCE(m.resolved_platform, m.platform),
            'published_at', m.published_at::text,
            'evidence_role', e.evidence_role,
            'is_protagonist', e.is_protagonist
          )
          ORDER BY e.is_protagonist DESC, e.position ASC, e.created_at ASC
        ) AS evidence_examples
        FROM (
          SELECT *
          FROM visible_evidence
          WHERE signal_observation_id = lo.id
          ORDER BY is_protagonist DESC, position ASC, created_at ASC
          LIMIT 3
        ) e
        LEFT JOIN mentions m ON m.id = e.mention_id
      ) ex ON lo.id IS NOT NULL
      WHERE cs.status <> 'archived'
        AND lo.id IS NOT NULL
      ORDER BY COALESCE(lo.composite_score, 0) DESC, COALESCE(lo.frequency, 0) DESC
      LIMIT 160
    `,
    params
  );
}

export function saveComposerDraft(pool: Reader, output: Publication, savedSelection: unknown, draft: unknown, notes: string | null, userId: string) {
  return pool.query<{ id: string; updated_at: string }>(
    `
      INSERT INTO signal_composer_edits (
        output_id, study_corpus_id, status, selection, draft,
        notes, created_by_user_id, updated_by_user_id
      )
      SELECT id, study_corpus_id, 'draft', $3::jsonb, $4::jsonb, $5, $6::uuid, $6::uuid
      FROM published_outputs WHERE id = $1 AND study_corpus_id = $2 AND status = 'published' AND archived_at IS NULL
      ON CONFLICT (output_id)
      DO UPDATE SET
        study_corpus_id = EXCLUDED.study_corpus_id,
        status = 'draft',
        selection = EXCLUDED.selection,
        draft = EXCLUDED.draft,
        notes = EXCLUDED.notes,
        updated_by_user_id = EXCLUDED.updated_by_user_id,
        updated_at = NOW()
      RETURNING id::text, updated_at::text
    `,
    [
      output.id,
      output.studyCorpusId,
      JSON.stringify(savedSelection),
      JSON.stringify(draft),
      notes,
      userId
    ]
  );
}

export function readComposerEditorial(pool: Reader, outputId: string, corpusId: string) {
  return pool.query<{
      id: string;
      status: string;
      selection: Record<string, unknown>;
      draft: Record<string, unknown>;
      notes: string | null;
      updated_at: string;
    }>(
      `
        SELECT
          id::text,
          status,
          selection,
          draft,
          notes,
          updated_at::text
        FROM signal_composer_edits
        WHERE output_id = $1 AND study_corpus_id = $2
          AND EXISTS (SELECT 1 FROM published_outputs WHERE id = $1 AND study_corpus_id = $2
            AND status = 'published' AND archived_at IS NULL)
        LIMIT 1
      `,
      [outputId, corpusId]
    );
}

export function readComposerEngines(pool: Reader, studyCorpusId: string, slugs: string[]) {
  return pool.query<{
      id: string;
      methodology_slug: string;
      status: string;
      current_step: string | null;
      failure_reason: string | null;
      retrieved_units: number | null;
      coding_provider: string | null;
      coding_fixture: boolean | null;
      meta_json: unknown;
    }>(
      `
        SELECT DISTINCT ON (methodology_slug)
          id::text,
          methodology_slug,
          status,
          current_step,
          failure_reason,
          CASE
            WHEN COALESCE(meta_json->'retrieval'->>'retrieved_units', '') ~ '^[0-9]+$'
            THEN (meta_json->'retrieval'->>'retrieved_units')::int
            ELSE 0
          END AS retrieved_units,
          meta_json->'engine_coding'->>'provider' AS coding_provider,
          CASE
            WHEN meta_json->'engine_coding' ? 'fixture'
            THEN (meta_json->'engine_coding'->>'fixture')::boolean
            ELSE NULL
          END AS coding_fixture,
          meta_json
        FROM engine_analyses
        WHERE study_corpus_id = $1
          AND methodology_slug = ANY($2::text[])
        ORDER BY methodology_slug, created_at DESC
      `,
      [studyCorpusId, slugs]
    );
}

export function readComposerCoverage(pool: Reader, studyCorpusId: string) {
  return Promise.all([
      pool.query<{
        id: string;
        name: string | null;
        entity_kind: string | null;
        is_category_baseline: boolean | null;
        included_count: number | null;
      }>(
        `
          SELECT
            ce.id::text,
            ce.name,
            ce.entity_kind,
            ce.is_category_baseline,
            COALESCE(SUM(CASE WHEN ib.status = 'completed' THEN ib.included_count ELSE 0 END), 0)::int AS included_count
          FROM corpus_entities ce
          LEFT JOIN import_batches ib ON ib.corpus_entity_id = ce.id AND ib.study_corpus_id = ce.study_corpus_id
          WHERE ce.study_corpus_id = $1
            AND ce.status <> 'archived'
          GROUP BY ce.id, ce.name, ce.entity_kind, ce.is_category_baseline
        `,
        [studyCorpusId]
      ),
      pool.query<{
        query_pack_id: string | null;
        corpus_entity_id: string | null;
        entity_kind: string | null;
        entity_label: string | null;
        mention_type: string | null;
        included_count: number | null;
        status: string | null;
      }>(
        `
          SELECT
            query_pack_id::text,
            corpus_entity_id::text,
            entity_kind,
            entity_label,
            mention_type,
            included_count,
            status
          FROM import_batches
          WHERE study_corpus_id = $1
        `,
        [studyCorpusId]
      ),
      pool.query<{
        id: string;
        lens_slug: string | null;
        signal_intent: string | null;
        scope: string | null;
        status: string | null;
        mentions_returned: number | null;
        linked_mention_count: number | null;
        direct_mention_count: number | null;
        shared_mention_count: number | null;
      }>(
        `
          SELECT
            qp.id::text,
            qp.lens_slug,
            qp.signal_intent,
            qp.scope,
            qp.status,
            qp.mentions_returned,
            COUNT(DISTINCT mqs.mention_id) FILTER (WHERE mn.inclusion_status = 'included')::int AS linked_mention_count,
            COUNT(DISTINCT mqs.mention_id) FILTER (WHERE mqs.match_reason = 'csv_import_batch' AND mn.inclusion_status = 'included')::int AS direct_mention_count,
            COUNT(DISTINCT mqs.mention_id) FILTER (WHERE COALESCE(mqs.match_reason, '') <> 'csv_import_batch' AND mn.inclusion_status = 'included')::int AS shared_mention_count
          FROM query_packs qp
          LEFT JOIN mention_query_sources mqs ON mqs.query_pack_id = qp.id
          LEFT JOIN mentions mn ON mn.id = mqs.mention_id AND mn.study_corpus_id = qp.study_corpus_id
          WHERE qp.study_corpus_id = $1
          GROUP BY qp.id, qp.lens_slug, qp.signal_intent, qp.scope, qp.status, qp.mentions_returned
        `,
        [studyCorpusId]
      )
    ]);
}

export function readSignalHistory(pool: Reader, output: Publication, filter: {
  signalType: string;
  methodology: string;
  dateFrom: string;
  dateTo: string;
  limit: number;
}) {
  const params: unknown[] = [output.id, output.studyCorpusId];
  const filterClauses: string[] = [];
  if (filter.signalType) {
    params.push(filter.signalType);
    filterClauses.push(`cs.signal_type = $${params.length}`);
  }
  if (filter.methodology) {
    params.push(filter.methodology);
    filterClauses.push(`cs.methodology_slug = $${params.length}`);
  }
  if (filter.dateFrom) {
    params.push(filter.dateFrom);
    filterClauses.push(`COALESCE(so.window_end, so.window_start) >= $${params.length}::date`);
  }
  if (filter.dateTo) {
    params.push(filter.dateTo);
    filterClauses.push(`COALESCE(so.window_start, so.window_end) <= $${params.length}::date`);
  }
  params.push(filter.limit);
  const limitParam = params.length;

  return pool.query<HistoryRow>(
      `
        WITH ${publicationScope}, ranked_signals AS (
          SELECT
            cs.id,
            max(so.window_end) AS latest_window,
            max(so.frequency) AS latest_frequency
          FROM canonical_signals cs
          JOIN visible_observations so ON so.canonical_signal_id = cs.id
          LEFT JOIN published_outputs po ON po.id = so.published_output_id
          WHERE (
              so.published_output_id IS NULL
              OR (po.status = 'published' AND po.archived_at IS NULL)
            )
            ${filterClauses.length > 0 ? `AND ${filterClauses.join(" AND ")}` : ""}
          GROUP BY cs.id
          ORDER BY latest_window DESC NULLS LAST, latest_frequency DESC NULLS LAST
          LIMIT $${limitParam}
        ),
        evidence_counts AS (
          SELECT signal_observation_id, COUNT(*)::int AS evidence_count
          FROM visible_evidence
          GROUP BY signal_observation_id
        ),
        evidence_samples AS (
          SELECT DISTINCT ON (signal_observation_id)
            signal_observation_id,
            quote
          FROM visible_evidence
          WHERE COALESCE(quote, '') <> ''
          ORDER BY signal_observation_id, is_protagonist DESC, position ASC
        )
        SELECT
          cs.id::text AS canonical_signal_id,
          cs.canonical_title,
          cs.signal_type,
          cs.status AS signal_status,
          cs.first_seen_at::text,
          cs.last_seen_at::text,
          so.id::text AS observation_id,
          so.window_start::text,
          so.window_end::text,
          so.frequency,
          so.intensity::text,
          so.sentiment::text,
          so.composite_score::text,
          so.confidence,
          so.rank,
          so.delta_vs_previous::text,
          COALESCE(ec.evidence_count, 0)::int AS evidence_count,
          es.quote AS evidence_quote
        FROM ranked_signals rs
        JOIN canonical_signals cs ON cs.id = rs.id
        JOIN visible_observations so ON so.canonical_signal_id = cs.id
        LEFT JOIN published_outputs po ON po.id = so.published_output_id
        LEFT JOIN evidence_counts ec ON ec.signal_observation_id = so.id
        LEFT JOIN evidence_samples es ON es.signal_observation_id = so.id
        WHERE (
            so.published_output_id IS NULL
            OR (po.status = 'published' AND po.archived_at IS NULL)
          )
          ${filterClauses.length > 0 ? `AND ${filterClauses.join(" AND ")}` : ""}
        ORDER BY cs.canonical_title ASC, so.window_start ASC NULLS LAST, so.created_at ASC
      `,
      params
    );
}
