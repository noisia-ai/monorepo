import type { Pool } from "pg";
import {
  signalFiltersHashV1, SIGNAL_MONTHLY_INSIGHT_METRIC_GROUP_KEY,
  type SignalFilterV1
} from "@noisia/query-engine";
import { buildSignalOperationalMentionReadPredicateV1, type Scope } from "./studio-operational-scope";

type Reader = Pick<Pool, "query">;

function signalDateBucketSql(granularity: SignalFilterV1["granularity"], timezoneParameter: string) {
  return `date_trunc('${granularity}', m.published_at AT TIME ZONE ${timezoneParameter})::date`;
}

function signalPeriodStartSql(granularity: SignalFilterV1["granularity"], parameter: string) {
  return `date_trunc('${granularity}', ${parameter}::date)::date`;
}

function safeNumericSql(expression: string) {
  return `CASE
    WHEN replace(trim(COALESCE(${expression}, '')), ',', '') ~ '^[0-9]+(?:\\.[0-9]+)?$'
      THEN replace(trim(${expression}), ',', '')::numeric
    ELSE 0::numeric
  END`;
}

function interactionTotalSql() {
  const reportedTotal = safeNumericSql(
    "COALESCE(NULLIF(m.raw_metadata->'row'->>'total interactions', ''), NULLIF(m.raw_metadata->'row'->>'interactions', ''), NULLIF(m.engagement->>'interactions', ''))"
  );
  const observedComponents = ["likes", "comments", "shares", "reposts", "saves"]
    .map((key) => safeNumericSql(`m.engagement->>'${key}'`))
    .join(" + ");
  return `COALESCE(NULLIF(${reportedTotal}, 0), (${observedComponents}), 0::numeric)`;
}

function rebasePredicateParameters(sql: string, offset: number) {
  if (offset === 0) return sql;
  return sql.replace(/\$(\d+)/gu, (_match, rawIndex: string) => (
    `$${Number(rawIndex) + offset}`
  ));
}

export function readMonthlyCoverage(pool: Reader, workspaceId: string, corpus: { id: string }) {
  return pool.query<{
    date_from: string | null;
    date_through: string | null;
    mentions: string | number;
  }>(`
    SELECT
      min(published_at)::date::text AS date_from,
      max(published_at)::date::text AS date_through,
      count(*)::int AS mentions
    FROM mentions
    WHERE study_corpus_id = $1::uuid AND workspace_id = $2::uuid
      AND inclusion_status = 'included'
  `, [corpus.id, workspaceId]);
}

export function readConversationWindow(pool: Reader, scope: Scope, filter: SignalFilterV1) {
  const predicate = buildSignalOperationalMentionReadPredicateV1(scope, filter);
  const timezoneParameter = `$${predicate.params.length + 1}`;
  const startParameter = `$${predicate.params.length + 2}`;
  const endParameter = `$${predicate.params.length + 3}`;
  const bucket = signalDateBucketSql(filter.granularity, timezoneParameter);
  const periodStart = signalPeriodStartSql(filter.granularity, startParameter);
  const periodEnd = signalPeriodStartSql(filter.granularity, endParameter);
  const periodStep = filter.granularity === "day"
    ? "1 day"
    : filter.granularity === "week"
      ? "1 week"
      : "1 month";
  const interactions = interactionTotalSql();
  const views = safeNumericSql(
    "COALESCE(NULLIF(m.raw_metadata->'row'->>'views', ''), NULLIF(m.engagement->>'views', ''))"
  );

  return pool.query<{
    period_start: string;
    mentions: string | number;
    conversations: string | number;
    root_posts: string | number;
    comments: string | number;
    positive: string | number;
    neutral: string | number;
    negative: string | number;
    classified: string | number;
    total_mentions: string | number;
    total_conversations: string | number;
    total_root_posts: string | number;
    total_comments: string | number;
    total_classified: string | number;
    total_interactions: string | number;
    median_interactions: string | number;
    p90_interactions: string | number;
    active_root_posts: string | number;
    total_views: string | number;
    viewed_root_posts: string | number;
  }>(`
    WITH scoped AS (
      SELECT
        m.id,
        ${bucket} AS period_start,
        COALESCE(NULLIF(m.raw_metadata->'row'->>'thread id', ''), m.id::text) AS thread_key,
        lower(COALESCE(NULLIF(m.content_type, ''), NULLIF(m.raw_metadata->'row'->>'specific type', ''), 'unknown')) = 'comment' AS is_comment,
        CASE
          WHEN m.sentiment_score > 0.2 THEN 'positive'
          WHEN m.sentiment_score < -0.2 THEN 'negative'
          WHEN m.sentiment_score IS NULL THEN NULL
          ELSE 'neutral'
        END AS sentiment,
        ${interactions} AS interactions,
        ${views} AS views
      FROM mentions m
      WHERE ${predicate.sql}
    ),
    periods AS (
      SELECT generate_series(
        ${periodStart},
        ${periodEnd},
        interval '${periodStep}'
      )::date AS period_start
    ),
    period_metrics AS (
      SELECT
        period_start,
        count(*)::int AS mentions,
        count(DISTINCT thread_key)::int AS conversations,
        count(*) FILTER (WHERE NOT is_comment)::int AS root_posts,
        count(*) FILTER (WHERE is_comment)::int AS comments,
        count(*) FILTER (WHERE sentiment = 'positive')::int AS positive,
        count(*) FILTER (WHERE sentiment = 'neutral')::int AS neutral,
        count(*) FILTER (WHERE sentiment = 'negative')::int AS negative,
        count(*) FILTER (WHERE sentiment IS NOT NULL)::int AS classified
      FROM scoped
      GROUP BY period_start
    ),
    window_metrics AS (
      SELECT
        count(*)::int AS total_mentions,
        count(DISTINCT thread_key)::int AS total_conversations,
        count(*) FILTER (WHERE NOT is_comment)::int AS total_root_posts,
        count(*) FILTER (WHERE is_comment)::int AS total_comments,
        count(*) FILTER (WHERE sentiment IS NOT NULL)::int AS total_classified,
        COALESCE(sum(interactions) FILTER (WHERE NOT is_comment), 0)::float8 AS total_interactions,
        COALESCE(percentile_cont(0.5) WITHIN GROUP (ORDER BY interactions) FILTER (WHERE NOT is_comment), 0)::float8 AS median_interactions,
        COALESCE(percentile_cont(0.9) WITHIN GROUP (ORDER BY interactions) FILTER (WHERE NOT is_comment), 0)::float8 AS p90_interactions,
        count(*) FILTER (WHERE NOT is_comment AND interactions > 0)::int AS active_root_posts,
        COALESCE(sum(views) FILTER (WHERE NOT is_comment), 0)::float8 AS total_views,
        count(*) FILTER (WHERE NOT is_comment AND views > 0)::int AS viewed_root_posts
      FROM scoped
    )
    SELECT
      periods.period_start::text,
      COALESCE(period_metrics.mentions, 0)::int AS mentions,
      COALESCE(period_metrics.conversations, 0)::int AS conversations,
      COALESCE(period_metrics.root_posts, 0)::int AS root_posts,
      COALESCE(period_metrics.comments, 0)::int AS comments,
      COALESCE(period_metrics.positive, 0)::int AS positive,
      COALESCE(period_metrics.neutral, 0)::int AS neutral,
      COALESCE(period_metrics.negative, 0)::int AS negative,
      COALESCE(period_metrics.classified, 0)::int AS classified,
      window_metrics.*
    FROM periods
    LEFT JOIN period_metrics USING (period_start)
    CROSS JOIN window_metrics
    ORDER BY periods.period_start
  `, [
    ...predicate.params,
    filter.timezone,
    filter.date_range.start,
    filter.date_range.end
  ]);
}

export function readConversationDrivers(pool: Reader, scope: Scope, filter: SignalFilterV1, evidenceReadScope?: Scope) {
  const predicate = buildSignalOperationalMentionReadPredicateV1(scope, filter);
  if (evidenceReadScope && evidenceReadScope.workspace.id !== scope.workspace.id) {
    throw new Error("workspace_scope_mismatch");
  }
  const evidencePredicate = evidenceReadScope
    ? buildSignalOperationalMentionReadPredicateV1(
        evidenceReadScope,
        filter
      )
    : null;
  const evidenceSql = evidencePredicate
    ? rebasePredicateParameters(
        evidencePredicate.sql.replace(/\bm\./gu, "evidence_mention."),
        predicate.params.length
      )
    : null;
  const queryParams = [
    ...predicate.params,
    ...(evidencePredicate?.params ?? [])
  ];
  const limitParameter = `$${queryParams.length + 1}`;
  const interactions = interactionTotalSql();
  const views = safeNumericSql(
    "COALESCE(NULLIF(m.raw_metadata->'row'->>'views', ''), NULLIF(m.engagement->>'views', ''))"
  );
  return pool.query<{
    id: string;
    title: string | null;
    text: string;
    url: string | null;
    platform: string;
    mention_count: string | number;
    root_post_count: string | number;
    comment_count: string | number;
    interaction_count: string | number;
    view_count: string | number;
  }>(`
    WITH scoped AS (
      SELECT
        m.id,
        m.published_at,
        m.title,
        COALESCE(NULLIF(m.text_snippet, ''), left(m.text_clean, 420), '') AS text,
        m.url,
        COALESCE(NULLIF(m.resolved_platform, ''), NULLIF(m.platform, ''), 'unknown') AS platform,
        COALESCE(NULLIF(m.raw_metadata->'row'->>'thread id', ''), m.id::text) AS thread_key,
        lower(COALESCE(NULLIF(m.content_type, ''), NULLIF(m.raw_metadata->'row'->>'specific type', ''), 'unknown')) = 'comment' AS is_comment,
        ${interactions} AS interactions,
        ${views} AS views
      FROM mentions m
      WHERE ${predicate.sql}
    ),
    evidence_scoped AS (
      SELECT scoped.*
      FROM scoped
      ${evidenceSql
        ? "JOIN mentions evidence_mention ON evidence_mention.id = scoped.id"
        : ""}
      WHERE ${evidenceSql ?? "true"}
    ),
    summaries AS (
      SELECT
        thread_key,
        count(*)::int AS mention_count,
        count(*) FILTER (WHERE NOT is_comment)::int AS root_post_count,
        count(*) FILTER (WHERE is_comment)::int AS comment_count,
        COALESCE(sum(interactions) FILTER (WHERE NOT is_comment), 0)::float8 AS interaction_count,
        COALESCE(sum(views) FILTER (WHERE NOT is_comment), 0)::float8 AS view_count
      FROM scoped
      GROUP BY thread_key
    ),
    representatives AS (
      SELECT DISTINCT ON (thread_key)
        thread_key,
        id::text,
        title,
        text,
        url,
        platform
      FROM evidence_scoped
      ORDER BY thread_key, is_comment, published_at, id
    )
    SELECT
      representatives.id,
      representatives.title,
      representatives.text,
      representatives.url,
      representatives.platform,
      summaries.mention_count,
      summaries.root_post_count,
      summaries.comment_count,
      summaries.interaction_count,
      summaries.view_count
    FROM summaries
    JOIN representatives USING (thread_key)
    ORDER BY summaries.mention_count DESC, summaries.comment_count DESC, representatives.id
    LIMIT ${limitParameter}::int
  `, [...queryParams, 6]);
}

export function readConversationHighlights(pool: Reader, scope: Scope, filter: SignalFilterV1, evidenceReadScope?: Scope) {
  const predicate = buildSignalOperationalMentionReadPredicateV1(scope, filter);
  if (evidenceReadScope && evidenceReadScope.workspace.id !== scope.workspace.id) {
    throw new Error("workspace_scope_mismatch");
  }
  const evidencePredicate = evidenceReadScope
    ? buildSignalOperationalMentionReadPredicateV1(
        evidenceReadScope,
        filter
      )
    : null;
  const evidenceSql = evidencePredicate
    ? rebasePredicateParameters(evidencePredicate.sql, predicate.params.length)
    : null;

  return pool.query<{
    id: string;
    occurred_at: Date;
    title: string | null;
    text: string;
    url: string | null;
    platform: string | null;
    sentiment: string | number;
    engagement: Record<string, unknown> | null;
  }>(`
    SELECT id::text,
      published_at AS occurred_at,
      title,
      COALESCE(NULLIF(text_snippet, ''), left(text_clean, 420)) AS text,
      url,
      COALESCE(NULLIF(resolved_platform, ''), platform, 'unknown') AS platform,
      sentiment_score AS sentiment,
      engagement
    FROM mentions m
    WHERE ${predicate.sql}
      ${evidenceSql ? `AND (${evidenceSql})` : ""}
      AND sentiment_score IS NOT NULL
    ORDER BY published_at DESC, id
    LIMIT 500
  `, [...predicate.params, ...(evidencePredicate?.params ?? [])]);
}

export function readMonthlyPlatformMix(pool: Reader, scope: Scope, filter: SignalFilterV1) {
  const predicate = buildSignalOperationalMentionReadPredicateV1(scope, filter);
  return pool.query<{ key: string; value: string | number }>(`
    SELECT
      COALESCE(NULLIF(m.resolved_platform, ''), NULLIF(m.platform, ''), 'unknown') AS key,
      count(*)::int AS value
    FROM mentions m
    WHERE ${predicate.sql}
    GROUP BY 1
    ORDER BY count(*) DESC, 1
    LIMIT 7
  `, predicate.params);
}

export function readInsightEditorial(pool: Reader, input: {
  workspace: { id: string };
  readScope: Scope;
  filter: SignalFilterV1;
}) {
  if (input.workspace.id !== input.readScope.workspace.id) return null;
  const scopePredicate = input.readScope.visibleSource === "governed_population"
    ? "interpretation.data_scope->>'population_id' = $2::text"
    : "interpretation.study_corpus_id = $2::uuid";
  const scopeId = input.readScope.visibleSource === "governed_population"
    ? input.readScope.population?.id
    : input.readScope.legacyCorpus?.id;
  if (!scopeId) return null;
  return pool.query<{ content: unknown }>(`
      SELECT interpretation.content
      FROM metric_interpretations interpretation
      WHERE interpretation.workspace_id = $1::uuid
        AND ${scopePredicate}
        AND interpretation.metric_group_key = $3
        AND interpretation.filters_hash = $4
        AND interpretation.status = 'fresh'
        AND interpretation.review_status IN ('auto_published', 'approved')
        AND interpretation.generated_by = 'claude'
      ORDER BY interpretation.revision DESC, interpretation.created_at DESC
      LIMIT 1
    `, [
      input.workspace.id,
      scopeId,
      SIGNAL_MONTHLY_INSIGHT_METRIC_GROUP_KEY,
      signalFiltersHashV1(input.filter)
    ]);
}

export function readInsightContext(pool: Reader, workspace: {
  id: string;
  subject: { type: string; id: string };
}, scope: Scope) {
  if (scope.workspace.id !== workspace.id) throw new Error("workspace_scope_mismatch");
  const corpusId = scope.legacyCorpus?.id ?? null;
  const briefScopeSql = scope.visibleSource === "governed_population"
    ? ""
    : "AND brief.study_corpus_id = $2::uuid";
  const assertionCorpusSql = scope.visibleSource === "governed_population"
    ? "false"
    : "(link.target_type = 'study_corpus' AND link.target_id = $2::uuid)";
  const subjectColumn = workspace.subject.type === "brand" ? "brand_id" : "theme_id";
  return pool.query<{
      objectives: string | number;
      briefs: string | number;
      audiences: string | number;
      approved_assertions: string | number;
    }>(`
      WITH profiles AS (
        SELECT id
        FROM brand_os_profiles
        WHERE ${subjectColumn} = (
          SELECT ${subjectColumn} FROM signal_workspaces WHERE id = $1::uuid
        )
          AND status = 'active'
      ),
      briefs AS (
        SELECT brief.id, brief.objective_id, brief.knowledge_source_id
        FROM brand_os_briefs brief
        WHERE brief.brand_os_profile_id IN (SELECT id FROM profiles)
          ${briefScopeSql}
          AND brief.status = 'active'
      ),
      relevant_assertions AS (
        SELECT DISTINCT assertion.id
        FROM knowledge_assertions assertion
        JOIN knowledge_assertion_links link
          ON link.knowledge_assertion_id = assertion.id
        WHERE assertion.status IN ('accepted', 'approved', 'active')
          AND (
            ${assertionCorpusSql}
            OR (link.target_type = 'brand_os_brief' AND link.target_id IN (SELECT id FROM briefs))
            OR (link.target_type = 'brand_os_objective' AND link.target_id IN (
              SELECT objective_id FROM briefs WHERE objective_id IS NOT NULL
            ))
          )
      )
      SELECT
        (SELECT count(*)::int FROM brand_os_objectives objective
          WHERE objective.brand_os_profile_id IN (SELECT id FROM profiles)
            AND objective.status = 'active') AS objectives,
        (SELECT count(*)::int FROM briefs) AS briefs,
        (SELECT count(*)::int FROM brand_os_audiences audience
          WHERE audience.brand_os_profile_id IN (SELECT id FROM profiles)
            AND audience.status = 'active') AS audiences,
        (SELECT count(*)::int FROM relevant_assertions) AS approved_assertions
    `, scope.visibleSource === "governed_population" ? [workspace.id] : [workspace.id, corpusId]);
}
