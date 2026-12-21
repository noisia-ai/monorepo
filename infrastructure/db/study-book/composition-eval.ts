import { reviewCharges } from "./composition-reviews";
import { transaction, type Scope } from "./composition-revisions";
import type { Pool } from "pg";
export async function auditScope(pool: Pool, study: string, actor: string,workspace:string) {
  const row = (
    await pool.query<{ workspace: string; organization: string; brand: string; role: string }>(
      `SELECT w.id workspace,
    w.organization_id organization,w.brand_id brand,u.primary_role role
    FROM signal_studies st JOIN signal_workspaces w ON w.id=st.workspace_id
    JOIN users u ON u.id=$2 AND u.user_type='noisia_internal' AND u.status='active'
    WHERE st.id=$1 AND w.id=$3 AND st.status='completed' AND st.step='published' AND st.output IS NOT NULL`,
      [study, actor,workspace],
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
      context: Record<string, number> | null;
    }>(
      `
      WITH units AS (
        SELECT *,first_value(actor_id) OVER (PARTITION BY thread ORDER BY started_at DESC,key DESC) AS holder
        FROM study_agent_units WHERE study_id=$1 AND workspace_id=$2
      )
      SELECT u.name,u.attempt,u.status,u.eta_seconds AS estimated,
        j.journal->'attempts'->encode(sha256(convert_to(to_json(u.key)::text,'UTF8')),'hex')->'contextProfile' AS context,
        extract(epoch FROM coalesce(finished_at,now())-started_at)::float8 AS seconds,
        extract(epoch FROM coalesce(finished_at,now())-min(started_at) OVER())::float8 AS elapsed
      FROM units u LEFT JOIN study_agent_sessions j
        ON j.workspace_id=u.workspace_id AND j.brand_id=$3 AND j.organization_id=$4 AND j.feature='studies'
        AND j.thread=u.thread AND j.actor_id=u.holder
      ORDER BY started_at,u.key`,
      [s.study, s.workspace, s.brand, s.organization],
    );
    const totals = (
      await db.query(
        `SELECT sum(coalesce(actual,reserved))::bigint AS held,sum(actual)::bigint AS actual,
      count(*) FILTER(WHERE actual IS NULL AND reserved>0)::int AS pending FROM (
      SELECT reserved,actual FROM study_agent_units WHERE study_id=$1 AND workspace_id=$2 UNION ALL
      ${reviewCharges} UNION ALL
      SELECT reserved,spent FROM study_style_calls WHERE study_id=$1) charges`,
        [s.study,s.workspace],
      )
    ).rows[0];
    return {
      units: rows,
      underThreeHours: !!rows.length && rows.every((u) => u.elapsed <= 10800),
      microUsd: { actual: Number(totals.actual), includingHolds: Number(totals.held), pending: totals.pending },
    };
  });
}
