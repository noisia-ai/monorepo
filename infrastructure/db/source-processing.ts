import type { Pool } from "pg";
import { readSignalProcessingPolicyWithQueryableV1 } from "./signal-processing-policy";
import { admitSignalWorkspaceNumericUpdateV1 } from "./signal-workspace-numeric-producer";
import {
  loadSignalWorkspaceIncrementalEditorialPreparationV1,
  requestSignalWorkspaceIncrementalEditorialPreparationV1,
} from "./signal-workspace-incremental-editorial-preparation";
import {
  loadSignalWorkspaceIncrementalEditorialAdmissionV1,
  beginSignalWorkspaceIncrementalEditorialWithClientV1,
} from "./signal-workspace-incremental-editorial";
import { enqueueSignalWorkspaceIncrementalEditorialWithClientV1 } from "./signal-workspace-incremental-editorial-execution";
import { withSignalWorkspaceEngineTransactionV1 } from "./signal-workspace-engine";
import { signalAutomaticProcessingEnabledV1 } from "./signal-automatic-processing";

type DB = Pick<Pool, "query" | "connect">;
export function sourceGrant(limits: (string | number | null)[]) {
  const finite = limits.filter((x) => x !== null).map(Number);
  if (!finite.length || finite.some((v) => !Number.isSafeInteger(v) || v <= 0)) return null;
  return Math.min(...finite);
}
// Reuse the numeric producer's exact-revision replay and the editorial outbox.
// A connector grant never authorizes an engine purchase. Only an existing
// automatic processing policy with a finite allowance can admit that step.
export async function advanceSourceProcessing(
  database: DB,
  workspace_id: string,
  source_actor: string,
  revision: string,
  admit = admitSignalWorkspaceNumericUpdateV1,
) {
  if (
    process.env.NOISIA_WORKSPACE_NUMERIC_PRODUCER_ENABLED !== "true" ||
    !(await signalAutomaticProcessingEnabledV1(database, workspace_id))
  )
    return;
  const current = await database.query(
    `SELECT 1 FROM signal_corpus_preparation_input_state i
 JOIN signal_connector_runs r ON r.workspace_id=i.workspace_id AND r.source_input_revision=i.input_revision
 JOIN signal_connector_connections c ON c.workspace_id=r.workspace_id AND c.id=r.connection_id AND c.active
   AND c.source_revision_id=r.source_revision_id AND c.expires_at>now()
 WHERE i.workspace_id=$1 AND r.source_revision_id=$2 AND r.status='accepted' AND r.source_expiry>now()
 AND r.actor_id=$3 AND EXISTS (SELECT FROM signal_source_plans p WHERE p.workspace_id=i.workspace_id
   AND p.revision_id=$2 AND p.actor_id=$3 AND NOT p.state?'cancelled') LIMIT 1`,
    [workspace_id, revision, source_actor],
  );
  if (!current.rowCount) return;
  const numeric = await admit({ database, workspace_id });
  if (
    !numeric.execution_id ||
    !numeric.desired_revision ||
    process.env.NOISIA_WORKSPACE_INTERPRETATION_ENABLED !== "true" ||
    !process.env.ANTHROPIC_API_KEY
  )
    return;
  const completed = await database.query<{ actor_user_id: string }>(
    `SELECT actor_user_id FROM signal_topic_catalog_executions WHERE workspace_id=$1 AND id=$2
 AND input_snapshot ? 'numeric_descriptor' AND result_summary ? 'numeric_checkpoint' AND input_revision=$3`,
    [workspace_id, numeric.execution_id, numeric.desired_revision],
  );
  // The source service can advance the plan, never own its engine budget.
  // The numeric producer revalidates the native opt-in and the editorial
  // procedures revalidate this same principal and its current policy.
  const actor_user_id = completed.rows[0]?.actor_user_id;
  if (!actor_user_id) return;
  const scope = { database, workspace_id, actor_user_id, numeric_execution_id: numeric.execution_id };
  const preparation = await loadSignalWorkspaceIncrementalEditorialPreparationV1(scope);
  if (!preparation?.is_current) return;
  const key = "source-incremental-" + numeric.execution_id;
  if (!preparation.preparation && preparation.can_prepare) {
    await requestSignalWorkspaceIncrementalEditorialPreparationV1({
      ...scope,
      expected_source_digest: preparation.source_digest,
      idempotency_key: key + "-evidence",
    });
    return;
  }
  if (preparation.preparation?.status !== "ready") return;
  const quote = await loadSignalWorkspaceIncrementalEditorialAdmissionV1(scope);
  if (
    !quote.is_current ||
    !quote.can_authorize ||
    quote.operation ||
    !quote.evidence_plan_artifact_id ||
    !quote.target_unit_digest ||
    quote.budget_actor_user_id !== actor_user_id
  )
    return;
  const expected_evidence_plan_artifact_id = quote.evidence_plan_artifact_id,
    expected_target_unit_digest = quote.target_unit_digest;
  await withSignalWorkspaceEngineTransactionV1(database, async (db) => {
    const allowed = await db.query(
      `SELECT p.id FROM signal_processing_policy_versions p
    JOIN signal_workspaces w ON w.organization_id=p.organization_id AND w.id=$1 AND w.status='active'
    JOIN signal_connector_runs r ON r.workspace_id=w.id AND r.source_revision_id=$2 AND r.source_input_revision=$3
    JOIN signal_connector_connections c ON c.id=r.connection_id AND c.active AND c.source_revision_id=r.source_revision_id
    JOIN brand_engagement_brief_revisions v ON v.id=r.source_revision_id
    JOIN brand_engagements e ON e.id=v.engagement_id AND e.brand_id=w.brand_id AND e.status='approved' AND e.approved_revision=v.revision
    WHERE p.status='active' AND r.status='accepted' AND r.source_expiry>now()
    AND NOT EXISTS (SELECT 1 FROM brand_engagement_brief_revisions newer WHERE newer.engagement_id=e.id AND newer.revision>v.revision)
    LIMIT 1 FOR SHARE OF p,c,e`,
      [workspace_id, revision, numeric.desired_revision],
    );
    if (!allowed.rowCount || !(await signalAutomaticProcessingEnabledV1(db, workspace_id))) return;
    const policy = await readSignalProcessingPolicyWithQueryableV1({
      queryable: db,
      workspace_id,
      actor_user_id,
      action_availability: { topic_interpretation_incremental: true },
    });
    const action = policy.actions.find((a) => a.action === "topic_interpretation_incremental");
    if (!action?.automatic_allowed || !action.available || !policy.policy || policy.policy.id !== allowed.rows[0].id)
      return;
    const cap = sourceGrant([
      action.max_execution_micro_usd,
      policy.remaining_micro_usd,
      quote.maximum_grant_micro_usd,
    ]);
    if (!cap) return;
    const result = await beginSignalWorkspaceIncrementalEditorialWithClientV1(db, {
      ...scope,
      expected_evidence_plan_artifact_id,
      expected_target_unit_digest,
      expected_history_cut_digest: quote.history_cut_digest,
      expected_numeric_checkpoint_digest: quote.numeric_checkpoint_digest,
      cap_micro_usd: cap,
      admission_not_after: new Date(
        Math.min(Date.parse(policy.policy.valid_until), Date.parse(quote.maximum_admission_not_after)),
      ).toISOString(),
      idempotency_key: key + "-interpret",
    });
    if (!result.replayed)
      await enqueueSignalWorkspaceIncrementalEditorialWithClientV1(db, {
        database,
        workspace_id,
        actor_user_id: result.receipt.budget_actor_user_id,
        execution_id: result.execution_id,
      });
  });
}
