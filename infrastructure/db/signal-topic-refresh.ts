import { refreshRegistryFacets } from "./signal-registry-facets";
import type { Pool, PoolClient } from "pg";
import { signalListeningInternalsV1 } from "./signal-listening-configuration";
import { rebuildTopicFacts } from "./signal-topic-facts";

type Database = Pick<Pool, "connect" | "query">;

// A workspace with a completed cycle predating 0317 needs one initial build. Retain its
// acknowledged marker after eviction so a restart will not warm an unused map again.
export async function seedTopicRefresh(database: Database) {
  await database.query(`INSERT INTO signal_map_refresh_queue(workspace_id,reason)
    SELECT DISTINCT c.workspace_id,'membership' FROM signal_listening_cycles c
    WHERE c.status='completed' ORDER BY c.workspace_id ON CONFLICT DO NOTHING`);
}

export async function nextTopicRefresh(database: Database, failed: string[], inspected: string[]) {
  const { rows } = await database.query<{ workspace_id: string }>(
    `WITH work AS (
    SELECT workspace_id,0 priority,min(changed_at) since FROM signal_map_refresh_queue
    WHERE revision>completed_revision GROUP BY workspace_id
    UNION ALL
    SELECT workspace_id,2,changed_at FROM public.signal_registry_facets WHERE built_revision<revision
    UNION ALL
    SELECT workspace_id,3,min(changed_at) FROM public.signal_studio_pending GROUP BY workspace_id
    UNION ALL
    SELECT workspace_id,3,expires_at FROM public.signal_studio_maps WHERE expires_at<=now()
    UNION ALL
    SELECT workspace_id,1,served_at FROM signal_topic_fact_states
    WHERE served_at < now()-interval '7 days' OR NOT (workspace_id=ANY($2::uuid[]))
  ) SELECT workspace_id FROM work WHERE NOT (workspace_id=ANY($1::uuid[]))
    ORDER BY priority,since,workspace_id LIMIT 1`,
    [failed, inspected],
  );
  return rows[0]?.workspace_id;
}

// Never take a queue row lock over the expensive build. A competing writer changes its
// revision in its own transaction. A serialization failure discards the entire snapshot.
export async function consumeTopicRefresh(client: Pick<PoolClient, "query">, workspace: string) {
  const lock = await client.query(
    `SELECT pg_try_advisory_xact_lock(hashtextextended('topic-facts:'||$1,0)) acquired`,
    [workspace],
  );
  if (!lock.rows[0]?.acquired) return "busy";
  const pending = (
    await client.query<{ reason: string; revision: string }>(
      `SELECT reason,revision::text FROM signal_map_refresh_queue
    WHERE workspace_id=$1 AND revision>completed_revision ORDER BY reason`,
      [workspace],
    )
  ).rows;
  // Give pending maps priority. A failed registry read cannot prevent their publication.
  if (!pending.length && await refreshRegistryFacets(client,workspace)) return "built";
  const expired = await client.query(
    `DELETE FROM signal_topic_fact_states WHERE workspace_id=$1
    AND served_at < now()-interval '7 days' RETURNING 1`,
    [workspace],
  );
  if (expired.rows.length) {
    await acknowledge();
    return "expired";
  }
  if (
    !pending.length &&
    !(await client.query("SELECT 1 FROM signal_topic_fact_states WHERE workspace_id=$1", [workspace])).rows
      .length
  )
    return "idle";
  const result = await rebuildTopicFacts(client, workspace);
  await acknowledge();
  return result;

  async function acknowledge() {
    for (const row of pending)
      await client.query(
        `UPDATE signal_map_refresh_queue
      SET completed_revision=$3 WHERE workspace_id=$1 AND reason=$2
        AND revision=$3 AND completed_revision<$3`,
        [workspace, row.reason, row.revision],
      );
  }
}

export function refreshQueuedTopicFacts(database: Database, workspace: string) {
  return signalListeningInternalsV1.transaction(database, async (client) => {
    await client.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
    if (!(await client.query("SELECT pg_try_advisory_xact_lock(hashtextextended('topic-facts:'||$1,0)) acquired",[workspace])).rows[0]?.acquired)
      return "busy";
    // Commit the registry before building the classified projection. Never
    // hold its writer lock while joining the classifier and provider tables.
    if (!(await client.query(`SELECT 1 FROM signal_map_refresh_queue WHERE workspace_id=$1 AND revision>completed_revision
         UNION ALL SELECT 1 FROM public.signal_registry_facets WHERE workspace_id=$1 AND revision>built_revision`,[workspace])).rowCount) {
      const coverage = await client.query("DELETE FROM public.signal_studio_pending WHERE workspace_id=$1 AND coverage",[workspace]);
      if (coverage.rowCount) {
        const { refreshGovernedCoverage } = await import("./admin-workspace-corpus-summary");
        await refreshGovernedCoverage(client, workspace);
        return "built";
      }
      const pending = await client.query("DELETE FROM public.signal_studio_pending WHERE workspace_id=$1 AND NOT coverage",[workspace]);
      if (pending.rowCount || (await client.query("SELECT 1 FROM public.signal_studio_maps WHERE workspace_id=$1 AND expires_at<=now()",[workspace])).rowCount) {
        const { refreshStudioMap } = await import("./signal-workspace-topics-serving");
        await refreshStudioMap(client,workspace,database);
        return "built";
      }
    }
    return consumeTopicRefresh(client, workspace);
  });
}
