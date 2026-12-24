type Draft = { workspaceId: string; actorId: string; version: number; revision: number; digest: string };

// The caller owns the transaction, including the authorized operation and its receipt.
// Take the same workspace lock as draft edits and promotion before the comparison.
export async function discardAcquisitionDraft(
  tx: { query(sql: string, params: unknown[]): Promise<{ rows: unknown[] }> },
  draft: Draft,
): Promise<boolean> {
  await tx.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
    `signal-acquisition-plan:${draft.workspaceId}`,
  ]);
  const closed = await tx.query(`
    UPDATE signal_acquisition_plans SET status='discarded',retired_at=clock_timestamp(),retired_by_user_id=$2
    WHERE workspace_id=$1 AND status='draft' AND plan_version=$3 AND draft_revision=$4 AND draft_digest=$5
    RETURNING plan_version
  `, [draft.workspaceId, draft.actorId, draft.version, draft.revision, draft.digest]);
  return closed.rows.length === 1;
}
