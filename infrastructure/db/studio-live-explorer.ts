import type { Pool } from "pg";

type Database = Pick<Pool, "query">;

export type CorpusExplorerFilters = {
  q: string;
  platform: string;
  finding: string;
  lens: string;
  signalIntent: string;
  entity: string;
  signal: string;
  evidenceRole: string;
  dateFrom: string;
  dateTo: string;
  sort: "relevance" | "newest" | "oldest";
  page: number;
  limit: number;
};

export type CorpusExplorerSql = {
  baseSql: string;
  whereSql: string;
  orderBy: string;
  values: unknown[];
  countValues: unknown[];
  limitParam: number;
  offsetParam: number;
};

export function buildCorpusExplorerSql(args: {
  scopedCorpusIds: string[];
  filters: CorpusExplorerFilters;
}): CorpusExplorerSql {
  const offset = (args.filters.page - 1) * args.filters.limit;
  const clauses = ["m.study_corpus_id = ANY($1::uuid[])", "m.inclusion_status <> 'excluded'"];
  const values: unknown[] = [args.scopedCorpusIds];
  let searchParamIndex: number | null = null;

  if (args.filters.q.trim()) {
    values.push(`%${args.filters.q.trim()}%`);
    searchParamIndex = values.length;
    clauses.push(`(
      m.text_clean ILIKE $${searchParamIndex}
      OR m.text_snippet ILIKE $${searchParamIndex}
      OR m.platform ILIKE $${searchParamIndex}
      OR m.source_file_name ILIKE $${searchParamIndex}
      OR m.batch_entity_label ILIKE $${searchParamIndex}
      OR f.finding_id ILIKE $${searchParamIndex}
      OR f.nombre_comercial ILIKE $${searchParamIndex}
      OR cs.canonical_title ILIKE $${searchParamIndex}
    )`);
  }
  if (args.filters.platform) {
    values.push(args.filters.platform);
    clauses.push(`m.resolved_platform = $${values.length}`);
  }
  if (args.filters.finding) {
    values.push(args.filters.finding);
    clauses.push(`f.finding_id = $${values.length}`);
  }
  if (args.filters.lens) {
    values.push(args.filters.lens);
    clauses.push(`mqs.lens_slug = $${values.length}`);
  }
  if (args.filters.signalIntent) {
    values.push(args.filters.signalIntent);
    clauses.push(`mqs.signal_intent = $${values.length}`);
  }
  if (args.filters.entity) {
    values.push(args.filters.entity);
    clauses.push(`(
      mqs.entity_id = $${values.length}
      OR mqs.corpus_entity_id::text = $${values.length}
      OR m.batch_entity_label = $${values.length}
      OR m.entity_label_from_batch = $${values.length}
    )`);
  }
  if (args.filters.signal) {
    values.push(args.filters.signal);
    clauses.push(`cs.id::text = $${values.length}`);
  }
  if (args.filters.evidenceRole) {
    values.push(args.filters.evidenceRole);
    clauses.push(`soe.evidence_role = $${values.length}`);
  }
  if (args.filters.dateFrom) {
    values.push(args.filters.dateFrom);
    clauses.push(`m.published_at >= $${values.length}::date`);
  }
  if (args.filters.dateTo) {
    values.push(args.filters.dateTo);
    clauses.push(`m.published_at < ($${values.length}::date + interval '1 day')`);
  }

  const orderBy = args.filters.sort === "oldest"
    ? "m.published_at ASC NULLS LAST"
    : args.filters.sort === "newest"
      ? "m.published_at DESC NULLS LAST"
      : searchParamIndex
        ? `CASE
             WHEN max(f.finding_id) ILIKE $${searchParamIndex} THEN 0
             WHEN max(f.nombre_comercial) ILIKE $${searchParamIndex} THEN 1
             WHEN max(cs.canonical_title) ILIKE $${searchParamIndex} THEN 2
             WHEN m.text_clean ILIKE $${searchParamIndex} THEN 3
             ELSE 4
           END, m.published_at DESC NULLS LAST`
        : "m.published_at DESC NULLS LAST";

  const baseSql = `
    WITH scoped_mentions AS (
      SELECT
        m.*,
        ib.mention_type AS batch_mention_type,
        ib.entity_kind AS batch_entity_kind,
        ib.entity_label AS entity_label_from_batch,
        ib.source_file_name
      FROM mentions m
      LEFT JOIN import_batches ib ON ib.id = m.source_file_id
    )
  `;
  const whereSql = clauses.join(" AND ");
  const countValues = [...values];
  values.push(args.filters.limit, offset);

  return {
    baseSql,
    whereSql,
    orderBy,
    values,
    countValues,
    limitParam: values.length - 1,
    offsetParam: values.length
  };
}

export async function readLiveExplorer(pool: Database, output: {
  id: string; studyCorpusId: string; baseCorpusId: string | null;
}, filters: CorpusExplorerFilters, options: { canonicalMethodologySlug?: "signal-pulse" }) {
  // Rebuild the permitted baseline from the authorized published output.
  const result = await pool.query<{ id: string; base_id: string | null }>(`
    SELECT c.id, base.id AS base_id
    FROM published_outputs o
    JOIN study_corpora c ON c.id = o.study_corpus_id
      AND c.brand_id IS NOT DISTINCT FROM o.brand_id AND c.theme_id IS NOT DISTINCT FROM o.theme_id
    LEFT JOIN study_corpora base ON base.id = c.base_corpus_id
      AND base.brand_id IS NOT DISTINCT FROM c.brand_id AND base.theme_id IS NOT DISTINCT FROM c.theme_id
    WHERE o.id = $1::uuid AND c.id = $2::uuid AND o.status = 'published' AND o.archived_at IS NULL
      AND c.base_corpus_id IS NOT DISTINCT FROM $3::uuid
      AND base.id IS NOT DISTINCT FROM $3::uuid`, [output.id, output.studyCorpusId, output.baseCorpusId]);
  const owner = result.rows[0];
  if (!owner) throw new Error("signal_cut_unavailable");
  const scopedCorpusIds = owner.base_id ? [owner.id, owner.base_id] : [owner.id];
  const corpusSql = buildCorpusExplorerSql({ scopedCorpusIds, filters });
  const canonicalSignalIdSelect = options.canonicalMethodologySlug === "signal-pulse"
    ? "max(cs.id::text) FILTER (WHERE cs.methodology_slug = 'signal-pulse')"
    : "max(cs.id::text)";
  const canonicalSignalTitleSelect = options.canonicalMethodologySlug === "signal-pulse"
    ? "max(cs.canonical_title) FILTER (WHERE cs.methodology_slug = 'signal-pulse')"
    : "max(cs.canonical_title)";
  const canonicalSignalFacetClause = options.canonicalMethodologySlug === "signal-pulse"
    ? "AND cs.methodology_slug = 'signal-pulse'"
    : "";

  return Promise.all([
      pool.query<{ total: number }>(
        `
          ${corpusSql.baseSql}
          SELECT COUNT(DISTINCT m.id)::int AS total
          FROM scoped_mentions m
          LEFT JOIN tb_mention_codings mc ON mc.mention_id = m.id
          LEFT JOIN tb_findings f ON f.id = mc.finding_id
          LEFT JOIN mention_query_sources mqs ON mqs.mention_id = m.id
          LEFT JOIN signal_observation_evidence soe ON soe.mention_id = m.id
          LEFT JOIN signal_observations so ON so.id = soe.signal_observation_id
          LEFT JOIN canonical_signals cs ON cs.id = so.canonical_signal_id
          WHERE ${corpusSql.whereSql}
        `,
        corpusSql.countValues
      ),
      pool.query(
        `
          ${corpusSql.baseSql}
          SELECT
            m.id AS mention_id,
            CASE WHEN m.study_corpus_id = ($1::uuid[])[1] THEN 'primary' ELSE 'baseline' END AS corpus_scope,
            m.text_clean AS text,
            m.text_snippet,
            m.resolved_platform AS platform,
            m.published_at::text AS published_at,
            m.sentiment_source,
            m.url,
            m.batch_mention_type AS mention_type,
            m.batch_entity_kind AS entity_kind,
            m.batch_entity_label AS entity_label,
            m.source_file_name,
            max(f.finding_id) AS finding_id,
            max(f.nombre_comercial) AS finding_name,
            bool_or(COALESCE(fc.is_protagonist, soe.is_protagonist, soe.evidence_role = 'protagonist', false)) AS is_protagonist,
            max(soe.evidence_role) AS evidence_role,
            max(mqs.lens_slug) AS lens_slug,
            max(mqs.signal_intent) AS signal_intent,
            max(mqs.scope) AS query_scope,
            max(COALESCE(mqs.entity_id, mqs.corpus_entity_id::text, m.batch_entity_label)) AS source_entity_id,
            ${canonicalSignalIdSelect} AS canonical_signal_id,
            ${canonicalSignalTitleSelect} AS canonical_signal_title
          FROM scoped_mentions m
          LEFT JOIN tb_mention_codings mc ON mc.mention_id = m.id
          LEFT JOIN tb_findings f ON f.id = mc.finding_id
          LEFT JOIN tb_finding_citations fc ON fc.finding_id = f.id AND fc.mention_id = m.id
          LEFT JOIN mention_query_sources mqs ON mqs.mention_id = m.id
          LEFT JOIN signal_observation_evidence soe ON soe.mention_id = m.id
          LEFT JOIN signal_observations so ON so.id = soe.signal_observation_id
          LEFT JOIN canonical_signals cs ON cs.id = so.canonical_signal_id
          WHERE ${corpusSql.whereSql}
          GROUP BY
            m.id, m.study_corpus_id, m.text_clean, m.text_snippet, m.resolved_platform,
            m.platform, m.published_at, m.sentiment_source, m.url, m.batch_mention_type,
            m.batch_entity_kind, m.batch_entity_label, m.source_file_name
          ORDER BY ${corpusSql.orderBy}, m.id
          LIMIT $${corpusSql.limitParam} OFFSET $${corpusSql.offsetParam}
        `,
        corpusSql.values
      ),
      pool.query<{ platform: string; count: number }>(
        `
          ${corpusSql.baseSql}
          SELECT COALESCE(NULLIF(m.resolved_platform, ''), 'unknown') AS platform, COUNT(*)::int AS count
          FROM scoped_mentions m
          LEFT JOIN tb_mention_codings mc ON mc.mention_id = m.id
          LEFT JOIN tb_findings f ON f.id = mc.finding_id
          LEFT JOIN mention_query_sources mqs ON mqs.mention_id = m.id
          LEFT JOIN signal_observation_evidence soe ON soe.mention_id = m.id
          LEFT JOIN signal_observations so ON so.id = soe.signal_observation_id
          LEFT JOIN canonical_signals cs ON cs.id = so.canonical_signal_id
          WHERE ${corpusSql.whereSql}
          GROUP BY 1
          ORDER BY count DESC
          LIMIT 24
        `,
        corpusSql.countValues
      ),
      pool.query<{ finding_id: string; finding_name: string; count: number }>(
        `
          ${corpusSql.baseSql}
          SELECT
            f.finding_id,
            max(f.nombre_comercial) AS finding_name,
            COUNT(DISTINCT m.id)::int AS count
          FROM scoped_mentions m
          LEFT JOIN tb_mention_codings mc ON mc.mention_id = m.id
          LEFT JOIN tb_findings f ON f.id = mc.finding_id
          LEFT JOIN mention_query_sources mqs ON mqs.mention_id = m.id
          LEFT JOIN signal_observation_evidence soe ON soe.mention_id = m.id
          LEFT JOIN signal_observations so ON so.id = soe.signal_observation_id
          LEFT JOIN canonical_signals cs ON cs.id = so.canonical_signal_id
          WHERE ${corpusSql.whereSql}
            AND f.finding_id IS NOT NULL
          GROUP BY f.finding_id
          ORDER BY count DESC
          LIMIT 120
        `,
        corpusSql.countValues
      ),
      pool.query<{ lens_slug: string; signal_intent: string; count: number }>(
        `
          ${corpusSql.baseSql}
          SELECT
            COALESCE(NULLIF(mqs.lens_slug, ''), 'unmapped') AS lens_slug,
            COALESCE(NULLIF(mqs.signal_intent, ''), 'unmapped') AS signal_intent,
            COUNT(DISTINCT m.id)::int AS count
          FROM scoped_mentions m
          LEFT JOIN tb_mention_codings mc ON mc.mention_id = m.id
          LEFT JOIN tb_findings f ON f.id = mc.finding_id
          LEFT JOIN mention_query_sources mqs ON mqs.mention_id = m.id
          LEFT JOIN signal_observation_evidence soe ON soe.mention_id = m.id
          LEFT JOIN signal_observations so ON so.id = soe.signal_observation_id
          LEFT JOIN canonical_signals cs ON cs.id = so.canonical_signal_id
          WHERE ${corpusSql.whereSql}
          GROUP BY 1, 2
          ORDER BY count DESC
          LIMIT 80
        `,
        corpusSql.countValues
      ),
      pool.query<{ entity_id: string; entity_label: string; count: number }>(
        `
          ${corpusSql.baseSql}
          SELECT
            COALESCE(mqs.entity_id, mqs.corpus_entity_id::text, m.batch_entity_label, ib.entity_label, 'unknown') AS entity_id,
            COALESCE(m.batch_entity_label, ib.entity_label, mqs.entity_id, 'unknown') AS entity_label,
            COUNT(DISTINCT m.id)::int AS count
          FROM scoped_mentions m
          LEFT JOIN import_batches ib ON ib.id = m.source_file_id
          LEFT JOIN tb_mention_codings mc ON mc.mention_id = m.id
          LEFT JOIN tb_findings f ON f.id = mc.finding_id
          LEFT JOIN mention_query_sources mqs ON mqs.mention_id = m.id
          LEFT JOIN signal_observation_evidence soe ON soe.mention_id = m.id
          LEFT JOIN signal_observations so ON so.id = soe.signal_observation_id
          LEFT JOIN canonical_signals cs ON cs.id = so.canonical_signal_id
          WHERE ${corpusSql.whereSql}
          GROUP BY 1, 2
          ORDER BY count DESC
          LIMIT 80
        `,
        corpusSql.countValues
      ),
      pool.query<{ id: string; title: string; count: number }>(
        `
          ${corpusSql.baseSql}
          SELECT
            cs.id::text AS id,
            cs.canonical_title AS title,
            COUNT(DISTINCT soe.mention_id)::int AS count
          FROM scoped_mentions m
          LEFT JOIN tb_mention_codings mc ON mc.mention_id = m.id
          LEFT JOIN tb_findings f ON f.id = mc.finding_id
          LEFT JOIN mention_query_sources mqs ON mqs.mention_id = m.id
          LEFT JOIN signal_observation_evidence soe ON soe.mention_id = m.id
          LEFT JOIN signal_observations so ON so.id = soe.signal_observation_id
          LEFT JOIN canonical_signals cs ON cs.id = so.canonical_signal_id
          WHERE ${corpusSql.whereSql}
            AND cs.id IS NOT NULL
            ${canonicalSignalFacetClause}
          GROUP BY 1, 2
          ORDER BY count DESC
          LIMIT 80
        `,
        corpusSql.countValues
      )
    ]);
}
