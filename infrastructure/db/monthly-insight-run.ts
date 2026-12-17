import type { Pool } from "pg";

/** The caller resolves output access first. Even a retry key must belong to the same workspace and group. */
export async function readMonthlyInsightRun(
  db: Pick<Pool, "query">,
  workspaceId: string,
  metricGroup: string,
  idempotencyKey?: string,
) {
  const { rows } = await db.query<{
    status: string;
    started_at: Date | null;
    completed_at: Date | null;
    created_at: Date;
  }>(
    `SELECT status, started_at, completed_at, created_at
       FROM metric_interpretation_runs
      WHERE workspace_id = $1::uuid AND metric_group_key = $2
        AND ($3::text IS NULL OR idempotency_key = $3)
      ORDER BY created_at DESC, id DESC LIMIT 1`,
    [workspaceId, metricGroup, idempotencyKey ?? null],
  );
  const row = rows[0];
  if (!row) return null;
  const { status, started_at, completed_at, created_at } = row;
  return { status, started_at, completed_at, created_at };
}
