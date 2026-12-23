import type { Pool } from "pg";

type Reader = Pick<Pool, "query">;

export function readLatestCompositeAnalyses(pool: Reader, corpusId: string, methodologySlugs: string[]) {
  return pool.query<{
    methodology_slug: string;
    engine_analysis_id: string;
    status: string | null;
    current_step: string | null;
    meta_json: unknown;
    used_fixture_coding: boolean;
  }>(
    `
      SELECT DISTINCT ON (ea.methodology_slug)
        ea.methodology_slug,
        ea.id::text AS engine_analysis_id,
        ea.status,
        ea.current_step,
        ea.meta_json,
        EXISTS (
          SELECT 1
          FROM engine_cost_events ece
          WHERE ece.engine_analysis_id = ea.id
            AND ece.provider = 'fixture'
        ) AS used_fixture_coding
      FROM engine_analyses ea
      WHERE ea.study_corpus_id = $1
        AND ea.methodology_slug = ANY($2::text[])
      ORDER BY ea.methodology_slug, ea.created_at DESC
    `,
    [corpusId, methodologySlugs]
  );
}

export async function createGovernedPopulationSnapshot(pool: Reader, args: {
  corpusId: string;
  brandId: string | null;
  themeId: string | null;
  label: string;
  kind: "manual" | "approval";
  userId: string | null;
  scores?: unknown;
}) {
  const capability = await pool.query<{ available: boolean; authorized: boolean }>(`
    SELECT to_regprocedure(
      'create_signal_workspace_population_snapshot(uuid,uuid,uuid,text,text,uuid,jsonb)'
    ) IS NOT NULL AS available,
    EXISTS (
      SELECT 1 FROM study_corpora
      WHERE id = $1 AND brand_id IS NOT DISTINCT FROM $2::uuid AND theme_id IS NOT DISTINCT FROM $3::uuid
    ) AS authorized
  `, [args.corpusId, args.brandId, args.themeId]);
  // A changed owner must never fall through to the non-governed snapshot path.
  if (!capability.rows[0]?.authorized) throw new Error("snapshot_scope_changed");
  if (!capability.rows[0]?.available) return null;

  const scope = await pool.query<{ workspace_id: string; population_id: string; matches: boolean }>(`
    SELECT membership.workspace_id::text, pointer.population_id::text,
      (workspace.brand_id IS NOT DISTINCT FROM $2::uuid AND workspace.theme_id IS NOT DISTINCT FROM $3::uuid) AS matches
    FROM signal_workspace_corpora membership
    JOIN signal_workspaces workspace ON workspace.id = membership.workspace_id
    JOIN signal_workspace_population_pointers pointer
      ON pointer.workspace_id = membership.workspace_id
     AND pointer.purpose = 'operational'
    JOIN signal_population_definitions definition
      ON definition.id = pointer.population_id
     AND definition.workspace_id = pointer.workspace_id
     AND definition.status = 'active'
    WHERE membership.study_corpus_id = $1::uuid
      AND membership.valid_to IS NULL
    LIMIT 1
  `, [args.corpusId, args.brandId, args.themeId]);
  const resolved = scope.rows[0];
  if (!resolved) return null;
  if (!resolved.matches) throw new Error("snapshot_scope_changed");

  const created = await pool.query<{ snapshot_id: string; mention_count: number }>(`
    SELECT snapshot_id::text, mention_count
    FROM create_signal_workspace_population_snapshot(
      $1::uuid,
      $2::uuid,
      $3::uuid,
      $4::text,
      $5::text,
      $6::uuid,
      $7::jsonb
    )
  `, [
    resolved.workspace_id,
    resolved.population_id,
    args.corpusId,
    args.label,
    args.kind,
    args.userId,
    JSON.stringify(args.scores ?? null)
  ]);
  const snapshot = created.rows[0];
  return snapshot ? { id: snapshot.snapshot_id, mention_count: snapshot.mention_count } : null;
}

export type AnalysisArtifactNode = {
  id: string;
  artifact_key: string;
  artifact_type: string;
  source_entity_type: string | null;
  source_entity_id: string | null;
  title: string | null;
  summary: string | null;
  content: unknown;
  confidence: string | null;
  review_status: string;
  revision: number;
  position: number;
  metadata: unknown;
};

export type AnalysisArtifactEvidenceGroup = {
  id: string;
  artifact_id: string;
  group_key: string;
  role: string;
  label: string | null;
  summary: string | null;
  position: number;
  metadata: unknown;
};

export type AnalysisArtifactEvidenceLink = {
  id: string;
  evidence_group_id: string;
  source_type: string;
  source_id: string;
  relation_type: string;
  evidence_role: string;
  quote: string | null;
  locator: unknown;
  confidence: string | null;
  weight: string | null;
  position: number;
  metadata: unknown;
};

export type AnalysisArtifactRelation = {
  id: string;
  source_artifact_id: string;
  target_artifact_id: string;
  relation_type: string;
  position: number;
  metadata: unknown;
};

export type AnalysisArtifactGraph = {
  contract_version: "analysis-artifacts-v1";
  analysis_id: string;
  corpus_id: string;
  output_id: string | null;
  artifacts: AnalysisArtifactNode[];
  evidence_groups: AnalysisArtifactEvidenceGroup[];
  evidence_links: AnalysisArtifactEvidenceLink[];
  relations: AnalysisArtifactRelation[];
};

export async function loadAnalysisArtifactReviewHistory(pool: Reader, args: {
  corpusId: string;
  artifactId: string;
}) {
  const result = await pool.query<{
    id: string;
    artifact_id: string;
    reviewer_user_id: string | null;
    action: string;
    previous_status: string | null;
    next_status: string;
    patch: unknown;
    notes: string | null;
    created_at: string;
  }>(
    `SELECT
       event.id::text,
       event.artifact_id::text,
       event.reviewer_user_id::text,
       event.action,
       event.previous_status,
       event.next_status,
       event.patch,
       event.notes,
       event.created_at::text
     FROM analysis_artifact_review_events event
     JOIN analysis_artifacts artifact ON artifact.id = event.artifact_id
     WHERE artifact.study_corpus_id = $1::uuid
       AND (
         artifact.id = $2::uuid
         OR artifact.supersedes_artifact_id = $2::uuid
         OR EXISTS (
           SELECT 1
           FROM analysis_artifacts requested
           WHERE requested.id = $2::uuid
             AND requested.study_corpus_id = artifact.study_corpus_id
             AND requested.artifact_key = artifact.artifact_key
             AND requested.tb_analysis_id IS NOT DISTINCT FROM artifact.tb_analysis_id
             AND requested.engine_analysis_id IS NOT DISTINCT FROM artifact.engine_analysis_id
         )
       )
     ORDER BY event.created_at, event.id`,
    [args.corpusId, args.artifactId]
  );
  return result.rows;
}

/**
 * Internal loader only. Callers must authorize corpus/output access before use.
 * Passing outputId freezes the read to the exact artifact rows linked at publish.
 */
export async function loadTbAnalysisArtifactGraph(pool: Reader, args: {
  corpusId: string;
  analysisId: string;
  outputId?: string | null;
}): Promise<AnalysisArtifactGraph> {
  const outputId = args.outputId ?? null;
  const artifactScopeSql = outputId
    ? `AND EXISTS (
         SELECT 1
         FROM published_output_artifacts output_artifact
         JOIN published_outputs po ON po.id = output_artifact.published_output_id
           AND po.study_corpus_id = artifact.study_corpus_id
           AND po.tb_analysis_id = artifact.tb_analysis_id
         WHERE output_artifact.published_output_id = $3::uuid
           AND output_artifact.artifact_id = artifact.id
           AND output_artifact.artifact_revision = artifact.revision
       )`
    : "";
  const params = outputId
    ? [args.corpusId, args.analysisId, outputId]
    : [args.corpusId, args.analysisId];

  const artifactResult = await pool.query<AnalysisArtifactNode>(
    `SELECT
       artifact.id::text,
       artifact.artifact_key,
       artifact.artifact_type,
       artifact.source_entity_type,
       artifact.source_entity_id::text,
       artifact.title,
       artifact.summary,
       artifact.content,
       artifact.confidence,
       artifact.review_status,
       artifact.revision,
       artifact.position,
       artifact.metadata
     FROM analysis_artifacts artifact
     WHERE artifact.study_corpus_id = $1::uuid
       AND artifact.tb_analysis_id = $2::uuid
       ${artifactScopeSql}
     ORDER BY artifact.artifact_type, artifact.position, artifact.artifact_key`,
    params
  );
  const artifactIds = artifactResult.rows.map((artifact) => artifact.id);
  if (artifactIds.length === 0) {
    return {
      contract_version: "analysis-artifacts-v1",
      analysis_id: args.analysisId,
      corpus_id: args.corpusId,
      output_id: outputId,
      artifacts: [],
      evidence_groups: [],
      evidence_links: [],
      relations: []
    };
  }

  const [groupResult, linkResult, relationResult] = await Promise.all([
    pool.query<AnalysisArtifactEvidenceGroup>(
      `SELECT
         evidence_group.id::text,
         evidence_group.artifact_id::text,
         evidence_group.group_key,
         evidence_group.role,
         evidence_group.label,
         evidence_group.summary,
         evidence_group.position,
         evidence_group.metadata
       FROM analysis_evidence_groups evidence_group
       WHERE evidence_group.artifact_id = ANY($1::uuid[])
       ORDER BY evidence_group.artifact_id, evidence_group.position, evidence_group.group_key`,
      [artifactIds]
    ),
    pool.query<AnalysisArtifactEvidenceLink>(
      `SELECT
         evidence_link.id::text,
         evidence_link.evidence_group_id::text,
         evidence_link.source_type,
         evidence_link.source_id::text,
         evidence_link.relation_type,
         evidence_link.evidence_role,
         evidence_link.quote,
         evidence_link.locator,
         evidence_link.confidence,
         evidence_link.weight::text,
         evidence_link.position,
         evidence_link.metadata
       FROM analysis_evidence_links evidence_link
       JOIN analysis_evidence_groups evidence_group
         ON evidence_group.id = evidence_link.evidence_group_id
       WHERE evidence_group.artifact_id = ANY($1::uuid[])
       ORDER BY evidence_group.artifact_id, evidence_link.position, evidence_link.id`,
      [artifactIds]
    ),
    pool.query<AnalysisArtifactRelation>(
      `SELECT
         relation.id::text,
         relation.source_artifact_id::text,
         relation.target_artifact_id::text,
         relation.relation_type,
         relation.position,
         relation.metadata
       FROM analysis_artifact_relations relation
       WHERE relation.source_artifact_id = ANY($1::uuid[])
         AND relation.target_artifact_id = ANY($1::uuid[])
       ORDER BY relation.source_artifact_id, relation.position, relation.target_artifact_id`,
      [artifactIds]
    )
  ]);

  return {
    contract_version: "analysis-artifacts-v1",
    analysis_id: args.analysisId,
    corpus_id: args.corpusId,
    output_id: outputId,
    artifacts: artifactResult.rows,
    evidence_groups: groupResult.rows,
    evidence_links: linkResult.rows,
    relations: relationResult.rows
  };
}

type PersistedInsightRow = {
  insight_id: string;
  kind: string;
  title: string;
  summary: string;
  finding_ids: string[] | null;
  data_basis: string[] | null;
  source_breakdown: unknown;
  evidence_quotes: string[] | null;
  confidence: string;
};

type PersistedOpenSignalRow = {
  signal_id: string;
  title: string;
  signal_type: string;
  why_it_matters: string;
  tags: string[] | null;
  evidence_count: number;
  source_breakdown: unknown;
  evidence_quotes: string[] | null;
  confidence: string;
};

type PersistedStrategicOpportunityRow = {
  opportunity_id: string;
  title: string;
  decision: string;
  why_now: string;
  level: string;
  source_mix: string[] | null;
  related_finding_ids: string[] | null;
  evidence_summary: string;
  what_to_do: string;
  success_signal: string;
  confidence: string;
};

type PersistedActionStudioRow = {
  action_id: string;
  target_team: string;
  kind: string;
  title: string;
  finding_ids: string[] | null;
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
};

export async function readPersistedIntelligence(pool: Reader, corpusId: string, tbAnalysisId: string) {
  const [insights, openSignals, strategicOpportunities, actionStudio] = await Promise.all([
    pool.query<PersistedInsightRow>(
      `
        SELECT
          insight_id,
          kind,
          title,
          summary,
          finding_ids,
          data_basis,
          source_breakdown,
          evidence_quotes,
          confidence
        FROM tb_insights
        WHERE tb_analysis_id = $1
          AND EXISTS (SELECT 1 FROM tb_analyses WHERE id = $1 AND study_corpus_id = $2)
        ORDER BY position ASC, created_at ASC
      `,
      [tbAnalysisId, corpusId]
    ),
    pool.query<PersistedOpenSignalRow>(
      `
        SELECT
          signal_id,
          title,
          signal_type,
          why_it_matters,
          tags,
          evidence_count,
          source_breakdown,
          evidence_quotes,
          confidence
        FROM tb_open_signals
        WHERE tb_analysis_id = $1
          AND EXISTS (SELECT 1 FROM tb_analyses WHERE id = $1 AND study_corpus_id = $2)
        ORDER BY position ASC, created_at ASC
      `,
      [tbAnalysisId, corpusId]
    ),
    pool.query<PersistedStrategicOpportunityRow>(
      `
        SELECT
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
          opportunity.confidence
        FROM tb_strategic_opportunities opportunity
        WHERE opportunity.tb_analysis_id = $1
          AND EXISTS (SELECT 1 FROM tb_analyses WHERE id = $1 AND study_corpus_id = $2)
        ORDER BY opportunity.position ASC, opportunity.created_at ASC
      `,
      [tbAnalysisId, corpusId]
    ),
    pool.query<PersistedActionStudioRow>(
      `
        SELECT
          action.action_id,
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
          action.priority_rank
        FROM tb_action_studio action
        LEFT JOIN tb_findings primary_finding
          ON primary_finding.id = action.primary_finding_id
         AND primary_finding.tb_analysis_id = action.tb_analysis_id
        WHERE action.tb_analysis_id = $1
          AND EXISTS (SELECT 1 FROM tb_analyses WHERE id = $1 AND study_corpus_id = $2)
        ORDER BY action.priority_rank ASC, action.created_at ASC
      `,
      [tbAnalysisId, corpusId]
    )
  ]);

  return { insights, openSignals, strategicOpportunities, actionStudio };
}

type SemanticMatchRow = {
  source_type: "knowledge_source" | "mention";
  source_id: string | null;
  mention_id: string | null;
  title: string | null;
  text: string;
  similarity: number;
  platform: string | null;
  published_at: string | null;
  metadata: unknown;
};

export function readSignalSemanticContext(pool: Reader, args: {
  outputId: string;
  corpusId: string;
  embedding: string;
  limit: number;
  embeddingModel: string;
}, liveStore: boolean) {
  return pool.query<SemanticMatchRow>(
    buildSignalSemanticContextSql({ liveStore }),
    [args.outputId, args.embedding, args.limit, args.embeddingModel, args.corpusId]
  );
}

export function buildSignalSemanticContextSql({ liveStore }: { liveStore: boolean }) {
  const mentionEvidenceClause = liveStore
    ? `
            EXISTS (
              SELECT 1
              FROM signal_observations so
              JOIN signal_observation_evidence soe ON soe.signal_observation_id = so.id
              WHERE so.published_output_id = os.output_id
                AND soe.mention_id = se.mention_id
            )
            OR (
              os.snapshot_id IS NOT NULL
              AND EXISTS (
                SELECT 1
                FROM corpus_snapshot_mentions csm
                WHERE csm.snapshot_id = os.snapshot_id
                  AND csm.mention_id = se.mention_id
              )
            )
      `
    : `
            os.snapshot_id IS NOT NULL
            AND EXISTS (
              SELECT 1
              FROM corpus_snapshot_mentions csm
              WHERE csm.snapshot_id = os.snapshot_id
                AND csm.mention_id = se.mention_id
            )
      `;

  return `
      WITH output_scope AS (
        SELECT
          po.id AS output_id,
          po.study_corpus_id,
          base.id AS base_corpus_id,
          COALESCE(b.organization_id, theme.organization_id) AS organization_id,
          po.brand_id,
          po.theme_id,
          ta.snapshot_id
        FROM published_outputs po
        JOIN study_corpora sc ON sc.id = po.study_corpus_id
        LEFT JOIN brands b ON b.id = sc.brand_id
        LEFT JOIN themes theme ON theme.id = sc.theme_id
        LEFT JOIN study_corpora base ON base.id = sc.base_corpus_id
          AND base.brand_id IS NOT DISTINCT FROM sc.brand_id
          AND base.theme_id IS NOT DISTINCT FROM sc.theme_id
        LEFT JOIN tb_analyses ta ON ta.id = po.tb_analysis_id AND ta.study_corpus_id = sc.id
        WHERE po.id = $1::uuid
          AND po.study_corpus_id = $5::uuid
          AND po.brand_id IS NOT DISTINCT FROM sc.brand_id
          AND po.theme_id IS NOT DISTINCT FROM sc.theme_id
          AND po.status = 'published'
          AND po.archived_at IS NULL
        LIMIT 1
      ),
      ranked AS (
        SELECT
          se.scope_type AS source_type,
          se.source_id,
          se.mention_id,
          se.chunk_text AS text,
          se.metadata,
          1 - (se.embedding <=> $2::vector) AS similarity
        FROM semantic_embeddings se
        CROSS JOIN output_scope os
        WHERE se.embedding_model = $4
          AND (se.organization_id IS NULL OR se.organization_id = os.organization_id)
          AND (se.brand_id IS NULL OR se.brand_id = os.brand_id)
          AND se.study_corpus_id = ANY(array_remove(ARRAY[os.study_corpus_id, os.base_corpus_id], NULL)::uuid[])
          AND (
            (se.scope_type = 'knowledge_source' AND se.mention_id IS NULL AND EXISTS (
              SELECT 1 FROM brand_knowledge_sources src
              WHERE src.id = se.source_id
                AND (src.study_corpus_id IS NULL OR src.study_corpus_id = se.study_corpus_id)
                AND (src.brand_id IS NULL OR src.brand_id = os.brand_id)
                AND (src.organization_id IS NULL OR src.organization_id = os.organization_id)
                AND (src.study_corpus_id IS NOT NULL OR src.brand_id IS NOT NULL OR src.organization_id IS NOT NULL)
            ))
            OR (
              se.scope_type = 'mention'
              AND EXISTS (SELECT 1 FROM mentions m WHERE m.id = se.mention_id AND m.study_corpus_id = se.study_corpus_id)
              AND (${mentionEvidenceClause})
            )
          )
        ORDER BY se.embedding <=> $2::vector
        LIMIT $3
      )
      SELECT
        r.source_type,
        r.source_id,
        r.mention_id,
        COALESCE(bks.title, m.title, r.metadata->>'title') AS title,
        r.text,
        r.similarity::float AS similarity,
        COALESCE(m.resolved_platform, m.platform) AS platform,
        m.published_at::text,
        r.metadata
      FROM ranked r
      LEFT JOIN brand_knowledge_sources bks ON r.source_type = 'knowledge_source' AND bks.id = r.source_id
      LEFT JOIN mentions m ON m.id = r.mention_id
      ORDER BY r.similarity DESC
    `;
}
