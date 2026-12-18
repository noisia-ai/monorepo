import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { loadSignalWorkspaceCapabilitiesStoreV1 } from "./signal-workspace-capabilities";
import {
  SIGNAL_WORKSPACE_RIGHTS_DIGEST_SQL_V1,
  type SignalWorkspaceMentionsArgsV1,
} from "./signal-workspace-topics-serving";
import type { DashboardQuery } from "./signal-topics-dashboard";
type Scope = { actor_id: string; workspace_id: string };
export type ExportAudience = "team" | "client_admin";
export type ExportSpec = { format: "csv" | "xlsx"; locale: "en" | "es" } & (
  | {
      source: "topics";
      filters: Pick<
        DashboardQuery,
        "range" | "timezone" | "countries" | "networks" | "author" | "language" | "passing" | "detail"
      >;
      group?: string;
    }
  | {
      source: "mentions";
      filters: Omit<SignalWorkspaceMentionsArgsV1, "workspace_id" | "actor_user_id" | "database" | "embed">;
      order?: string;
    }
);
export type ExportJob = Scope & {
  ticket: string;
  audience: ExportAudience;
  authority: string;
  spec: ExportSpec;
  lease: string;
};
type Db = Pick<Pool, "connect" | "query">;
type Access = { audience: ExportAudience; authority: string };
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
export async function exportAccess(db: PoolClient, s: Scope, lock = false): Promise<Access | null> {
  const caps = await loadSignalWorkspaceCapabilitiesStoreV1({
    queryable: db,
    workspace_id: s.workspace_id,
    actor_user_id: s.actor_id,
    lock_authority: lock,
  });
  if (!caps.can_view) return null;
  const row = await exportActor(db, s);
  if (!row) return null;
  const rights = (await db.query<{ digest: string }>(SIGNAL_WORKSPACE_RIGHTS_DIGEST_SQL_V1, [s.workspace_id]))
    .rows[0]!.digest;
  return { audience: row.audience, authority: sha(row.stamp + rights) };
}
async function exportActor(db: Pick<PoolClient, "query">, s: Scope) {
  return (
    await db.query<{ audience: ExportAudience; stamp: string }>(
      `SELECT
   CASE WHEN u.user_type='noisia_internal' THEN 'team' ELSE 'client_admin' END audience,
   jsonb_build_array(w.brand_id,w.organization_id,u.primary_role,a.id,a.granted_at)::text stamp
   FROM signal_workspaces w JOIN brands b ON b.id=w.brand_id AND b.organization_id=w.organization_id
   JOIN organizations o ON o.id=w.organization_id AND o.status='active'
   JOIN users u ON u.id=$2 AND u.status='active'
   LEFT JOIN user_brand_access a ON u.user_type='client' AND a.user_id=u.id AND a.brand_id=b.id
     AND a.access_level='admin' AND a.revoked_at IS NULL
   WHERE w.id=$1 AND (u.user_type='noisia_internal' OR
     (u.user_type='client' AND u.primary_role='client_admin' AND u.organization_id=w.organization_id AND a.id IS NOT NULL))`,
      [s.workspace_id, s.actor_id],
    )
  ).rows[0];
}
// Hint for an already authorized screen only. Queue, render and delivery check full access.
export async function offerExport(db: Db, s: Scope) {
  return !!(await exportActor(db, s));
}
async function scoped<T>(pool: Db, s: Scope, work: (client: PoolClient, a: Access) => Promise<T>) {
  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    await db.query("SET LOCAL lock_timeout='3s';SET LOCAL statement_timeout='15s';SET LOCAL TIME ZONE 'UTC'");
    const access = await exportAccess(db, s, true);
    const value = access ? await work(db, access) : null;
    await db.query("COMMIT");
    return value;
  } catch (e) {
    await db.query("ROLLBACK");
    throw e;
  } finally {
    db.release();
  }
}

export function enqueueExport(pool: Db, s: Scope, spec: ExportSpec) {
  return scoped(pool, s, async (db, a) => {
    await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", ["export:" + s.actor_id]);
    const ticket = randomBytes(24).toString("hex");
    const row = await db.query(
      `INSERT INTO signal_conversation_exports(ticket,workspace_id,actor_id,audience,authority,spec,secret)
     SELECT $1,$2,$3,$4,$5,$6,$7 WHERE (SELECT count(*) FROM signal_conversation_exports
     WHERE actor_id=$3 AND expires_at>clock_timestamp() AND status IN ('queued','working'))<2
     AND (SELECT count(*) FROM signal_conversation_exports WHERE actor_id=$3 AND created_at>now()-interval '10 minutes')<12
     RETURNING ticket`,
      [ticket, s.workspace_id, s.actor_id, a.audience, a.authority, spec, randomBytes(32)],
    );
    return row.rowCount ? { ticket } : { busy: true };
  });
}
export async function claimExport(pool: Db) {
  await pool.query("DELETE FROM signal_conversation_exports WHERE expires_at<=clock_timestamp()");
  return (
    await pool.query<ExportJob>(`UPDATE signal_conversation_exports SET status='working',lease=gen_random_uuid(),
    claimed_at=clock_timestamp(),attempts=attempts+1 WHERE ticket=(SELECT ticket FROM signal_conversation_exports
    WHERE expires_at>clock_timestamp() AND (status='queued' OR (status='working' AND attempts<2
       AND claimed_at<clock_timestamp()-interval '6 minutes'))
    ORDER BY created_at LIMIT 1 FOR UPDATE SKIP LOCKED)
    RETURNING ticket,workspace_id,actor_id,audience,authority,spec,lease`)
  ).rows[0];
}
export async function finishExport(pool: Db, job: ExportJob, bytes: Buffer | null) {
  const saved =
    bytes &&
    (await scoped(pool, job, async (db, a) => {
      if (a.authority !== job.authority || a.audience !== job.audience) return false;
      const updated = await db.query(
        `UPDATE signal_conversation_exports SET bytes=$1,status='ready',
     expires_at=clock_timestamp()+interval '5 minutes' WHERE ticket=$2 AND lease=$3 AND actor_id=$4 AND workspace_id=$5
     AND status='working' AND authority=$6 AND expires_at>clock_timestamp()`,
        [bytes, job.ticket, job.lease, job.actor_id, job.workspace_id, a.authority],
      );
      return updated.rowCount === 1;
    }));
  if (!saved)
    await pool.query(
      "UPDATE signal_conversation_exports SET status='failed' WHERE ticket=$1 AND lease=$2 AND status='working'",
      [job.ticket, job.lease],
    );
  return !!saved;
}
function sign(secret: Buffer, scope: Scope, ticket: string, expiry: number) {
  return createHmac("sha256", secret)
    .update([scope.workspace_id, scope.actor_id, ticket, expiry].join("/"))
    .digest();
}
export function exportStatus(pool: Db, s: Scope, ticket: string, proof?: { until: number; signature: string }) {
  return scoped(pool, s, async (db, a) => {
    const params = [ticket, s.workspace_id, s.actor_id, a.authority];
    const where =
      "ticket=$1 AND workspace_id=$2 AND actor_id=$3 AND authority=$4 AND expires_at>clock_timestamp()";
    const row = (
      await db.query<{
        status: "queued" | "working" | "ready" | "failed";
        secret: Buffer;
        format: "xlsx" | "csv";
        until: number;
      }>(
        `SELECT status,secret,spec->>'format' AS format,
     floor(extract(epoch from least(expires_at,clock_timestamp()+interval '90 seconds')))::int AS until
     FROM signal_conversation_exports WHERE ${where}`,
        params,
      )
    ).rows[0];
    if (!row) return null;
    if (row.status !== "ready") return proof ? null : { status: row.status };
    if (!proof)
      return {
        status: row.status,
        until: row.until,
        signature: sign(row.secret, s, ticket, row.until).toString("hex"),
      };
    if (
      !Number.isSafeInteger(proof.until) ||
      proof.until > row.until ||
      !/^[a-f0-9]{64}$/u.test(proof.signature) ||
      !timingSafeEqual(sign(row.secret, s, ticket, proof.until), Buffer.from(proof.signature, "hex"))
    )
      return null;
    const file = await db.query<{ bytes: Buffer }>(
      `SELECT bytes FROM signal_conversation_exports
      WHERE ${where} AND status='ready' AND clock_timestamp()<to_timestamp($5)`,
      [...params, proof.until],
    );
    return file.rows[0] ? { bytes: file.rows[0].bytes, format: row.format } : null;
  });
}
