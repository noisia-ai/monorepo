import type { Pool } from "pg";

type Database = Pick<Pool, "query">;
type AnalysisScope = { workspaceId: string; analysisId: string };
export type SignalTbStrategicReviewScope = {
  study_corpus_id: string;
  snapshot_id: string;
  status: string;
  run_status: "needs_review" | "completed";
  failed_gates: number;
};


export function readStrategicStatus(pool: Database, args: AnalysisScope, contract: string) {
  return pool.query<{
    status: string;
    current_step: string;
    workspace_slug: string;
    cancel_requested_at: string | null;
    cancelled_at: string | null;
    last_heartbeat_at: string | null;
    authority_valid_until: string | null;
    provider: "anthropic";
    model_version: string;
    prompt_version: string;
    pricing_version: string;
    reserved_cost_usd: string;
    actual_cost_usd: string;
    hard_cap_usd: string;
    completed_steps: number;
    pending_steps: number;
    failed_steps: number;
    latest_pipeline_step: string | null;
    latest_step_status: string | null;
    latest_step_attempt: number | null;
    latest_dispatch_attempt: number | null;
    latest_error_code: string | null;
    failed_gates: number;
    release_ready: boolean;
  }>(
    `SELECT control.status,analysis.current_step,workspace.slug AS workspace_slug,
       control.cancel_requested_at::text,control.cancelled_at::text,
       control.last_heartbeat_at::text,control.reserved_cost_usd::text,
       control.authority_valid_until::text,control.provider,control.model_version,
       control.prompt_version,control.pricing_version,
       control.actual_cost_usd::text,control.hard_cap_usd::text,
       (SELECT count(*)::int FROM signal_strategic_step_outbox step
        WHERE step.run_control_id=control.id AND step.status='completed') AS completed_steps,
       (SELECT count(*)::int FROM signal_strategic_step_outbox step
        WHERE step.run_control_id=control.id
          AND step.status IN ('pending','dispatching','dispatched','running')) AS pending_steps,
       (SELECT count(*)::int FROM signal_strategic_step_outbox step
        WHERE step.run_control_id=control.id
          AND step.status IN ('failed','dead_letter')) AS failed_steps,
       latest.pipeline_step AS latest_pipeline_step,latest.status AS latest_step_status,
       latest.attempt AS latest_step_attempt,latest.dispatch_attempt AS latest_dispatch_attempt,
       CASE WHEN NULLIF(latest.last_error->>'code','') IS NULL THEN NULL
        ELSE left(regexp_replace(latest.last_error->>'code','[^a-zA-Z0-9._-]','','g'),120)
       END AS latest_error_code,
       (SELECT count(*)::int FROM tb_quality_gates gate
        WHERE gate.tb_analysis_id=analysis.id AND NOT gate.passed) AS failed_gates,
       (analysis.status IN ('approved_by_im','approved_by_kam')) AS release_ready
     FROM signal_strategic_run_controls control
     JOIN tb_analyses analysis ON analysis.id=control.tb_analysis_id
       AND analysis.workspace_id=control.workspace_id
     JOIN signal_workspaces workspace ON workspace.id=control.workspace_id
     LEFT JOIN LATERAL (
       SELECT step.pipeline_step,step.status,step.attempt,step.dispatch_attempt,step.last_error
       FROM signal_strategic_step_outbox step WHERE step.run_control_id=control.id
       ORDER BY step.created_at DESC,step.id DESC LIMIT 1
     ) latest ON true
     WHERE control.workspace_id=$1::uuid AND control.tb_analysis_id=$2::uuid
       AND analysis.strategic_contract_version=$3::text`,
    [args.workspaceId, args.analysisId, contract]
  );
}

export async function cancelStrategicRun(pool: Database, args: AnalysisScope & { actorUserId: string }) {
  const result = await pool.query<{ status: string }>(
    `SELECT request_signal_strategic_run_cancel_v1($1::uuid,$2::uuid,$3::uuid) AS status
     FROM users actor WHERE actor.id = $3::uuid AND actor.status = 'active' AND actor.user_type = 'noisia_internal'
       AND lower(trim(actor.primary_role::text)) IN ('noisia_admin','analyst','founder','admin','kam','insights_manager','ux_data_specialist')
       AND EXISTS (SELECT 1 FROM signal_strategic_run_controls control
         WHERE control.workspace_id = $1::uuid AND control.tb_analysis_id = $2::uuid)`,
    [args.workspaceId, args.analysisId, args.actorUserId]
  );
  // A prefilter miss must behave like a denial from the cancellation procedure.
  if (!result.rows[0]?.status) throw Object.assign(new Error("strategic_run_not_found"), { code: "42501" });
  return result;
}

export function readStrategicReview(pool: Database, args: AnalysisScope, report: string, contract: string) {
  return pool.query<SignalTbStrategicReviewScope>(
    `SELECT analysis.study_corpus_id::text, analysis.snapshot_id::text,
       analysis.status, control.status AS run_status,
       (SELECT count(*)::integer FROM tb_quality_gates gate
        WHERE gate.tb_analysis_id = analysis.id AND gate.passed = false) AS failed_gates
     FROM tb_analyses analysis
     JOIN signal_workspace_reports report
       ON report.workspace_id = analysis.workspace_id
      AND report.report_key = analysis.report_key
     JOIN signal_strategic_run_controls control
       ON control.workspace_id=analysis.workspace_id
      AND control.tb_analysis_id=analysis.id
      AND control.snapshot_id=analysis.snapshot_id
      AND control.status IN ('needs_review','completed')
     WHERE analysis.id = $1::uuid
       AND analysis.workspace_id = $2::uuid
      AND analysis.report_key = $3::text
      AND analysis.strategic_contract_version = $4::text`,
    [
      args.analysisId,
      args.workspaceId,
      report,
      contract
    ]
  );
}

export type SignalStrategicReleaseSummary = {
  release_id: string;
  study_corpus_id?: string;
  published_output_id?: string;
  report_key: string;
  report_revision?: number;
  release_key?: string;
  title: string;
  status: string;
  visibility?: string;
  period_start: string;
  period_end: string;
  corpus_revision?: number;
  snapshot_id?: string;
  comparison_base_analysis_id?: string | null;
  approved_at?: string | null;
  published_at: string | null;
  is_current: boolean;
  artifact_count?: number;
  temporal_metric_count?: number;
  movement_counts?: Record<string, number>;
  artifacts: Array<{
    artifact_id: string;
    artifact_key?: string;
    artifact_type: string;
    artifact_revision: number;
    title: string | null;
    summary: string | null;
    review_status?: string;
  }>;
};


export type ReleaseRow = Omit<
  SignalStrategicReleaseSummary,
  "is_current" | "artifact_count" | "temporal_metric_count"
> & {
  is_current: boolean;
  artifact_count: number | string;
  temporal_metric_count: number | string;
};

export async function readStrategicReleases(pool: Database, workspace: { id: string }, isInternalUser: boolean) {
  const hasReportIdentity = await hasReportIdentityColumns(pool);
  const reportIdentitySelect = hasReportIdentity
    ? "release.report_key, release.report_revision,"
    : "'triggers-barriers'::text AS report_key, 1::integer AS report_revision,";
  const reportCurrentJoin = hasReportIdentity
    ? `LEFT JOIN signal_workspace_report_current_releases report_current
         ON report_current.workspace_id = release.workspace_id
        AND report_current.report_key = release.report_key`
    : "";
  const currentReleaseExpression = hasReportIdentity
    ? `COALESCE(
         report_current.release_id = release.id,
         legacy_current.release_id = release.id,
         false
       )`
    : "COALESCE(legacy_current.release_id = release.id, false)";
  const result = await pool.query<ReleaseRow>(
    `SELECT
       release.id::text AS release_id,
       analysis.study_corpus_id::text,
       ${reportIdentitySelect}
       release.release_key,
       release.title,
       release.status,
       release.visibility,
       release.period_start::text,
       release.period_end::text,
       release.corpus_revision,
       release.snapshot_id::text,
       release.comparison_base_analysis_id::text,
       release.approved_at::text,
       release.published_at::text,
       ${currentReleaseExpression} AS is_current,
       (
         SELECT COUNT(*)::integer
         FROM signal_workspace_release_artifacts release_artifact
         WHERE release_artifact.release_id = release.id
           AND ($2::boolean OR release_artifact.visibility = 'client')
       ) AS artifact_count,
       (
         SELECT COUNT(*)::integer
         FROM tb_temporal_metrics metric
         WHERE metric.tb_analysis_id = release.tb_analysis_id
       ) AS temporal_metric_count,
       COALESCE((
         SELECT jsonb_object_agg(movement, movement_count ORDER BY movement)
         FROM (
           SELECT comparison.movement, COUNT(*)::integer AS movement_count
           FROM tb_finding_temporal_comparisons comparison
           WHERE comparison.tb_analysis_id = release.tb_analysis_id
           GROUP BY comparison.movement
         ) movement_summary
       ), '{}'::jsonb) AS movement_counts,
       COALESCE((
         SELECT jsonb_agg(
           jsonb_build_object(
             'artifact_id', artifact.id,
             'artifact_key', artifact.artifact_key,
             'artifact_type', artifact.artifact_type,
             'artifact_revision', release_artifact.artifact_revision,
             'title', artifact.title,
             'summary', artifact.summary,
             'review_status', artifact.review_status
           )
           ORDER BY release_artifact.position, artifact.artifact_key
         )
         FROM signal_workspace_release_artifacts release_artifact
         JOIN analysis_artifacts artifact ON artifact.id = release_artifact.artifact_id
         WHERE release_artifact.release_id = release.id
           AND artifact.revision = release_artifact.artifact_revision
           AND ($2::boolean OR release_artifact.visibility = 'client')
       ), '[]'::jsonb) AS artifacts
     FROM signal_workspace_releases release
     JOIN tb_analyses analysis ON analysis.id = release.tb_analysis_id AND analysis.snapshot_id = release.snapshot_id
     JOIN study_corpora owner ON owner.id = analysis.study_corpus_id
     JOIN signal_workspaces w ON w.id = release.workspace_id AND (w.brand_id = owner.brand_id OR w.theme_id = owner.theme_id)
     ${reportCurrentJoin}
     LEFT JOIN signal_workspace_current_releases legacy_current
       ON legacy_current.workspace_id = release.workspace_id
     WHERE release.workspace_id = $1::uuid
       AND ($2::boolean OR (release.status = 'published' AND release.visibility = 'client'))
     ORDER BY release.period_end DESC, release.created_at DESC, release.id`,
    [workspace.id, isInternalUser]
  );
  return result;
}

export async function hasReportIdentityColumns(pool: Database) {
  const result = await pool.query<{ available: boolean }>(`
    SELECT
      to_regclass('public.signal_workspace_report_current_releases') IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'signal_workspace_releases'
          AND column_name = 'report_key'
      )
      AND EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'signal_workspace_releases'
          AND column_name = 'report_revision'
      ) AS available
  `);
  return result.rows[0]?.available === true;
}

type CutSource = "workspace_release" | "published_output";
type Cut = { analysis_id: string; snapshot_id: string; study_corpus_id: string };
type Period = { start: string; end: string };

// A cut comes from a visibility-filtered workspace release or published output.
// Reject mixed ids before reading even aggregate counts or returning any action.
async function requireCut(pool: Database, cut: Cut) {
  const result = await pool.query(`SELECT 1 FROM tb_analyses a
    JOIN corpus_snapshots s ON s.id = a.snapshot_id AND s.study_corpus_id = a.study_corpus_id
    WHERE a.id = $1::uuid AND s.id = $2::uuid AND a.study_corpus_id = $3::uuid`,
  [cut.analysis_id, cut.snapshot_id, cut.study_corpus_id]);
  if (!result.rows.length) throw new Error("strategic_cut_unavailable");
}

type PublishedSignalActionRow = {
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

export type CutRow = {
  source: CutSource;
  source_id: string;
  output_id: string | null;
  analysis_id: string;
  snapshot_id: string;
  study_corpus_id: string;
  title: string;
  period_start: string | null;
  period_end: string | null;
  corpus_revision: number | string | null;
  published_at: string | null;
};

export type PeriodFindingMetric = {
  finding_id: string;
  frequency_mentions: number;
  intensity_score: string | null;
  evidence_count: number;
};

export function readCurrentRelease(pool: Database, workspaceId: string, hasReportIdentity: boolean, reportKey: string) {
  const reportCurrentJoin = hasReportIdentity
    ? `LEFT JOIN signal_workspace_report_current_releases current_release
         ON current_release.workspace_id = release.workspace_id
        AND current_release.report_key = release.report_key
        AND current_release.release_id = release.id`
    : `LEFT JOIN signal_workspace_current_releases current_release
         ON current_release.workspace_id = release.workspace_id
        AND current_release.release_id = release.id`;
  const reportFilter = hasReportIdentity ? "AND release.report_key = $2" : "";

  return pool.query<CutRow>(
    `SELECT
       'workspace_release'::text AS source,
       release.id::text AS source_id,
       NULL::text AS output_id,
       release.tb_analysis_id::text AS analysis_id,
       release.snapshot_id::text,
       analysis.study_corpus_id::text,
       release.title,
       release.period_start::text,
       release.period_end::text,
       release.corpus_revision,
       release.published_at::text
     FROM signal_workspace_releases release
     JOIN tb_analyses analysis ON analysis.id = release.tb_analysis_id AND analysis.snapshot_id = release.snapshot_id
     JOIN study_corpora owner ON owner.id = analysis.study_corpus_id
     JOIN signal_workspaces w ON w.id = release.workspace_id AND (w.brand_id = owner.brand_id OR w.theme_id = owner.theme_id)
     ${reportCurrentJoin}
     WHERE release.workspace_id = $1::uuid
       ${reportFilter}
       AND release.status = 'published'
       AND release.visibility = 'client'
     ORDER BY (current_release.release_id IS NOT NULL) DESC,
       release.period_end DESC, release.published_at DESC NULLS LAST, release.id
     LIMIT 1`,
    hasReportIdentity ? [workspaceId, reportKey] : [workspaceId]
  );
}

export function readPublishedCut(pool: Database, workspaceId: string, corpusId: string, contract: string) {
  return pool.query<CutRow>(
    `SELECT
       'published_output'::text AS source,
       output.id::text AS source_id,
       output.id::text AS output_id,
       output.tb_analysis_id::text AS analysis_id,
       analysis.snapshot_id::text,
       output.study_corpus_id::text,
       output.title,
       COALESCE(analysis.period_start, snapshot_scope.period_start)::text AS period_start,
       COALESCE(analysis.period_end, snapshot_scope.period_end)::text AS period_end,
       COALESCE(analysis.corpus_revision, corpus.corpus_revision)::int AS corpus_revision,
       output.published_at::text
     FROM published_outputs output
     JOIN tb_analyses analysis ON analysis.id = output.tb_analysis_id
     JOIN study_corpora corpus ON corpus.id = output.study_corpus_id AND corpus.id = analysis.study_corpus_id
       -- Historical publications may lack both owner keys. The corpus and its workspace must still agree.
       AND ((output.brand_id IS NULL AND output.theme_id IS NULL)
         OR (corpus.brand_id IS NOT DISTINCT FROM output.brand_id AND corpus.theme_id IS NOT DISTINCT FROM output.theme_id))
     JOIN signal_workspaces w ON w.id = $1::uuid AND (w.brand_id = corpus.brand_id OR w.theme_id = corpus.theme_id)
     JOIN corpus_snapshots s ON s.id = analysis.snapshot_id AND s.study_corpus_id = corpus.id
     JOIN signal_workspace_corpora membership
       ON membership.workspace_id = $1::uuid
      AND membership.study_corpus_id = output.study_corpus_id
      AND membership.valid_to IS NULL
     LEFT JOIN LATERAL (
       SELECT MIN(mention.published_at)::date AS period_start,
         MAX(mention.published_at)::date AS period_end
       FROM corpus_snapshot_mentions snapshot_mention
       JOIN mentions mention ON mention.id = snapshot_mention.mention_id
       WHERE snapshot_mention.snapshot_id = analysis.snapshot_id
     ) snapshot_scope ON true
     WHERE output.study_corpus_id = $2::uuid
       AND output.status = 'published'
       AND output.archived_at IS NULL
       AND output.manifest #>> '{data_contract,version}' = $3
       AND output.manifest #>> '{data_contract,source_of_truth}' = 'relational'
       AND output.tb_analysis_id IS NOT NULL
       AND analysis.snapshot_id IS NOT NULL
     ORDER BY output.published_at DESC NULLS LAST, output.updated_at DESC, output.id
     LIMIT 1`,
    [workspaceId, corpusId, contract]
  );
}

export async function readStrategicFinding(pool: Database, args: { cut: Cut; findingId: string }, period: Period) {
  await requireCut(pool, args.cut);
  return Promise.all([pool.query<{
    finding_id: string;
    finding_name: string;
    polarity: string;
    layer: string;
    mobility: string | null;
    confidence: string | null;
    frequency_mentions: number;
    intensity_score: string | null;
    predictive_capacity: string | null;
    composite_score: string | null;
    evidence_count: number;
    platforms: string[];
    public_quote: string | null;
    mobility_reason: string | null;
    reading_title: string | null;
    reading_description: string | null;
    reading_content: Record<string, unknown> | null;
    limitation: string | null;
  }>(
    `SELECT finding.finding_id,
       finding.nombre_comercial AS finding_name,
       lower(finding.polarity) AS polarity,
       lower(finding.layer) AS layer,
       finding.movilidad AS mobility,
       finding.confidence,
       COALESCE(period_coding.frequency_mentions, 0)::int AS frequency_mentions,
       period_coding.intensity_score::text AS intensity_score,
       finding.capacidad_predictiva::text AS predictive_capacity,
       finding.score_compuesto::text AS composite_score,
       COALESCE(period_evidence.evidence_count, 0)::int AS evidence_count,
       COALESCE(period_coding.platforms, ARRAY[]::text[]) AS platforms,
       CASE
         WHEN jsonb_typeof(finding.cita_protagonista) = 'string'
           THEN trim(BOTH '"' FROM finding.cita_protagonista::text)
         WHEN jsonb_typeof(finding.cita_protagonista) = 'object'
           THEN COALESCE(finding.cita_protagonista->>'text', finding.cita_protagonista->>'quote')
         ELSE NULL
       END AS public_quote,
       finding.movilidad_razon AS mobility_reason,
       dive.title AS reading_title,
       dive.summary AS reading_description,
       dive.content AS reading_content,
       CASE
         WHEN jsonb_typeof(analysis.limitations) = 'string'
           THEN trim(BOTH '"' FROM analysis.limitations::text)
         WHEN jsonb_typeof(analysis.limitations) = 'object'
           THEN COALESCE(analysis.limitations->>'summary', analysis.limitations->>'description')
         ELSE NULL
       END AS limitation
     FROM tb_findings finding
     JOIN tb_analyses analysis ON analysis.id = finding.tb_analysis_id
     LEFT JOIN LATERAL (
       SELECT COUNT(DISTINCT coding.mention_id)::int AS frequency_mentions,
         AVG(coding.intensity_score) AS intensity_score,
         COALESCE(
           ARRAY_AGG(DISTINCT COALESCE(
             NULLIF(BTRIM(mention.resolved_platform), ''),
             NULLIF(BTRIM(mention.platform), '')
           )) FILTER (WHERE COALESCE(
             NULLIF(BTRIM(mention.resolved_platform), ''),
             NULLIF(BTRIM(mention.platform), '')
           ) IS NOT NULL),
           ARRAY[]::text[]
         ) AS platforms
       FROM tb_mention_codings coding
       JOIN corpus_snapshot_mentions snapshot_mention
         ON snapshot_mention.snapshot_id = $2::uuid
        AND snapshot_mention.mention_id = coding.mention_id
       JOIN mentions mention ON mention.id = coding.mention_id
       WHERE coding.tb_analysis_id = finding.tb_analysis_id
         AND coding.finding_id = finding.id
         AND mention.published_at >= $4::date
         AND mention.published_at < ($5::date + interval '1 day')
     ) period_coding ON true
     LEFT JOIN LATERAL (
       SELECT COUNT(DISTINCT citation.mention_id)::int AS evidence_count
       FROM tb_finding_citations citation
       JOIN corpus_snapshot_mentions snapshot_mention
         ON snapshot_mention.snapshot_id = $2::uuid
        AND snapshot_mention.mention_id = citation.mention_id
       JOIN mentions mention ON mention.id = citation.mention_id
       WHERE citation.finding_id = finding.id
         AND mention.published_at >= $4::date
         AND mention.published_at < ($5::date + interval '1 day')
     ) period_evidence ON true
     LEFT JOIN LATERAL (
       SELECT artifact.title, artifact.summary, artifact.content
       FROM analysis_artifacts artifact
       WHERE artifact.tb_analysis_id = finding.tb_analysis_id
         AND artifact.artifact_type = 'evidence_deep_dive'
         AND artifact.content->>'finding_id' = finding.finding_id
         AND artifact.review_status IN ('accepted', 'corrected', 'limited')
         AND NOT EXISTS (
           SELECT 1 FROM analysis_artifacts newer
           WHERE newer.tb_analysis_id = artifact.tb_analysis_id
             AND newer.artifact_key = artifact.artifact_key
             AND newer.revision > artifact.revision
         )
       ORDER BY artifact.revision DESC
       LIMIT 1
     ) dive ON true
     WHERE finding.tb_analysis_id = $1::uuid
       AND finding.finding_id = $3
     LIMIT 1`,
    [args.cut.analysis_id, args.cut.snapshot_id, args.findingId, period.start, period.end]
  ), pool.query<PublishedSignalActionRow>(
    `SELECT action.action_id,
       action.target_team,
       action.kind,
       action.title,
       COALESCE((
         SELECT array_agg(linked_finding.finding_id ORDER BY linked.position, linked_finding.finding_id)
         FROM tb_action_findings linked
         JOIN tb_findings linked_finding ON linked_finding.id = linked.finding_id
         WHERE linked.action_id = action.id
           AND linked_finding.tb_analysis_id = action.tb_analysis_id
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
         FROM tb_action_findings evidence_link
         JOIN tb_findings evidence_finding ON evidence_finding.id = evidence_link.finding_id
         JOIN tb_finding_citations citation ON citation.finding_id = evidence_link.finding_id
         JOIN corpus_snapshot_mentions snapshot_mention
           ON snapshot_mention.mention_id = citation.mention_id
          AND snapshot_mention.snapshot_id = $2::uuid
         WHERE evidence_link.action_id = action.id
           AND evidence_finding.tb_analysis_id = action.tb_analysis_id
       ) AS citation_count
     FROM tb_action_studio action
     JOIN tb_action_findings selected_link ON selected_link.action_id = action.id
     JOIN tb_findings selected_finding
       ON selected_finding.id = selected_link.finding_id
      AND selected_finding.tb_analysis_id = action.tb_analysis_id
     LEFT JOIN tb_findings primary_finding
       ON primary_finding.id = action.primary_finding_id
      AND primary_finding.tb_analysis_id = action.tb_analysis_id
     WHERE action.tb_analysis_id = $1::uuid
       AND selected_finding.finding_id = $3
     ORDER BY action.priority_rank, selected_link.position, action.created_at, action.id`,
    [args.cut.analysis_id, args.cut.snapshot_id, args.findingId]
  )]);
}

export async function readStrategicEvidence(pool: Database, args: { cut: Cut; findingId: string },
  period: Period, cursor: { position: number; mention_id: string } | null, limit: number) {
  await requireCut(pool, args.cut);
  const params: unknown[] = [
    args.cut.analysis_id,
    args.cut.snapshot_id,
    args.findingId,
    period.start,
    period.end
  ];
  let cursorSql = "";
  if (cursor) {
    params.push(cursor.position, cursor.mention_id);
    cursorSql = `AND (citation_position, id) > ($6::int, $7::uuid)`;
  }
  params.push(limit + 1);
  return pool.query<{
    mention_id: string | null;
    text: string | null;
    title: string | null;
    platform: string | null;
    content_type: string | null;
    occurred_at: Date | null;
    source_url: string | null;
    is_protagonist: boolean | null;
    citation_position: number | null;
    total_count: number;
    evidence_allowed: boolean;
  }>(
    `WITH governed AS (
       SELECT EXISTS (
         SELECT 1 FROM signal_strategic_run_controls control
         WHERE control.workspace_id=(SELECT snapshot.workspace_id FROM corpus_snapshots snapshot
           WHERE snapshot.id=$2::uuid)
           AND control.tb_analysis_id=$1::uuid AND control.snapshot_id=$2::uuid
       ) AS governed_v2
     ), scoped AS (
       SELECT mention.id,
         COALESCE(NULLIF(mention.text_snippet, ''), NULLIF(mention.text_clean, ''), mention.title, '') AS text,
         mention.title,
         COALESCE(mention.resolved_platform, mention.platform) AS platform,
         mention.content_type,
         mention.published_at AS occurred_at,
         mention.url AS source_url,
         citation.is_protagonist,
         citation.position AS citation_position,
         NOT (SELECT governed_v2 FROM governed) OR EXISTS (
           SELECT 1 FROM signal_mention_import_memberships provenance
           JOIN LATERAL (
             SELECT binding.licensing_policy_id,binding.retention_policy_id
             FROM signal_provenance_policy_bindings binding
             WHERE binding.workspace_id=mention.workspace_id
               AND binding.data_source_id=provenance.data_source_id
               AND (binding.import_batch_id=provenance.import_batch_id
                 OR binding.import_batch_id IS NULL)
               AND binding.status='active' AND binding.effective_from<=now()
               AND (binding.effective_to IS NULL OR binding.effective_to>now())
             ORDER BY (binding.import_batch_id IS NOT NULL) DESC,
               binding.binding_version DESC,binding.id LIMIT 1
           ) applicable ON true
           JOIN signal_licensing_policies license
             ON license.id=applicable.licensing_policy_id
            AND license.workspace_id=mention.workspace_id
            AND license.status='active' AND license.effective_from<=now()
            AND (license.effective_to IS NULL OR license.effective_to>now())
           JOIN signal_retention_policies retention
             ON retention.id=applicable.retention_policy_id
            AND retention.workspace_id=mention.workspace_id
            AND retention.status='active' AND retention.retention_state='allowed'
            AND retention.effective_from<=now()
            AND (retention.effective_to IS NULL OR retention.effective_to>now())
            AND (retention.retain_until IS NULL OR retention.retain_until>now())
           JOIN signal_licensing_policy_usages list_usage
             ON list_usage.licensing_policy_id=license.id
            AND list_usage.usage_purpose='client-mention-list'
            AND list_usage.decision='allowed'
           JOIN signal_licensing_policy_usages text_usage
             ON text_usage.licensing_policy_id=license.id
            AND text_usage.usage_purpose='client-text-or-excerpt'
            AND text_usage.decision='allowed'
           WHERE provenance.workspace_id=mention.workspace_id
             AND provenance.mention_id=mention.id
         ) AS evidence_allowed
       FROM tb_findings finding
       JOIN tb_finding_citations citation ON citation.finding_id = finding.id
       JOIN corpus_snapshot_mentions snapshot_mention
         ON snapshot_mention.snapshot_id = $2::uuid
        AND snapshot_mention.mention_id = citation.mention_id
       JOIN mentions mention ON mention.id = citation.mention_id
       WHERE finding.tb_analysis_id = $1::uuid
         AND finding.finding_id = $3
         AND mention.published_at >= $4::date
         AND mention.published_at < ($5::date + interval '1 day')
     ), authority AS (
       SELECT COALESCE(bool_and(evidence_allowed),true) AS evidence_allowed,
         count(*)::int AS total_count FROM scoped
     )
     SELECT CASE WHEN authority.evidence_allowed THEN id::text END AS mention_id,
       CASE WHEN authority.evidence_allowed THEN text END AS text,
       CASE WHEN authority.evidence_allowed THEN title END AS title,
       CASE WHEN authority.evidence_allowed THEN platform END AS platform,
       CASE WHEN authority.evidence_allowed THEN content_type END AS content_type,
       CASE WHEN authority.evidence_allowed THEN occurred_at END AS occurred_at,
       CASE WHEN authority.evidence_allowed THEN source_url END AS source_url,
       CASE WHEN authority.evidence_allowed THEN is_protagonist END AS is_protagonist,
       CASE WHEN authority.evidence_allowed THEN citation_position END AS citation_position,
       authority.total_count,authority.evidence_allowed
     FROM scoped AS mention
     CROSS JOIN authority
     WHERE true ${cursorSql}
     ORDER BY citation_position, id
     LIMIT $${params.length}::int`,
    params
  );
}

export async function readFindingMetrics(pool: Database, cut: Cut, period: Period) {
  await requireCut(pool, cut);
  return pool.query<PeriodFindingMetric>(
    `SELECT finding.finding_id,
       COALESCE(coded.frequency_mentions, 0)::int AS frequency_mentions,
       coded.intensity_score::text,
       COALESCE(evidence.evidence_count, 0)::int AS evidence_count
     FROM tb_findings finding
     LEFT JOIN LATERAL (
       SELECT COUNT(DISTINCT coding.mention_id)::int AS frequency_mentions,
         AVG(coding.intensity_score) AS intensity_score
       FROM tb_mention_codings coding
       JOIN corpus_snapshot_mentions snapshot_mention
         ON snapshot_mention.snapshot_id = $2::uuid
        AND snapshot_mention.mention_id = coding.mention_id
       JOIN mentions mention ON mention.id = coding.mention_id
       WHERE coding.tb_analysis_id = finding.tb_analysis_id
         AND coding.finding_id = finding.id
         AND mention.published_at >= $3::date
         AND mention.published_at < ($4::date + interval '1 day')
     ) coded ON true
     LEFT JOIN LATERAL (
       SELECT COUNT(DISTINCT citation.mention_id)::int AS evidence_count
       FROM tb_finding_citations citation
       JOIN corpus_snapshot_mentions snapshot_mention
         ON snapshot_mention.snapshot_id = $2::uuid
        AND snapshot_mention.mention_id = citation.mention_id
       JOIN mentions mention ON mention.id = citation.mention_id
       WHERE citation.finding_id = finding.id
         AND mention.published_at >= $3::date
         AND mention.published_at < ($4::date + interval '1 day')
     ) evidence ON true
     WHERE finding.tb_analysis_id = $1::uuid
     ORDER BY finding.finding_id`,
    [cut.analysis_id, cut.snapshot_id, period.start, period.end]
  );
}

export async function readCodedMentionCount(pool: Database, cut: Cut, period: Period) {
  await requireCut(pool, cut);
  return pool.query<{ count: number }>(
    `SELECT COUNT(DISTINCT coding.mention_id)::int AS count
     FROM tb_mention_codings coding
     JOIN corpus_snapshot_mentions snapshot_mention
       ON snapshot_mention.snapshot_id = $2::uuid
      AND snapshot_mention.mention_id = coding.mention_id
     JOIN mentions mention ON mention.id = coding.mention_id
     WHERE coding.tb_analysis_id = $1::uuid
       AND mention.published_at >= $3::date
       AND mention.published_at < ($4::date + interval '1 day')`,
    [cut.analysis_id, cut.snapshot_id, period.start, period.end]
  );
}
