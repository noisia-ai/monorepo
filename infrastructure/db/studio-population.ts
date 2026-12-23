import type { Pool } from "pg";
import type { SignalDimensionV1, SignalFilterV1 } from "@noisia/query-engine";

type Workspace = { id: string; timezone: string };
type Database = Pick<Pool, "query">;

export function readPopulationComparison(pool: Database, workspace: Workspace, population: { id: string },
  legacyCorpus: { id: string } | null) {
  return Promise.all([
    pool.query<{
      scope: string;
      accepted: number;
      excluded: number;
      mention_pending: number;
      attribution_pending: number;
      attribution_rejected: number;
      canonical_records: number;
      quality_lt_5: number;
      period_start: string | null;
      period_end: string | null;
    }>(`
      WITH canonical_mentions AS (
        SELECT mention.*
        FROM mentions mention
        WHERE mention.workspace_id = $1::uuid
          AND mention.canonical_mention_id = mention.id
      ), scoped AS (
        SELECT
          mention.id,
          mention.inclusion_status,
          mention.quality_score,
          mention.published_at,
          COALESCE(attribution.scope, 'unattributed') AS scope,
          attribution.review_status
        FROM canonical_mentions mention
        LEFT JOIN signal_mention_attributions attribution
          ON attribution.mention_id = mention.id
         AND attribution.workspace_id = mention.workspace_id
      )
      SELECT
        scope,
        count(DISTINCT id) FILTER (WHERE inclusion_status = 'included')::int AS accepted,
        count(DISTINCT id) FILTER (WHERE inclusion_status = 'excluded')::int AS excluded,
        count(DISTINCT id) FILTER (WHERE inclusion_status = 'pending')::int AS mention_pending,
        count(DISTINCT id) FILTER (WHERE review_status = 'pending')::int AS attribution_pending,
        count(DISTINCT id) FILTER (WHERE review_status = 'rejected')::int AS attribution_rejected,
        count(DISTINCT id)::int AS canonical_records,
        count(DISTINCT id) FILTER (WHERE COALESCE(quality_score, 0) < 5)::int AS quality_lt_5,
        min((published_at AT TIME ZONE $2)::date)::text AS period_start,
        max((published_at AT TIME ZONE $2)::date)::text AS period_end
      FROM scoped
      GROUP BY scope
      ORDER BY scope
    `, [workspace.id, workspace.timezone]),
    pool.query<{ included: number; earliest: string | null; latest: string | null }>(`
      SELECT
        count(*)::int AS included,
        min((mention.published_at AT TIME ZONE $3)::date)::text AS earliest,
        max((mention.published_at AT TIME ZONE $3)::date)::text AS latest
      FROM signal_population_memberships membership
      JOIN mentions mention
        ON mention.id = membership.mention_id
       AND mention.workspace_id = membership.workspace_id
       AND mention.canonical_mention_id = mention.id
      WHERE membership.population_id = $1::uuid
        AND membership.workspace_id = $2::uuid
        AND membership.membership_status = 'included'
        AND membership.removed_at IS NULL
    `, [population.id, workspace.id, workspace.timezone]),
    legacyCorpus
      ? pool.query<{
          accepted_rows: number;
          distinct_mentions: number;
          canonical_records: number;
          missing_from_governed: number;
          additional_in_governed: number;
          period_start: string | null;
          period_end: string | null;
        }>(`
          WITH legacy_rows AS (
            SELECT mention.id, mention.canonical_mention_id, mention.published_at
            FROM mentions mention
            JOIN import_batches batch ON batch.id = mention.source_file_id
            WHERE mention.study_corpus_id = $1::uuid AND mention.workspace_id = $3::uuid AND batch.workspace_id = $3::uuid
              AND mention.inclusion_status = 'included'
              AND (
                batch.mention_type = 'brand'
                OR batch.entity_kind = 'primary_brand'
              )
          ), legacy_canonical AS (
            SELECT DISTINCT COALESCE(canonical_mention_id, id) AS mention_id
            FROM legacy_rows
          ), governed AS (
            SELECT membership.mention_id
            FROM signal_population_memberships membership
            WHERE membership.population_id = $2::uuid
              AND membership.workspace_id = $3::uuid
              AND membership.membership_status = 'included'
              AND membership.removed_at IS NULL
          )
          SELECT
            (SELECT count(*)::int FROM legacy_rows) AS accepted_rows,
            (SELECT count(DISTINCT id)::int FROM legacy_rows) AS distinct_mentions,
            (SELECT count(*)::int FROM legacy_canonical) AS canonical_records,
            (SELECT count(*)::int FROM legacy_canonical legacy
              WHERE NOT EXISTS (
                SELECT 1 FROM governed WHERE governed.mention_id = legacy.mention_id
              )) AS missing_from_governed,
            (SELECT count(*)::int FROM governed
              WHERE NOT EXISTS (
                SELECT 1 FROM legacy_canonical legacy
                WHERE legacy.mention_id = governed.mention_id
              )) AS additional_in_governed,
            (SELECT min((published_at AT TIME ZONE $4)::date)::text FROM legacy_rows)
              AS period_start,
            (SELECT max((published_at AT TIME ZONE $4)::date)::text FROM legacy_rows)
              AS period_end
        `, [legacyCorpus.id, population.id, workspace.id, workspace.timezone])
      : Promise.resolve({ rows: [] as Array<{
          accepted_rows: number;
          distinct_mentions: number;
          canonical_records: number;
          missing_from_governed: number;
          additional_in_governed: number;
          period_start: string | null;
          period_end: string | null;
        }> })
  ]);
}

export async function readGovernedMentionPage(pool: Database, args: {
  workspace: Workspace;
  populationId: string;
  filter: SignalFilterV1;
  limit: number;
  offset: number;
  sort: {
    field: "published" | "platform" | "conversation_role" | "engagement";
    direction: "asc" | "desc";
  };
  cursor?: { occurred_at: string | null; subject_id: string } | null;
}) {
  const independentFilter = independentGovernedFilterSql(args.filter, args.workspace.id, [
    args.populationId,
    args.workspace.id,
    args.workspace.timezone,
    args.filter.date_range.start,
    args.filter.date_range.end
  ]);
  const params = independentFilter.params;
  const direction = args.sort.direction === "asc" ? "ASC" : "DESC";
  const interactions = ["likes", "comments", "shares", "reposts", "saves"]
    .map((key) => `CASE WHEN COALESCE(mention.engagement->>'${key}', '')
      ~ '^-?[0-9]+(?:\\.[0-9]+)?$' THEN (mention.engagement->>'${key}')::numeric ELSE 0 END`)
    .join(" + ");
  const orderBy = args.sort.field === "platform"
    ? `lower(COALESCE(mention.resolved_platform, mention.platform, '')) ${direction},
      mention.published_at DESC, mention.id DESC`
    : args.sort.field === "conversation_role"
      ? `CASE WHEN lower(COALESCE(NULLIF(mention.content_type, ''),
          NULLIF(mention.raw_metadata->'row'->>'specific type', ''), 'unknown')) = 'comment'
          THEN 'comment' ELSE 'root_post' END ${direction}, mention.published_at DESC, mention.id DESC`
      : args.sort.field === "engagement"
        ? `(${interactions}) ${direction}, mention.published_at DESC, mention.id DESC`
        : `mention.published_at ${direction}, mention.id ${direction}`;
  let cursorSql = "";
  if (args.cursor) {
    params.push(args.cursor.occurred_at, args.cursor.subject_id);
    cursorSql = `AND (mention.published_at, mention.id) <
      ($${params.length - 1}::timestamptz, $${params.length}::uuid)`;
  }
  params.push(args.limit + 1, args.offset);
  const result = await pool.query<{ id: string; total_count: number }>(`
    SELECT mention.id::text AS id, count(*) OVER()::int AS total_count
    FROM signal_population_memberships membership
    JOIN mentions mention ON mention.id = membership.mention_id
      AND mention.workspace_id = membership.workspace_id
      AND mention.canonical_mention_id = mention.id
    WHERE membership.population_id = $1::uuid
      AND membership.workspace_id = $2::uuid
      AND membership.membership_status = 'included'
      AND membership.removed_at IS NULL
      AND (mention.published_at AT TIME ZONE $3)::date >= $4::date
      AND (mention.published_at AT TIME ZONE $3)::date <= $5::date
      ${independentFilter.conditions.length
        ? `AND ${independentFilter.conditions.join("\n      AND ")}`
        : ""}
      ${cursorSql}
    ORDER BY ${orderBy}
    LIMIT $${params.length - 1}::int OFFSET $${params.length}::int
  `, params);
  return {
    total_count: result.rows[0]?.total_count ?? 0,
    ids: result.rows.slice(0, args.limit).map((row) => row.id),
    has_next: result.rows.length > args.limit
  };
}

export function independentGovernedFilterSql(
  filter: SignalFilterV1,
  workspaceId: string,
  initialParams: unknown[]
) {
  const params = [...initialParams];
  const conditions: string[] = [];
  const parameter = (value: unknown, cast = "") => {
    params.push(value);
    return `$${params.length}${cast}`;
  };
  const search = filter.search_query ?? filter.text_search;
  if (search) {
    const fullText = parameter(search);
    const like = parameter(`%${search.replaceAll("\\", "\\\\").replaceAll("%", "\\%").replaceAll("_", "\\_")}%`);
    conditions.push(`(
      to_tsvector('simple', concat_ws(' ', COALESCE(mention.title, ''),
        COALESCE(mention.text_clean, ''), COALESCE(mention.text_snippet, '')))
        @@ websearch_to_tsquery('simple', ${fullText})
      OR concat_ws(' ', NULLIF(mention.title, ''), NULLIF(mention.text_clean, ''),
        NULLIF(mention.text_snippet, '')) ILIKE ${like} ESCAPE '\\'
    )`);
  }
  for (const [dimension, values] of Object.entries(filter.dimensions) as Array<[SignalDimensionV1, string[]]>) {
    if (!values.length) continue;
    const expected = parameter(values, "::text[]");
    const simple: Partial<Record<SignalDimensionV1, string>> = {
      platform: "lower(COALESCE(mention.resolved_platform, mention.platform))",
      source_type: "lower(mention.source_system)",
      country: "lower(mention.country)",
      language: "lower(mention.language)",
      content_format: `lower(COALESCE(NULLIF(mention.content_type, ''),
        NULLIF(mention.raw_metadata->'row'->>'specific type', ''), 'unknown'))`,
      conversation_role: `CASE WHEN lower(COALESCE(NULLIF(mention.content_type, ''),
        NULLIF(mention.raw_metadata->'row'->>'specific type', ''), 'unknown')) = 'comment'
        THEN 'comment' ELSE 'root_post' END`,
      product: "lower(mention.batch_entity_label)",
      sentiment_polarity: `CASE WHEN mention.sentiment_score > 0.2 THEN 'positive'
        WHEN mention.sentiment_score < -0.2 THEN 'negative'
        WHEN mention.sentiment_score IS NULL THEN NULL ELSE 'neutral' END`
    };
    if (simple[dimension]) {
      conditions.push(`${simple[dimension]} = ANY(${expected})`);
      continue;
    }
    if (dimension === "corpus_scope") {
      throw new Error("governed_primary_population_does_not_accept_corpus_scope_filter");
    }
    if (dimension === "entity") {
      conditions.push(`EXISTS (
        SELECT 1 FROM record_entity_links relation
        JOIN mentions attributed_mention ON attributed_mention.id = relation.subject_id
          AND attributed_mention.workspace_id = mention.workspace_id
          AND attributed_mention.canonical_mention_id = mention.id
        JOIN intelligence_entities entity ON entity.id = relation.entity_id
          AND entity.status = 'active'
        WHERE relation.subject_type = 'mention'
          AND lower(entity.canonical_name) = ANY(${expected})
      )`);
      continue;
    }
    if (dimension === "topic" || dimension === "narrative") {
      const workspace = parameter(workspaceId, "::uuid");
      conditions.push(`EXISTS (
        SELECT 1 FROM record_tags tag
        JOIN mentions tagged_mention ON tagged_mention.id = tag.subject_id
          AND tagged_mention.workspace_id = mention.workspace_id
          AND tagged_mention.canonical_mention_id = mention.id
        JOIN signal_taxonomy_profiles profile ON profile.id = tag.signal_taxonomy_profile_id
          AND profile.model_version_id = tag.model_version_id
          AND profile.workspace_id = ${workspace} AND profile.kind = '${dimension}'
          AND profile.status = 'active'
        JOIN taxonomy_terms term ON term.id = tag.taxonomy_term_id
          AND term.taxonomy_id = profile.taxonomy_id AND term.status = 'active'
        WHERE tag.subject_type = 'mention' AND tag.review_status = 'approved'
          AND (lower(term.term_key) = ANY(${expected})
            OR lower(COALESCE(tag.value, term.label)) = ANY(${expected}))
      )`);
      continue;
    }
    const taxonomyDimensions = new Set<SignalDimensionV1>([
      "taxonomy", "trigger", "barrier", "emotion"
    ]);
    if (taxonomyDimensions.has(dimension)) {
      conditions.push(`EXISTS (
        SELECT 1 FROM record_tags tag
        JOIN mentions tagged_mention ON tagged_mention.id = tag.subject_id
          AND tagged_mention.workspace_id = mention.workspace_id
          AND tagged_mention.canonical_mention_id = mention.id
        JOIN taxonomy_terms term ON term.id = tag.taxonomy_term_id AND term.status = 'active'
        JOIN taxonomies taxonomy ON taxonomy.id = term.taxonomy_id AND taxonomy.status = 'active'
        WHERE tag.subject_type = 'mention' AND tag.review_status = 'approved'
          AND (lower(term.term_key) = ANY(${expected})
            OR lower(COALESCE(tag.value, term.label)) = ANY(${expected}))
          ${dimension === "taxonomy" ? "" : `AND lower(taxonomy.taxonomy_key) LIKE '%${dimension}%'`}
      )`);
      continue;
    }
    if (dimension === "tb_polarity" || dimension === "tb_layer" || dimension === "observed_signal") {
      const codingValue = dimension === "tb_polarity"
        ? "lower(coding.item->>'polarity')"
        : dimension === "tb_layer"
          ? "lower(coding.item->>'layer')"
          : "lower(observed.value)";
      const observedJoin = dimension === "observed_signal"
        ? "CROSS JOIN LATERAL jsonb_array_elements_text(COALESCE(coding.item->'emergent_tags', '[]'::jsonb)) observed(value)"
        : "";
      conditions.push(`EXISTS (
        SELECT 1 FROM record_feature_values feature
        JOIN mentions coding_mention ON coding_mention.id = feature.subject_id
          AND coding_mention.workspace_id = mention.workspace_id
          AND coding_mention.canonical_mention_id = mention.id
        JOIN tb_analyses analysis ON analysis.id = feature.tb_analysis_id
          AND analysis.study_corpus_id = coding_mention.study_corpus_id
          AND analysis.status IN ('approved_by_im', 'approved_by_kam')
        CROSS JOIN LATERAL jsonb_array_elements(COALESCE(feature.feature_value->'codings', '[]'::jsonb)) coding(item)
        ${observedJoin}
        WHERE feature.subject_type = 'mention' AND feature.feature_key = 'tb_coding'
          AND ${codingValue} = ANY(${expected})
      )`);
      continue;
    }
    const featureKey = dimension === "campaign" ? "campaign" : dimension;
    conditions.push(`EXISTS (
      SELECT 1 FROM record_feature_values feature
      JOIN mentions feature_mention ON feature_mention.id = feature.subject_id
        AND feature_mention.workspace_id = mention.workspace_id
        AND feature_mention.canonical_mention_id = mention.id
      WHERE feature.subject_type = 'mention' AND feature.feature_key = '${featureKey}'
        AND lower(trim(both '"' from feature.feature_value::text)) = ANY(${expected})
    )`);
  }
  return { conditions, params };
}
