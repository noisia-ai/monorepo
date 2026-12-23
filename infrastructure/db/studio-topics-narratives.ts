import type { Pool } from "pg";
import {
  type SignalFilterV1, type SignalTaxonomyKindV1, type SignalTaxonomyServingStateV1
} from "@noisia/query-engine";
import { buildSignalOperationalMentionReadPredicateV1, type Scope } from "./studio-operational-scope";

type Reader = Pick<Pool, "query">;

export type ProfileRow = {
  profile_id: string;
  taxonomy_id: string;
  rule_set_id: string;
  model_version_id: string;
  kind: SignalTaxonomyKindV1;
  version: number;
  context_hash: string;
  activated_at: Date | null;
  term_count: number;
};

export async function loadActiveProfiles(pool: Reader, workspaceId: string) {
  const result = await pool.query<ProfileRow>(`
    SELECT profile.id::text AS profile_id,
      profile.taxonomy_id::text, profile.rule_set_id::text,
      profile.model_version_id::text, profile.kind, profile.version,
      profile.context_hash, profile.approved_at AS activated_at,
      count(term.id)::int AS term_count
    FROM signal_taxonomy_profiles profile
    LEFT JOIN taxonomy_terms term
      ON term.taxonomy_id = profile.taxonomy_id
     AND term.status = 'active'
    WHERE profile.workspace_id = $1::uuid
      AND profile.status = 'active'
    GROUP BY profile.id
    ORDER BY profile.kind
  `, [workspaceId]);
  return result.rows;
}

export async function loadActiveTerm(
  pool: Reader,
  workspaceId: string,
  kind: SignalTaxonomyKindV1,
  termKey: string
) {
  const result = await pool.query<{
    term_id: string;
    term_key: string;
    label: string;
    definition: string | null;
    statement: string | null;
  }>(`
    SELECT term.id::text AS term_id, term.term_key, term.label,
      term.description AS definition,
      NULLIF(term.metadata->>'statement', '') AS statement
    FROM signal_taxonomy_profiles profile
    JOIN taxonomy_terms term
      ON term.taxonomy_id = profile.taxonomy_id
     AND term.status = 'active'
    WHERE profile.workspace_id = $1::uuid
      AND profile.kind = $2
      AND profile.status = 'active'
      AND term.term_key = $3
  `, [workspaceId, kind, termKey]);
  return result.rows[0] ?? null;
}

export async function loadMaterializationLineage(
  pool: Reader,
  workspace: { id: string },
  readScope: Scope,
  filtersHash: string,
  metric: "topic.volume" | "narrative.volume"
) {
  if (workspace.id !== readScope.workspace.id) return [];
  const population = readScope.visibleSource === "governed_population"
    ? readScope.population
    : null;
  const scopeId = population?.id ?? readScope.legacyCorpus?.id;
  if (!scopeId) return [];
  const scopeSql = population
    ? `population_id = $2::uuid
      AND population_version = $5
      AND population_definition_hash = $6`
    : "study_corpus_id = $2::uuid";
  const result = await pool.query<{
    materialization_key: string;
    data_watermark_hash: string;
    state: SignalTaxonomyServingStateV1;
    computed_at: Date;
  }>(`
    SELECT materialization_key, data_watermark_hash,
      CASE
        WHEN stale_after IS NOT NULL AND stale_after <= now() THEN 'stale'
        ELSE materialization_state
      END AS state,
      computed_at
    FROM metric_materializations
    WHERE workspace_id = $1::uuid
      AND ${scopeSql}
      AND filters_hash = $3
      AND metric_key = $4
      AND metric_version = 1
      AND (cache_scope <> 'ad_hoc' OR expires_at > now())
    ORDER BY period_start
  `, [workspace.id, scopeId, filtersHash, metric, ...(population ? [population.version, population.definition_hash] : [])]);
  return result.rows.map((row) => ({
    ...row,
    computed_at: row.computed_at.toISOString()
  }));
}

export async function loadGovernedEdges(pool: Reader, workspaceId: string, ids: string[]) {
  const result = await pool.query<{
    source_type: string;
    source_id: string;
    target_type: string;
    target_id: string;
    relation_type: string;
  }>(`
    WITH profiles AS (
      SELECT * FROM signal_taxonomy_profiles WHERE workspace_id = $2 AND status = 'active'
    ), scoped AS (
      SELECT id FROM profiles UNION SELECT taxonomy_id FROM profiles
      UNION SELECT rule_set_id FROM profiles UNION SELECT model_version_id FROM profiles
      UNION SELECT id FROM taxonomy_terms WHERE taxonomy_id IN (SELECT taxonomy_id FROM profiles)
    ), brand_profiles AS (
      SELECT p.id FROM brand_os_profiles p JOIN signal_workspaces w
        ON p.brand_id = w.brand_id OR p.theme_id = w.theme_id
      WHERE w.id = $2
    )
    SELECT source_type, source_id::text, target_type, target_id::text, relation_type
    FROM lineage_edges
    WHERE (source_id = ANY($1::uuid[]) OR target_id = ANY($1::uuid[]))
      AND target_id IN (SELECT id FROM scoped)
      AND (
        source_id IN (SELECT id FROM scoped)
        OR (source_type = 'brand_os_brief' AND source_id IN (
          SELECT id FROM brand_os_briefs WHERE brand_os_profile_id IN (SELECT id FROM brand_profiles)))
        OR (source_type = 'brand_os_objective' AND source_id IN (
          SELECT id FROM brand_os_objectives WHERE brand_os_profile_id IN (SELECT id FROM brand_profiles)))
        OR (source_type = 'brand_os_audience' AND source_id IN (
          SELECT id FROM brand_os_audiences WHERE brand_os_profile_id IN (SELECT id FROM brand_profiles)))
        OR (source_type = 'mention_sample' AND EXISTS (
          SELECT 1 FROM mentions m WHERE m.id = lineage_edges.source_id AND m.workspace_id = $2))
        OR (source_type = 'knowledge_assertion' AND EXISTS (
          SELECT 1 FROM knowledge_assertions a JOIN brand_knowledge_sources src ON src.id = a.knowledge_source_id
          JOIN signal_workspaces w ON w.id = $2
          WHERE a.id = lineage_edges.source_id AND (src.brand_id = w.brand_id OR EXISTS (
            SELECT 1 FROM signal_workspace_corpora c WHERE c.workspace_id = w.id
              AND c.study_corpus_id = src.study_corpus_id AND c.valid_to IS NULL))))
      )
    ORDER BY source_type, source_id, target_type, target_id, relation_type
    LIMIT 500
  `, [ids, workspaceId]);
  return result.rows;
}

export function readLineageSources(pool: Reader, readScope: Scope, filter: SignalFilterV1) {
  const predicate = buildSignalOperationalMentionReadPredicateV1(readScope, filter);
  return pool.query<{
    mention_count: number;
    import_batch_count: number;
    import_batch_ids: string[];
  }>(`
    SELECT count(DISTINCT m.id)::int AS mention_count,
      count(DISTINCT m.source_file_id)::int AS import_batch_count,
      COALESCE(
        array_agg(DISTINCT m.source_file_id::text)
          FILTER (WHERE m.source_file_id IS NOT NULL),
        ARRAY[]::text[]
      ) AS import_batch_ids
    FROM mentions m
    WHERE ${predicate.sql}
  `, predicate.params);
}

export function readTermSentiment(pool: Reader, readScope: Scope, scopedFilter: SignalFilterV1) {
  const predicate = buildSignalOperationalMentionReadPredicateV1(readScope, scopedFilter);
  return pool.query<{
    total_mentions: number;
    positive_mentions: number;
    neutral_mentions: number;
    negative_mentions: number;
    unclassified_mentions: number;
  }>(`
    SELECT
      count(DISTINCT m.id)::int AS total_mentions,
      count(DISTINCT m.id) FILTER (WHERE m.sentiment_score > 0.2)::int AS positive_mentions,
      count(DISTINCT m.id) FILTER (
        WHERE m.sentiment_score IS NOT NULL
          AND m.sentiment_score BETWEEN -0.2 AND 0.2
      )::int AS neutral_mentions,
      count(DISTINCT m.id) FILTER (WHERE m.sentiment_score < -0.2)::int AS negative_mentions,
      count(DISTINCT m.id) FILTER (WHERE m.sentiment_score IS NULL)::int AS unclassified_mentions
    FROM mentions m
    WHERE ${predicate.sql}
  `, predicate.params);
}

export function readTermSignals(pool: Reader, readScope: Scope, filter: SignalFilterV1) {
  const predicate = buildSignalOperationalMentionReadPredicateV1(readScope, filter);
  const workspaceId = readScope.workspace.id;
  const params = [...predicate.params, workspaceId];
  const workspaceParameter = `$${params.length}`;
  const taggedMentionJoin = readScope.visibleSource === "legacy_corpus"
    ? "tagged_mention.id = m.id"
    : `tagged_mention.workspace_id = m.workspace_id
       AND tagged_mention.canonical_mention_id = m.canonical_mention_id`;
  return pool.query<{
    kind: SignalTaxonomyKindV1;
    term_key: string;
    engagement_total: string;
    positive_mentions: number;
    neutral_mentions: number;
    negative_mentions: number;
  }>(`
    WITH approved_term_mentions AS (
      SELECT DISTINCT
        m.id AS mention_id,
        profile.kind,
        term.term_key,
        m.sentiment_score,
        GREATEST(
          0,
          CASE
            WHEN COALESCE(
              m.engagement->>'engagement',
              m.engagement->>'interactions'
            ) ~ '^-?[0-9]+(?:\\.[0-9]+)?$'
              THEN COALESCE(
                m.engagement->>'engagement',
                m.engagement->>'interactions'
              )::numeric
            ELSE
              COALESCE(
                CASE
                  WHEN m.engagement->>'likes' ~ '^-?[0-9]+(?:\\.[0-9]+)?$'
                    THEN (m.engagement->>'likes')::numeric
                END,
                0
              )
              + COALESCE(
                CASE
                  WHEN m.engagement->>'comments' ~ '^-?[0-9]+(?:\\.[0-9]+)?$'
                    THEN (m.engagement->>'comments')::numeric
                END,
                0
              )
              + COALESCE(
                CASE
                  WHEN m.engagement->>'shares' ~ '^-?[0-9]+(?:\\.[0-9]+)?$'
                    THEN (m.engagement->>'shares')::numeric
                END,
                0
              )
              + COALESCE(
                CASE
                  WHEN m.engagement->>'reposts' ~ '^-?[0-9]+(?:\\.[0-9]+)?$'
                    THEN (m.engagement->>'reposts')::numeric
                END,
                0
              )
              + COALESCE(
                CASE
                  WHEN m.engagement->>'saves' ~ '^-?[0-9]+(?:\\.[0-9]+)?$'
                    THEN (m.engagement->>'saves')::numeric
                END,
                0
              )
          END
        ) AS engagement_value
      FROM mentions m
      JOIN record_tags tag
        ON tag.subject_type = 'mention'
       AND tag.review_status = 'approved'
      JOIN mentions tagged_mention
        ON tagged_mention.id = tag.subject_id
       AND ${taggedMentionJoin}
      JOIN signal_taxonomy_profiles profile
        ON profile.id = tag.signal_taxonomy_profile_id
       AND profile.model_version_id = tag.model_version_id
       AND profile.workspace_id = ${workspaceParameter}::uuid
       AND profile.status = 'active'
      JOIN taxonomy_terms term
        ON term.id = tag.taxonomy_term_id
       AND term.taxonomy_id = profile.taxonomy_id
       AND term.status = 'active'
      WHERE ${predicate.sql}
    )
    SELECT
      kind,
      term_key,
      COALESCE(sum(engagement_value), 0)::text AS engagement_total,
      count(DISTINCT mention_id) FILTER (
        WHERE sentiment_score > 0.2
      )::int AS positive_mentions,
      count(DISTINCT mention_id) FILTER (
        WHERE sentiment_score IS NOT NULL
          AND sentiment_score BETWEEN -0.2 AND 0.2
      )::int AS neutral_mentions,
      count(DISTINCT mention_id) FILTER (
        WHERE sentiment_score < -0.2
      )::int AS negative_mentions
    FROM approved_term_mentions
    GROUP BY kind, term_key
  `, params);
}
