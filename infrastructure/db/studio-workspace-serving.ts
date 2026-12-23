import type { Pool } from "pg";
import {
  SignalBackendContractError, buildSignalMentionReadPredicateV1, buildSignalPopulationMentionReadPredicateV1,
  buildSignalMetricMaterializationPlanV1, type SignalFilterV1, type SignalDimensionV1,
  type SignalOperationalReadScopeDescriptorV1, type DataFreshnessStateV1, type SignalMaterializationRowV1,
  type DataWatermarkV1, type SignalMetricDefinitionV1
} from "@noisia/query-engine";

type Database = Pick<Pool, "query">;
type Workspace = { id: string; timezone: string };
type Scope = {
  workspace: Workspace;
  mode: string;
  visibleSource: "legacy_corpus" | "governed_population";
  descriptor: Pick<SignalOperationalReadScopeDescriptorV1, "policy_key" | "workspace_id" | "legacy_corpus_id">;
  legacyCorpus: { id: string } | null;
  population: { id: string; version: number; definition_hash: string } | null;
};
type JsonRecord = Record<string, unknown>;

export function buildSignalOperationalMentionReadPredicateV1(
  scope: Scope,
  filter: SignalFilterV1
) {
  if (scope.visibleSource === "governed_population") {
    if (!scope.population) {
      throw new SignalBackendContractError(
        "not_available",
        "Governed serving requires an active operational population.",
        { reason: "operational_population_not_available" }
      );
    }
    if (filter.dimensions.corpus_scope?.length) {
      throw new SignalBackendContractError(
        "unsupported_dimension",
        "Operational scope is resolved server-side and cannot be selected by the client.",
        { field: "dimension.corpus_scope", policy_key: scope.descriptor.policy_key }
      );
    }
    return buildSignalPopulationMentionReadPredicateV1(
      filter,
      scope.population.id,
      scope.workspace.id
    );
  }
  if (!scope.legacyCorpus) {
    throw new SignalBackendContractError(
      "not_available",
      "Legacy serving requires an operational corpus.",
      { reason: "legacy_serving_corpus_not_available" }
    );
  }
  return buildSignalMentionReadPredicateV1(
    filter,
    [scope.legacyCorpus.id],
    scope.workspace.id
  );
}

export function operationalMaterializationScopeV1(
  scope: Scope
) {
  if (scope.visibleSource === "governed_population") {
    if (!scope.population) {
      throw new SignalBackendContractError(
        "not_available",
        "Governed materialization requires an active population."
      );
    }
    return {
      kind: "governed_population" as const,
      population_id: scope.population.id,
      population_version: scope.population.version,
      population_definition_hash: scope.population.definition_hash
    };
  }
  if (!scope.legacyCorpus) {
    throw new SignalBackendContractError(
      "not_available",
      "Legacy materialization requires an operational corpus."
    );
  }
  return {
    kind: "legacy_corpus" as const,
    study_corpus_id: scope.legacyCorpus.id
  };
}

export type SignalServingMaterializationRowV1 = {
  metric_key: string;
  metric_version: number;
  metric_group_key: string;
  period_start: string;
  period_end: string;
  value: string | number | null;
  denominator: string | number | null;
  sample_size: number;
  typed_payload: JsonRecord;
  materialization_state: "fresh" | "stale" | "pending" | "partial" | "not_available";
  quality_state: string;
  data_watermark: DataWatermarkV1;
  data_watermark_hash: string;
  computed_at: Date;
  stale_after: Date | null;
};

export type LiveWatermarkRow = {
  corpus_revision: number;
  last_source_sync_run_id: string | null;
  last_import_batch_id: string | null;
  max_observed_at: Date | null;
  accepted_at: Date;
  materialized_at: Date;
  data_freshness_state: "fresh" | "stale" | "partial" | "not_available";
  stale_after: Date | null;
};

function assertReadScope(scope: Scope) {
  if (scope.workspace.id !== scope.descriptor.workspace_id ||
      (scope.visibleSource === "legacy_corpus" && scope.legacyCorpus?.id !== scope.descriptor.legacy_corpus_id) ||
      (scope.visibleSource === "governed_population" && !Number.isSafeInteger(scope.population?.version))) {
    throw new SignalBackendContractError("invalid_filter", "Operational scope does not match the workspace.");
  }
}

function operationalDbScope(scope: Scope) {
  assertReadScope(scope);
  const id = scope.visibleSource === "governed_population"
    ? scope.population?.id
    : scope.legacyCorpus?.id;
  if (!id) {
    throw new SignalBackendContractError(
      "not_available",
      "Operational read scope has no serving identity.",
      { read_mode: scope.mode, visible_source: scope.visibleSource }
    );
  }
  // Shadow carries a governed population only for the side-by-side comparison.
  // Its client-visible read must remain byte-semantically legacy scoped.
  const population = scope.visibleSource === "governed_population"
    ? scope.population
    : null;
  return {
    id,
    mentionSql(alias: string, parameter: number) {
      return population
        ? `${alias}.workspace_id = '${scope.workspace.id.replaceAll("'", "''")}'::uuid
          AND ${alias}.canonical_mention_id = ${alias}.id
          AND EXISTS (
            SELECT 1 FROM signal_population_memberships operational_membership
            WHERE operational_membership.population_id = $${parameter}::uuid
              AND operational_membership.workspace_id = ${alias}.workspace_id
              AND operational_membership.mention_id = ${alias}.id
              AND operational_membership.membership_status = 'included'
              AND operational_membership.removed_at IS NULL
          )`
        : `${alias}.study_corpus_id = $${parameter}::uuid
          AND ${alias}.inclusion_status = 'included'`;
    },
    materializationSql(alias: string, parameter: number) {
      return population
        ? `${alias}.population_id = $${parameter}::uuid
          AND ${alias}.population_version = ${population.version}
          AND ${alias}.population_definition_hash = '${population.definition_hash.replaceAll("'", "''")}'`
        : `${alias}.study_corpus_id = $${parameter}::uuid`;
    },
    watermarkSql(alias: string, parameter: number) {
      return population
        ? `${alias}.population_id = $${parameter}::uuid
          AND ${alias}.study_corpus_id IS NULL`
        : `${alias}.study_corpus_id = $${parameter}::uuid`;
    },
    interpretationScopeSql(expression: string, parameter: number) {
      return population
        ? `${expression}->>'population_id' = $${parameter}::text`
        : `(
          ${expression}->>'study_corpus_id' = $${parameter}::text
          OR ${expression}->'study_corpus_ids' ? $${parameter}::text
        )`;
    },
    interpretationRowSql(alias: string, parameter: number) {
      return population
        ? `${alias}.data_scope->>'population_id' = $${parameter}::text`
        : `${alias}.study_corpus_id = $${parameter}::uuid`;
    }
  };
}

export async function readWorkspaceBootstrap(pool: Database, scope: Scope) {
  const ownership = operationalDbScope(scope);
  const workspace = scope.workspace;
  return Promise.all([
    pool.query<{ date_from: string | null; date_through: string | null; mentions: number }>(`
      SELECT MIN((published_at AT TIME ZONE $2)::date)::text AS date_from,
        MAX((published_at AT TIME ZONE $2)::date)::text AS date_through,
        COUNT(*)::int AS mentions
      FROM mentions mention
      WHERE ${ownership.mentionSql("mention", 1)} AND mention.workspace_id = $3::uuid
    `, [ownership.id, workspace.timezone, workspace.id]),
    pool.query<{
      data_freshness_state: DataFreshnessStateV1;
      data_watermark_hash: string | null;
      max_observed_at: Date | null;
      accepted_at: Date;
      materialized_at: Date;
      stale_after: Date | null;
    }>(`
      SELECT CASE
          WHEN watermark.stale_after IS NOT NULL AND watermark.stale_after <= now() THEN 'stale'
          ELSE watermark.data_freshness_state
        END AS data_freshness_state,
        (
          SELECT materialization.data_watermark_hash
          FROM metric_materializations materialization
          WHERE materialization.data_watermark_id = watermark.id
            AND ${ownership.materializationSql("materialization", 2)}
          ORDER BY materialization.computed_at DESC
          LIMIT 1
        ) AS data_watermark_hash,
        watermark.max_observed_at, watermark.accepted_at,
        watermark.materialized_at, watermark.stale_after
      FROM signal_data_watermarks watermark
      WHERE watermark.workspace_id = $1::uuid
        AND ${ownership.watermarkSql("watermark", 2)}
      ORDER BY watermark.accepted_at DESC, watermark.id
    `, [workspace.id, ownership.id]),
    pool.query<{ metric_group_key: string; state: string; computed_at: Date }>(`
      WITH latest AS (
        SELECT DISTINCT ON (metric_key, metric_version)
          metric_group_key,
          CASE
            WHEN stale_after IS NOT NULL AND stale_after <= now() THEN 'stale'
            ELSE materialization_state
          END AS materialization_state,
          computed_at
        FROM metric_materializations
        WHERE workspace_id = $1::uuid
          AND ${ownership.materializationSql("metric_materializations", 2)}
          AND cache_scope = 'default'
        ORDER BY metric_key, metric_version, computed_at DESC
      )
      SELECT metric_group_key,
        CASE
          WHEN bool_or(materialization_state = 'stale') THEN 'stale'
          WHEN bool_or(materialization_state = 'partial') THEN 'partial'
          WHEN bool_or(materialization_state = 'pending') THEN 'pending'
          WHEN bool_and(materialization_state = 'not_available') THEN 'not_available'
          ELSE 'fresh'
        END AS state,
        MAX(computed_at) AS computed_at
      FROM latest
      GROUP BY metric_group_key ORDER BY metric_group_key
    `, [workspace.id, ownership.id]),
    pool.query<{ state: string; reason: string | null; evaluated_at: Date }>(`
      SELECT state, reason, evaluated_at
      FROM signal_interpretation_freshness
      WHERE workspace_id = $1::uuid
        AND ${ownership.interpretationScopeSql("data_scope", 2)}
      ORDER BY evaluated_at DESC, id
    `, [workspace.id, ownership.id])
  ]);
}

export async function readWorkspaceFacets(pool: Database, readScope: Scope, filter: SignalFilterV1, isInternalUser: boolean) {
  assertReadScope(readScope);
  const predicate = buildSignalOperationalMentionReadPredicateV1(readScope, filter);
  const params = [...predicate.params];
  const featureDimensions = ["signal", "signal_lifecycle", "audience", "demographic", "journey_stage", "campaign", "product"];
  params.push(featureDimensions);
  const featureParameter = `$${params.length}::text[]`;
  params.push(readScope.workspace.id);
  const workspaceParameter = `$${params.length}::uuid`;
  const sourceTypeSelect = isInternalUser
    ? "UNION ALL SELECT id, 'source_type', lower(source_system) FROM filtered WHERE source_system IS NOT NULL"
    : "";
  const legacyScopeSelect = readScope.visibleSource === "legacy_corpus" ? `
      UNION ALL
      SELECT filtered.id, 'corpus_scope',
        CASE
          WHEN lower(COALESCE(source.scope, '')) = 'brand' THEN 'brand'
          WHEN lower(COALESCE(source.scope, '')) IN ('competitor', 'competitors') THEN 'competitor'
          WHEN lower(COALESCE(source.scope, '')) = 'category' THEN 'category'
          ELSE 'unknown'
        END
      FROM filtered
      JOIN mention_query_sources source ON source.mention_id = filtered.id
      UNION ALL
      SELECT filtered.id, 'corpus_scope',
        CASE
          WHEN lower(COALESCE(batch.entity_kind, batch.mention_type, '')) IN ('brand', 'primary_brand') THEN 'brand'
          WHEN lower(COALESCE(batch.entity_kind, batch.mention_type, '')) IN ('competitor', 'competitors') THEN 'competitor'
          WHEN lower(COALESCE(batch.entity_kind, batch.mention_type, '')) = 'category' THEN 'category'
          ELSE 'unknown'
        END
      FROM filtered
      JOIN import_batches batch ON batch.id = filtered.source_file_id`
    : "";
  const linkedMentionJoin = (alias: string) => (
    readScope.visibleSource === "legacy_corpus"
      ? `${alias}.id = filtered.id`
      : `${alias}.canonical_mention_id = filtered.id`
  );
  const result = await pool.query<{ dimension: SignalDimensionV1; key: string; count: number }>(`
    WITH filtered AS (
      SELECT m.id, m.study_corpus_id, m.source_file_id, m.sentiment_score, m.source_system,
        COALESCE(m.resolved_platform, m.platform) AS platform,
        m.language, m.country,
        lower(COALESCE(
          NULLIF(m.content_type, ''),
          'unknown'
        )) AS content_type
      FROM mentions m WHERE ${predicate.sql}
    ), latest_tb_feature AS (
      SELECT DISTINCT ON (filtered.id)
        filtered.id,
        feature.feature_value
      FROM filtered
      JOIN mentions coding_mention ON ${linkedMentionJoin("coding_mention")}
      JOIN record_feature_values feature ON feature.subject_id = coding_mention.id
      JOIN tb_analyses analysis
        ON analysis.id = feature.tb_analysis_id
        AND analysis.study_corpus_id = coding_mention.study_corpus_id
        AND analysis.status IN ('approved_by_im', 'approved_by_kam')
      WHERE feature.subject_type = 'mention'
        AND feature.feature_key = 'tb_coding'
      ORDER BY filtered.id, analysis.created_at DESC, feature.created_at DESC, feature.id DESC
    ), facet_values AS (
      SELECT id, 'platform'::text AS dimension, lower(platform) AS key FROM filtered WHERE platform IS NOT NULL
      UNION ALL SELECT id, 'country', lower(country) FROM filtered WHERE country IS NOT NULL
      UNION ALL SELECT id, 'language', lower(language) FROM filtered WHERE language IS NOT NULL
      UNION ALL SELECT id, 'content_format', lower(content_type) FROM filtered WHERE content_type IS NOT NULL
      UNION ALL SELECT id, 'conversation_role',
        CASE WHEN content_type = 'comment' THEN 'comment' ELSE 'root_post' END
      FROM filtered
      UNION ALL SELECT id, 'sentiment_polarity', CASE
        WHEN sentiment_score > 0.2 THEN 'positive' WHEN sentiment_score < -0.2 THEN 'negative'
        WHEN sentiment_score IS NULL THEN NULL ELSE 'neutral' END FROM filtered
      ${sourceTypeSelect}
      ${legacyScopeSelect}
      UNION ALL
      SELECT filtered.id, 'entity', lower(entity.canonical_name)
      FROM filtered
      JOIN mentions entity_mention ON ${linkedMentionJoin("entity_mention")}
      JOIN record_entity_links link ON link.subject_type = 'mention'
        AND link.subject_id = entity_mention.id
      JOIN intelligence_entities entity ON entity.id = link.entity_id AND entity.status = 'active'
      UNION ALL
      SELECT filtered.id, 'taxonomy', lower(COALESCE(tag.value, term.label))
      FROM filtered
      JOIN mentions tagged_mention ON ${linkedMentionJoin("tagged_mention")}
      JOIN record_tags tag ON tag.subject_type = 'mention' AND tag.subject_id = tagged_mention.id
      JOIN taxonomy_terms term ON term.id = tag.taxonomy_term_id AND term.status = 'active'
      WHERE tag.review_status = 'approved'
      UNION ALL
      SELECT filtered.id, profile.kind,
        lower(COALESCE(tag.value, term.label))
      FROM filtered
      JOIN mentions profile_mention ON ${linkedMentionJoin("profile_mention")}
      JOIN record_tags tag ON tag.subject_type = 'mention' AND tag.subject_id = profile_mention.id
      JOIN signal_taxonomy_profiles profile
        ON profile.id = tag.signal_taxonomy_profile_id
       AND profile.workspace_id = ${workspaceParameter}
       AND profile.status = 'active'
      JOIN taxonomy_terms term
        ON term.id = tag.taxonomy_term_id
       AND term.taxonomy_id = profile.taxonomy_id
       AND term.status = 'active'
      WHERE tag.review_status = 'approved'
      UNION ALL
      SELECT filtered.id, feature.feature_key, lower(trim(both '"' from feature.feature_value::text))
      FROM filtered
      JOIN mentions feature_mention ON ${linkedMentionJoin("feature_mention")}
      JOIN record_feature_values feature
        ON feature.subject_type = 'mention' AND feature.subject_id = feature_mention.id
      WHERE feature.feature_key = ANY(${featureParameter})
      UNION ALL
      SELECT latest.id, 'tb_polarity', lower(coding.item->>'polarity')
      FROM latest_tb_feature latest
      CROSS JOIN LATERAL jsonb_array_elements(COALESCE(latest.feature_value->'codings', '[]'::jsonb)) coding(item)
      UNION ALL
      SELECT latest.id, 'tb_layer', lower(coding.item->>'layer')
      FROM latest_tb_feature latest
      CROSS JOIN LATERAL jsonb_array_elements(COALESCE(latest.feature_value->'codings', '[]'::jsonb)) coding(item)
      UNION ALL
      SELECT latest.id, 'observed_signal', lower(signal.value)
      FROM latest_tb_feature latest
      CROSS JOIN LATERAL jsonb_array_elements(COALESCE(latest.feature_value->'codings', '[]'::jsonb)) coding(item)
      CROSS JOIN LATERAL jsonb_array_elements_text(COALESCE(coding.item->'emergent_tags', '[]'::jsonb)) signal(value)
    ), counted AS (
      SELECT dimension, key, COUNT(DISTINCT id)::int AS count,
        row_number() OVER (PARTITION BY dimension ORDER BY COUNT(DISTINCT id) DESC, key) AS position
      FROM facet_values
      WHERE key IS NOT NULL AND btrim(key) <> ''
      GROUP BY dimension, key
    )
    SELECT dimension, key, count FROM counted WHERE position <= 100
    ORDER BY dimension, count DESC, key
  `, params);
  return { result, filtersHash: predicate.filters_hash };
}

export async function readMetricStates(pool: Database, scope: Scope, filtersHash: string) {
  const ownership = operationalDbScope(scope);
  const workspace = scope.workspace;
  const states = await pool.query<{
    metric_key: string;
    metric_version: number;
    materialization_state: string;
    computed_at: Date;
    stale_after: Date | null;
  }>(`
    SELECT DISTINCT ON (metric_key, metric_version)
      metric_key, metric_version,
      CASE
        WHEN stale_after IS NOT NULL AND stale_after <= now() THEN 'stale'
        ELSE materialization_state
      END AS materialization_state,
      computed_at, stale_after
    FROM metric_materializations
    WHERE workspace_id = $1::uuid
      AND ${ownership.materializationSql("metric_materializations", 2)}
      AND filters_hash = $3
      AND (cache_scope <> 'ad_hoc' OR expires_at > now())
    ORDER BY metric_key, metric_version, computed_at DESC
  `, [workspace.id, ownership.id, filtersHash]);
  const interpretationStates = await pool.query<{
    metric_group_key: string;
    state: string;
    reason: string | null;
    evaluated_at: Date;
  }>(`
    SELECT metric_group_key, state, reason, evaluated_at
    FROM signal_interpretation_freshness
    WHERE workspace_id = $1::uuid AND filters_hash = $3
      AND ${ownership.interpretationScopeSql("data_scope", 2)}
  `, [workspace.id, ownership.id, filtersHash]);
  return { states, interpretationStates };
}

export async function readInterpretations(pool: Database, scope: Scope, filtersHash: string, isInternalUser: boolean) {
  const ownership = operationalDbScope(scope);
  const workspace = scope.workspace;
  return pool.query<{
    metric_group_key: string;
    metric_group_version: number;
    status: string;
    review_status: string;
    generated_by: string;
    data_watermark_hash: string;
    data_scope: JsonRecord;
    content: JsonRecord;
    created_at: Date;
  }>(`
    SELECT DISTINCT ON (interpretation.metric_group_key)
      interpretation.metric_group_key, interpretation.metric_group_version,
      CASE
        WHEN freshness.data_watermark_hash IS DISTINCT FROM interpretation.data_watermark_hash
          THEN 'stale'
        ELSE interpretation.status
      END AS status,
      interpretation.review_status, interpretation.generated_by,
      interpretation.data_watermark_hash, interpretation.data_scope,
      interpretation.content, interpretation.created_at
    FROM metric_interpretations interpretation
    LEFT JOIN signal_interpretation_freshness freshness
      ON freshness.latest_interpretation_id = interpretation.id
    WHERE interpretation.workspace_id = $1::uuid
      AND ${ownership.interpretationRowSql("interpretation", 2)}
      AND interpretation.filters_hash = $3
      AND (
        interpretation.review_status IN ('auto_published', 'approved')
        OR $4::boolean = true
      )
    ORDER BY interpretation.metric_group_key, interpretation.created_at DESC, interpretation.id
  `, [workspace.id, ownership.id, filtersHash, isInternalUser]);
}

export async function readCanonicalMention(pool: Database, workspace: Workspace, mentionId: string) {
  return pool.query<{
    canonical_mention_id: string;
    occurred_on: string;
  }>(
    `SELECT
       canonical.id::text AS canonical_mention_id,
       (canonical.published_at AT TIME ZONE $3)::date::text AS occurred_on
     FROM mentions requested
     JOIN mentions canonical
       ON canonical.id = COALESCE(requested.canonical_mention_id, requested.id)
      AND canonical.workspace_id = requested.workspace_id
     WHERE requested.workspace_id = $1::uuid
       AND requested.id = $2::uuid
       AND canonical.canonical_mention_id = canonical.id
     LIMIT 1`,
    [workspace.id, mentionId, workspace.timezone]
  );
}

export async function readScopedMention(pool: Database, scope: Scope, mentionId: string) {
  const ownership = operationalDbScope(scope);
  const workspace = scope.workspace;
  return pool.query<{
    canonical_mention_id: string;
    occurred_on: string;
  }>(
    `SELECT
       canonical.id::text AS canonical_mention_id,
       (canonical.published_at AT TIME ZONE $3)::date::text AS occurred_on
     FROM mentions requested
     JOIN mentions canonical
       ON canonical.id = COALESCE(requested.canonical_mention_id, requested.id)
      AND canonical.workspace_id = requested.workspace_id
     WHERE requested.workspace_id = $1::uuid
       AND requested.id = $2::uuid
       AND ${ownership.mentionSql("canonical", 4)}
     LIMIT 1`,
    [workspace.id, mentionId, workspace.timezone, ownership.id]
  );
}

export async function readWorkspaceLineage(pool: Database, scope: Scope, filtersHash: string, metricKey?: string | null) {
  const ownership = operationalDbScope(scope);
  const params: unknown[] = [scope.workspace.id, ownership.id, filtersHash];
  const metricPredicate = metricKey ? `AND materialization.metric_key = $4` : "";
  if (metricKey) {
    params.push(metricKey);
  }
  return pool.query<{
    materialization_key: string;
    metric_key: string;
    metric_version: number;
    formula_hash: string | null;
    data_watermark_hash: string;
    materialization_state: string;
    quality_state: string;
    computed_at: Date;
  }>(`
    SELECT materialization.materialization_key, materialization.metric_key,
      materialization.metric_version, definition.formula_hash,
      materialization.data_watermark_hash,
      CASE
        WHEN materialization.stale_after IS NOT NULL AND materialization.stale_after <= now() THEN 'stale'
        ELSE materialization.materialization_state
      END AS materialization_state,
      materialization.quality_state, materialization.computed_at
    FROM metric_materializations materialization
    JOIN metric_definitions definition ON definition.id = materialization.metric_definition_id
    WHERE materialization.workspace_id = $1::uuid
      AND ${ownership.materializationSql("materialization", 2)}
      AND materialization.filters_hash = $3
      AND (materialization.cache_scope <> 'ad_hoc' OR materialization.expires_at > now())
      ${metricPredicate}
    ORDER BY materialization.metric_key, materialization.period_start
    LIMIT 500
  `, params);
}

export async function readStoredMaterialization(pool: Database, scope: Scope, filter: SignalFilterV1, metricKey: string, metricVersion: number) {
  const ownership = operationalDbScope(scope);
  const predicate = buildSignalOperationalMentionReadPredicateV1(scope, filter);
  return pool.query<SignalServingMaterializationRowV1>(`
    SELECT metric_key, metric_version, metric_group_key,
      period_start::text, period_end::text, value, denominator, sample_size,
      typed_payload, materialization_state, quality_state, data_watermark,
      data_watermark_hash, computed_at, stale_after
    FROM metric_materializations
    WHERE workspace_id = $1::uuid
      AND ${ownership.materializationSql("metric_materializations", 2)}
      AND metric_key = $3 AND metric_version = $4
      AND filters_hash = $5 AND granularity = $6
      AND (cache_scope <> 'ad_hoc' OR expires_at > now())
    ORDER BY period_start
  `, [scope.workspace.id, ownership.id, metricKey, metricVersion, predicate.filters_hash, filter.granularity]);
}

export async function readLiveMaterialization(pool: Database, scope: Scope, filter: SignalFilterV1, metric: SignalMetricDefinitionV1) {
  const workspace = scope.workspace;
  const ownership = operationalDbScope(scope);
  const materializationScope = operationalMaterializationScopeV1(scope);
  const plan = buildSignalMetricMaterializationPlanV1({
    metric_key: metric.key,
    metric_version: metric.version,
    filter,
    ...(materializationScope.kind === "governed_population"
      ? { population_id: materializationScope.population_id }
      : { study_corpus_ids: [materializationScope.study_corpus_id] }),
    workspace_id: workspace.id
  });
  return Promise.all([
    pool.query<SignalMaterializationRowV1>(plan.sql, plan.params),
    pool.query<LiveWatermarkRow>(`
      SELECT corpus_revision, last_source_sync_run_id::text,
        last_import_batch_id::text, max_observed_at, accepted_at,
        materialized_at, data_freshness_state, stale_after
      FROM signal_data_watermarks
      WHERE workspace_id = $1::uuid
        AND ${ownership.watermarkSql("signal_data_watermarks", 2)}
      ORDER BY accepted_at DESC, id
    `, [workspace.id, ownership.id])
  ]);
}
