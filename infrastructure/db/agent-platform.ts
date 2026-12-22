import type { Pool, PoolClient } from "pg";
import type { PublicationScope } from "./study-publication";
import { authorized } from "./study-revisions";

type DB = Pick<Pool, "connect" | "query">;
type Store = { slot: string; remote_id: string | null; retired_at: string | null };
export async function reserveMemory(pool: DB, brand: string) {
  const inserted = await pool.query<Store>(
    `INSERT INTO agent_brand_memory(organization_id,brand_id)
   SELECT organization_id,id FROM brands WHERE id=$1 AND status='active' AND organization_id IS NOT NULL FOR SHARE
   ON CONFLICT DO NOTHING RETURNING slot,remote_id,retired_at`,
    [brand],
  );
  if (inserted.rows[0]) return { ...inserted.rows[0], fresh: true };
  const pending = await pool.query<Store>(
    `SELECT m.slot FROM agent_brand_memory m
    JOIN brands b ON b.id=m.brand_id AND b.organization_id=m.organization_id
    WHERE m.brand_id=$1 AND b.status='active' AND m.remote_id IS NULL AND m.retired_at IS NULL`,
    [brand],
  );
  return pending.rows[0] ? { ...pending.rows[0], fresh: false } : undefined;
}

// Allow time for the first create to finish or become visible. Only one
// contender renews the lease. No DB transaction spans a remote call.
export async function retryMemory(pool: DB, slot: string) {
  const result = await pool.query(
    `UPDATE agent_brand_memory SET claimed_at=clock_timestamp()
    WHERE slot=$1 AND remote_id IS NULL AND retired_at IS NULL
      AND claimed_at < clock_timestamp() - interval '2 minutes'`,
    [slot],
  );
  return result.rowCount === 1;
}
export async function saveMemory(pool: DB, slot: string, id: string) {
  const result = await pool.query(
    "UPDATE agent_brand_memory SET remote_id=$2 WHERE slot=$1 AND (remote_id IS NULL OR remote_id=$2) RETURNING slot",
    [slot, id],
  );
  if (!result.rowCount) throw Error("store_conflict");
}
export async function retireStores(pool: DB, archive: (id: string) => Promise<void>) {
  const pending = await pool.query<Store>(`SELECT slot,remote_id FROM agent_brand_memory
  WHERE retired_at IS NOT NULL AND archived_at IS NULL AND remote_id IS NOT NULL ORDER BY retired_at LIMIT 16`);
  for (const row of pending.rows) {
    await archive(row.remote_id!);
    await pool.query(
      "UPDATE agent_brand_memory SET archived_at=clock_timestamp() WHERE slot=$1 AND retired_at IS NOT NULL",
      [row.slot],
    );
  }
}
async function withTeam<T>(pool: DB, s: PublicationScope, fn: (db: PoolClient) => Promise<T>) {
  if (!s.team) throw Error("team_required");
  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    if (!(await authorized(db, s))) throw Error("scope_denied");
    const value = await fn(db);
    await db.query("COMMIT");
    return value;
  } catch (e) {
    await db.query("ROLLBACK");
    throw e;
  } finally {
    db.release();
  }
}
export async function memoryFor(pool: DB, s: PublicationScope) {
  return withTeam(pool, s, async (db) => {
    const row = (
      await db.query<{ slot: string | null; remote_id: string | null }>(
        `SELECT m.slot,m.remote_id
    FROM brands b LEFT JOIN agent_brand_memory m ON m.brand_id=b.id AND m.organization_id=b.organization_id AND m.retired_at IS NULL
    WHERE b.id=$1 AND b.organization_id=$2 AND b.status='active' FOR SHARE OF b`,
        [s.brand, s.organization],
      )
    ).rows[0];
    if (!row) throw Error("inactive_brand");
    return row;
  });
}
export async function recordAgentEvent(
  pool: DB,
  event: { id: string; remote: string; kind: string; time: string },
) {
  await pool.query(
    `INSERT INTO agent_session_events(event_id,remote_id,kind,occurred_at)
    VALUES ($1,$2,$3,$4::timestamptz)
    ON CONFLICT DO NOTHING`,
    [event.id, event.remote, event.kind, event.time],
  );
}

// An arbitrary idle event never means a study is ready. Check the private
// journal and the current study together, under the actor's live grant.
export function readyStudy(pool: DB, s: PublicationScope) {
  return withTeam(
    pool,
    s,
    async (db) =>
      (
        await db.query(
          `SELECT FROM study_agent_sessions j
   JOIN agent_session_events e ON e.remote_id=j.remote_id AND e.kind='session.status_idled'
   JOIN signal_studies a ON a.workspace_id=j.workspace_id AND a.id::text=(j.journal#>>'{tools,study,study}')
   WHERE j.organization_id=$1 AND j.workspace_id=$2 AND j.brand_id=$3 AND j.actor_id=$4
     AND a.status='completed' AND a.step='published' AND NOT a.receipt ? 'discarded'
     AND e.received_at>now()-interval '1 day' LIMIT 1`,
          [s.organization, s.workspace, s.brand, s.actor],
        )
      ).rowCount === 1,
  );
}

export async function trackUpload(db: DB, file: string, session?: string) {
  if (!session) await db.query("INSERT INTO agent_upload_retention(file_id) VALUES($1)", [file]);
  else
    await db.query("UPDATE agent_upload_retention SET remote_id=$2 WHERE file_id=$1 AND remote_id IS NULL", [
      file,
      session,
    ]);
}
export async function removeUploads(db: DB, remove: (id: string) => Promise<void>) {
  const rows = await db.query<{ file_id: string }>(`SELECT file_id FROM agent_upload_retention u
    WHERE uploaded_at < now()-interval '1 hour' AND NOT EXISTS
    (SELECT FROM study_agent_sessions s WHERE s.remote_id=u.remote_id)
    ORDER BY uploaded_at LIMIT 8`);
  for (const row of rows.rows) {
    await remove(row.file_id);
    await db.query("DELETE FROM agent_upload_retention WHERE file_id=$1", [row.file_id]);
  }
}

// A delayed webhook gets the full retention window. Spend has its own permanent receipts.
export async function pruneAgentSessionEvents(db: Pick<Pool, "query">) {
  const result = await db.query(`WITH expired AS (
    SELECT event_id FROM agent_session_events
    WHERE received_at < now() - interval '90 days'
    ORDER BY received_at, event_id LIMIT 500 FOR UPDATE SKIP LOCKED
  )
  DELETE FROM agent_session_events e USING expired WHERE e.event_id=expired.event_id`);
  return result.rowCount ?? 0;
}
