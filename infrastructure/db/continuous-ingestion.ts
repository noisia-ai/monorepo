import type { Pool, PoolClient } from "pg";
import { briefTeamRole } from "./brief-access";
import { sourceActor } from "./source-authority";
import { businessFeature } from "./noisia-features";

type Database = Pick<Pool, "query" | "connect">;
type Scope = { actor: string; organization: string; brand: string };
export function ingestionTeam(
  user: { userType: string; primaryRole: string; organizationId?: string | null },
  organization: string,
) {
  return (
    user.userType === "noisia_internal" &&
    (!user.organizationId || user.organizationId === organization) &&
    briefTeamRole(user.primaryRole)
  );
}
const teamWorkspace = `
     SELECT w.id workspace,u.primary_role "primaryRole",u.user_type "userType"
     FROM signal_workspaces w JOIN brands b ON b.id=w.brand_id AND b.organization_id=w.organization_id
     JOIN organizations o ON o.id=w.organization_id JOIN users u ON u.id=$1
     WHERE w.brand_id=$2 AND w.organization_id=$3 AND w.status='active' AND b.status='active'
       AND o.status='active' AND u.status='active' AND (u.organization_id IS NULL OR u.organization_id=o.id)
       AND u.user_type='noisia_internal' AND u.primary_role IN ('noisia_admin','admin','founder','insights_manager')`;

async function scoped<T>(
  pool: Database,
  s: Scope,
  write: boolean,
  fn: (db: PoolClient, workspace: string) => Promise<T>,
) {
  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    const row = (
      await db.query<{ workspace: string; primaryRole: string; userType: string }>(
        teamWorkspace + ` FOR SHARE OF u,b,o ` + (write ? "FOR UPDATE OF w" : "FOR SHARE OF w"),
        [s.actor, s.brand, s.organization],
      )
    ).rows[0];
    if (!row || !ingestionTeam(row, s.organization)) throw Error("ingestion_forbidden");
    const result = await fn(db, row.workspace);
    await db.query("COMMIT");
    return result;
  } catch (e) {
    await db.query("ROLLBACK");
    throw e;
  } finally {
    db.release();
  }
}

async function latest(db: PoolClient, workspace: string) {
  return (
    await db.query<{ id: string; enabled: boolean; actor_id: string }>(
      `SELECT id,enabled,actor_id FROM signal_ingestion_changes
    WHERE workspace_id=$1 ORDER BY id DESC LIMIT 1`,
      [workspace],
    )
  ).rows[0];
}

// New approvals are picked up at the next tick. Only a *live* standing
// authorization renews. A lapse requires a new explicit team action.
async function refresh(db: PoolClient, workspace: string) {
  await db.query(
    `WITH current_grant AS (
    SELECT * FROM signal_ingestion_changes WHERE workspace_id=$1 ORDER BY id DESC LIMIT 1
  ) UPDATE signal_connector_connections c SET daily_grant=g.id,
    auto_actor=CASE WHEN c.source_revision_id IS NOT NULL THEN c.auto_actor ELSE coalesce(c.auto_actor,g.actor_id) END,
    auto_until=CASE WHEN c.source_revision_id IS NOT NULL OR c.daily_until IS NOT NULL OR (c.daily_grant IS NULL AND c.auto_actor IS NOT NULL)
      THEN c.auto_until ELSE now()+interval '30 days' END,
    daily_until=CASE WHEN c.source_revision_id IS NOT NULL OR c.daily_until IS NOT NULL OR (c.daily_grant IS NULL AND c.auto_actor IS NOT NULL)
      THEN now()+interval '30 days' END
    FROM current_grant g
    JOIN users u ON u.id=g.actor_id AND u.user_type='noisia_internal' AND u.status='active'
      AND u.primary_role IN ('noisia_admin','admin','founder','insights_manager') AND (u.organization_id IS NULL OR u.organization_id=g.organization_id)
    JOIN signal_workspaces w ON w.id=g.workspace_id AND w.organization_id=g.organization_id AND w.brand_id=g.brand_id AND w.status='active'
    JOIN brands b ON b.id=g.brand_id AND b.organization_id=g.organization_id AND b.status='active'
    JOIN organizations o ON o.id=g.organization_id AND o.status='active'
    JOIN signal_acquisition_plans p ON p.workspace_id=w.id AND p.status='current'
    JOIN signal_acquisition_query_versions q ON q.workspace_id=w.id AND q.plan_id=p.id AND q.status='current'
    JOIN signal_acquisition_slots s ON s.id=q.slot_id AND s.plan_id=p.id AND s.desired_state='active'
    WHERE g.enabled AND c.workspace_id=w.id AND c.brand_id=w.brand_id AND c.organization_id=w.organization_id
      AND c.active AND c.coverage_verified AND c.expires_at>now() AND c.query_id=q.id AND c.data_source_id=q.data_source_id
      AND (c.daily_grant IS DISTINCT FROM g.id OR (coalesce(c.daily_until,c.auto_until)>now() AND coalesce(c.daily_until,c.auto_until)<now()+interval '7 days'))
      AND coalesce((WITH RECURSIVE lineage AS (
         -- Review events are immutable and only valid for drafts. Follow
         -- identical service copies to the actual human decision instead.
         SELECT q.id,q.carried_from_query_version_id,q.created_by_user_id,0 depth
         UNION ALL
         SELECT prior.id,prior.carried_from_query_version_id,prior.created_by_user_id,l.depth+1 FROM lineage l
         JOIN signal_acquisition_query_versions prior ON prior.id=l.carried_from_query_version_id
         WHERE l.created_by_user_id=$2 AND prior.workspace_id=w.id AND prior.data_source_id=q.data_source_id AND prior.definition_hash=q.definition_hash
           AND prior.query_hash=q.query_hash AND prior.query_key=q.query_key AND prior.provider_key=q.provider_key
           AND prior.structured_terms=q.structured_terms AND prior.query_text_private=q.query_text_private
       ) SELECT e.decision FROM lineage l JOIN signal_acquisition_query_review_events e
         ON e.workspace_id=w.id AND e.query_version_id=l.id ORDER BY l.depth,e.event_sequence DESC LIMIT 1),
       CASE WHEN q.provider_schema_version='monid-v1' AND EXISTS (
         SELECT 1 FROM signal_source_plans plan
         JOIN brand_engagement_brief_revisions rev ON rev.id=plan.revision_id
         JOIN brand_engagements e ON e.id=rev.engagement_id
         WHERE plan.workspace_id=c.workspace_id AND plan.revision_id=c.source_revision_id
           AND e.brand_id=c.brand_id AND e.status='approved' AND e.approved_revision=rev.revision
           AND plan.state->'targets'->c.project_ref->>'query'=q.id::text
       ) THEN 'approved' END)='approved'`,
    [workspace,sourceActor],
  );
}
const networkErrors = new Set(["ECONNRESET","ETIMEDOUT","ECONNREFUSED","ECONNABORTED","EHOSTUNREACH",
  "ENETUNREACH","ENOTFOUND","EAI_AGAIN","EPIPE","ENETDOWN","EHOSTDOWN"]);
export function ingestionErrorCode(error: unknown) {
  const code = error && typeof error === "object" && "code" in error ? error.code : null;
  return typeof code === "string" && (/^[0-9A-Z]{5}$/.test(code) || networkErrors.has(code)) ? code : "unknown";
}

export async function refreshIngestion(pool: Database) {
  const rows = await pool.query<{ actor: string; brand: string; organization: string }>(`
    SELECT actor_id actor,brand_id brand,organization_id organization FROM (
      SELECT DISTINCT ON(workspace_id) * FROM signal_ingestion_changes ORDER BY workspace_id,id DESC
    ) g WHERE enabled`);
  for (const s of rows.rows) {
    try {
      await scoped(pool, s, false, refresh);
    } catch (error) {
      console.warn("ingestion_refresh_failed", { brand: s.brand, code: ingestionErrorCode(error) });
    }
  }
}
export async function setIngestion(pool: Database, s: Scope, enabled: boolean) {
  if (typeof enabled !== "boolean") throw Error("ingestion_forbidden");
  await scoped(pool, s, true, async (db, workspace) => {
    if (enabled && !(await businessFeature(db, "connectors", s.organization))) throw Error("ingestion_disabled");
    const last = await latest(db, workspace);
    if ((last?.enabled ?? false) === enabled) return;
    await db.query(
      `INSERT INTO signal_ingestion_changes(workspace_id,organization_id,brand_id,actor_id,enabled)
     VALUES($1,$2,$3,$4,$5)`,
      [workspace, s.organization, s.brand, s.actor, enabled],
    );
    if (enabled) await refresh(db, workspace);
    else
      await db.query(
        `UPDATE signal_connector_connections c SET daily_grant=NULL,daily_until=NULL,
       auto_actor=CASE WHEN c.source_revision_id IS NOT NULL OR c.daily_until IS NOT NULL OR c.auto_actor IS DISTINCT FROM g.actor_id THEN c.auto_actor END,
       auto_until=CASE WHEN c.source_revision_id IS NOT NULL OR c.daily_until IS NOT NULL OR c.auto_actor IS DISTINCT FROM g.actor_id THEN c.auto_until END
     FROM signal_ingestion_changes g
     WHERE c.workspace_id=$1 AND c.brand_id=$2 AND c.organization_id=$3 AND c.daily_grant=g.id AND g.workspace_id=c.workspace_id`,
        [workspace, s.brand, s.organization],
      );
  });
}

// Count distinct local days per query, not retries, pages or unrelated networks.
// Keep the alert through the next pending run and clear it after recovery.
async function failing(db: Pick<PoolClient, "query">, scope: string | Scope) {
  const authorized = typeof scope === "string" ? "SELECT $1::uuid" : `SELECT workspace FROM (${teamWorkspace}) team`;
  return (
    (
      await db.query(
        `WITH recent AS (
   SELECT c.id,d.day,d.failed FROM signal_connector_connections c
   JOIN signal_acquisition_query_versions q ON q.id=c.query_id AND q.workspace_id=c.workspace_id AND q.status='current'
   CROSS JOIN LATERAL (
     SELECT (r.commanded_at AT TIME ZONE q.timezone)::date AS day,bool_and(r.status='failed') failed
     FROM signal_connector_runs r WHERE r.workspace_id=c.workspace_id AND r.query_id=c.query_id
       AND r.daily_grant=c.daily_grant AND r.connection_id=c.id AND r.status IN ('failed','empty','accepted','partial')
     GROUP BY 1 ORDER BY 1 DESC LIMIT 3
   ) d WHERE c.workspace_id IN (${authorized}) AND c.active AND c.daily_grant IS NOT NULL
 ) SELECT 1 FROM recent GROUP BY id HAVING count(*)=3 AND max(day)-min(day)=2 AND bool_and(failed) LIMIT 1`,
        typeof scope === "string" ? [scope] : [scope.actor, scope.brand, scope.organization],
      )
    ).rows.length > 0
  );
}
export async function ingestionAlert(pool: Database, s: Scope) {
  try {
    return await failing(pool, s);
  } catch {
    return false;
  }
}
export function readIngestion(pool: Database, s: Scope) {
  return scoped(pool, s, false, async (db, workspace) => {
    const grant = await latest(db, workspace);
    const enabled = !!grant?.enabled;
    const available = await businessFeature(db, "connectors", s.organization);
    const live = (
      await db.query<{ ready: boolean; expired: boolean }>(
        `SELECT bool_or(coalesce(c.daily_until,c.auto_until)>now()) ready,
    bool_or(coalesce(c.daily_until,c.auto_until) IS NULL OR coalesce(c.daily_until,c.auto_until)<=now()) expired FROM signal_connector_connections c
    JOIN signal_acquisition_query_versions q ON q.id=c.query_id AND q.workspace_id=c.workspace_id AND q.status='current'
    WHERE c.workspace_id=$1 AND c.daily_grant=$2 AND c.active AND c.coverage_verified AND c.expires_at>now()`,
        [workspace, grant?.id],
      )
    ).rows[0]!;
    const last = (
      await db.query<{ at: Date; status: string }>(
        `SELECT commanded_at AS at,status FROM signal_connector_runs
    WHERE workspace_id=$1 AND daily_grant IS NOT NULL ORDER BY commanded_at DESC,id LIMIT 1`,
        [workspace],
      )
    ).rows[0];
    const networks = (
      await db.query<{ network: string; count: number }>(
        `
    SELECT coalesce(m.resolved_platform,m.platform,'other') network,count(DISTINCT m.id)::integer count
    FROM import_batches b JOIN signal_connector_runs r ON r.workspace_id=b.workspace_id AND r.id=b.connector_run_id
    JOIN signal_mention_import_memberships i ON i.workspace_id=b.workspace_id AND i.import_batch_id=b.id
    JOIN mentions m ON m.id=i.mention_id AND m.workspace_id=b.workspace_id
    WHERE b.workspace_id=$1 AND b.status='completed' AND b.completed_at>=now()-interval '7 days'
      AND r.daily_grant IS NOT NULL AND i.ingestion_disposition='included'
      AND NOT EXISTS (SELECT 1 FROM signal_mention_import_memberships prev
        JOIN import_batches prior ON prior.id=prev.import_batch_id AND prior.workspace_id=prev.workspace_id
        WHERE prev.workspace_id=b.workspace_id AND prev.mention_id=i.mention_id AND prior.status='completed'
          AND (prior.completed_at,prior.id)<(b.completed_at,b.id))
    GROUP BY 1 ORDER BY 2 DESC,1`,
        [workspace],
      )
    ).rows;
    const status = !enabled
      ? "off"
      : (await failing(db, workspace))
        ? "failing"
        : live.expired
          ? "expired"
          : available && live.ready
            ? "daily"
            : "waiting";
    return {
      enabled,
      available,
      status,
      last: last ? { at: last.at.toISOString(), status: last.status } : null,
      networks,
    };
  });
}
export type IngestionState = Awaited<ReturnType<typeof readIngestion>>;
