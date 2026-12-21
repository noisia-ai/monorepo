import { transaction, type Scope } from "./composition-revisions";
import type { Pool } from "pg";
export async function auditScope(pool: Pool, study: string, actor: string) {
  const row = (
    await pool.query<{ workspace: string; organization: string; brand: string; role: string }>(
      `SELECT w.id workspace,
    w.organization_id organization,w.brand_id brand,u.primary_role role
    FROM signal_studies st JOIN signal_workspaces w ON w.id=st.workspace_id
    JOIN users u ON u.id=$2 AND u.user_type='noisia_internal' AND u.status='active'
    WHERE st.id=$1 AND st.status='completed' AND st.step='published' AND st.output IS NOT NULL`,
      [study, actor],
    )
  ).rows[0];
  if (!row) throw Error("study_unavailable");
  const scope = {
    workspace: row.workspace,
    organization: row.organization,
    brand: row.brand,
    actor,
    study,
    team: true,
  };
  await transaction(pool, scope, async () => {});
  return { scope, role: row.role };
}
export function report(pool: Pool, s: Scope) {
  return transaction(pool, s, async (db) => {
    const { rows } = await db.query<{
      name: string;
      attempt: number;
      status: string;
      seconds: number;
      elapsed: number;
      estimated: number;
    }>(
      `
      SELECT name,attempt,status,eta_seconds AS estimated,
        extract(epoch FROM coalesce(finished_at,now())-started_at)::float8 AS seconds,
        extract(epoch FROM coalesce(finished_at,now())-min(started_at) OVER())::float8 AS elapsed
      FROM study_agent_units WHERE study_id=$1 AND workspace_id=$2 ORDER BY started_at`,
      [s.study, s.workspace],
    );
    const totals = (
      await db.query(
        `SELECT sum(coalesce(actual,reserved))::bigint AS held,sum(actual)::bigint AS actual,
      count(*) FILTER(WHERE actual IS NULL AND reserved>0)::int AS pending FROM (
      SELECT reserved,actual FROM study_agent_units WHERE study_id=$1 UNION ALL
      SELECT reserved,actual FROM study_agent_reviews WHERE study_id=$1
        AND (actual IS NOT NULL OR created_at>=clock_timestamp()-interval '10 minutes') UNION ALL
      SELECT reserved,spent FROM study_style_calls WHERE study_id=$1) charges`,
        [s.study],
      )
    ).rows[0];
    return {
      units: rows,
      underThreeHours: !!rows.length && rows.every((u) => u.elapsed <= 10800),
      microUsd: { actual: Number(totals.actual), includingHolds: Number(totals.held), pending: totals.pending },
    };
  });
}
