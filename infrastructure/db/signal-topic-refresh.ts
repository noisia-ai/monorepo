import { refreshRegistryFacets } from "./signal-registry-facets";
import type { Pool, PoolClient } from "pg";
import { signalListeningInternalsV1 } from "./signal-listening-configuration";
import { rebuildTopicFacts } from "./signal-topic-facts";

export type TopicStep = "rebuildTopicFacts" | "refreshRegistryFacets" | "refreshGovernedCoverage" | "refreshStudioMap" | "queue";
type Observe = (step:TopicStep, brand?:string) => void;
type Database = Pick<Pool, "connect" | "query">;

// A workspace with a completed cycle predating 0317 needs one initial build. Retain only
// an invalid stamp after eviction so a restart will not warm an unused map again.
export async function seedTopicRefresh(database: Database) {
  // Old workers acknowledged 0319 without writing 0320's markers, and
  // skipped import facts for classified workspaces. Repair that gap once.
  await database.query(`UPDATE public.signal_registry_facets f
    SET revision=f.revision+1,changed_at=clock_timestamp()
    WHERE f.built_revision=f.revision AND f.rights_digest IS NULL
      AND EXISTS (SELECT 1 FROM public.signal_mass_labeling_maps m WHERE m.workspace_id=f.workspace_id)`);
  await database.query(`INSERT INTO public.signal_studio_pending(workspace_id,coverage)
    SELECT f.workspace_id,k.coverage FROM public.signal_registry_facets f CROSS JOIN (VALUES(true),(false)) k(coverage)
    WHERE f.built_revision=f.revision
      AND CASE WHEN k.coverage THEN f.governed IS NULL ELSE
        EXISTS (SELECT 1 FROM public.signal_mass_labeling_selections s WHERE s.workspace_id=f.workspace_id)
        AND NOT EXISTS (SELECT 1 FROM public.signal_studio_maps m
          WHERE m.workspace_id=f.workspace_id AND m.registry_revision=f.revision) END
      AND NOT EXISTS(SELECT 1 FROM public.signal_studio_pending d
        WHERE d.workspace_id=f.workspace_id AND d.coverage=k.coverage)`);
  await database.query(`INSERT INTO signal_map_refresh_queue(workspace_id,reason)
    SELECT DISTINCT c.workspace_id,'membership' FROM signal_listening_cycles c
    WHERE c.status='completed' AND NOT EXISTS (SELECT FROM signal_topic_fact_states s WHERE s.workspace_id=c.workspace_id) ORDER BY c.workspace_id ON CONFLICT DO NOTHING`);
}

export type TopicJob = { workspace_id: string; step: TopicStep };
export type TopicDelay = TopicJob & { cooling: boolean };
/**
 * While a workspace is being classified, listened to or reviewed, every page it writes leaves a marker, and the map
 * Studio reads was rebuilt whole for each of them: once a minute for hours, next to the run that caused it. So the
 * markers of a workspace with a run under way wait. Its map is rebuilt once the run ends, or when the oldest marker
 * has waited this long, so a change made from outside in the meantime, or a run that never ends, is still served.
 * Membership markers also move with each page of answers. Defer those until the writer
 * commits its terminal state. Keep explicit selection, lexicon and expiration work eligible.
 */
export const SIGNAL_STUDIO_MAP_QUIET_MINUTES_V1 = 15;
export async function nextTopicRefresh(database: Database, delays: TopicDelay[] = [], quiet_minutes = SIGNAL_STUDIO_MAP_QUIET_MINUTES_V1) {
  const { rows } = await database.query<TopicJob>(
    `WITH delays AS (
      SELECT * FROM jsonb_to_recordset($1::jsonb) AS d(workspace_id uuid, step text, cooling boolean)
    ), work AS (
      SELECT workspace_id,'rebuildTopicFacts' step,0 priority,min(changed_at) since,bool_and(reason='membership') marker FROM signal_map_refresh_queue
      GROUP BY workspace_id
      UNION ALL
      SELECT workspace_id,'refreshRegistryFacets',2,changed_at,false FROM public.signal_registry_facets
      WHERE built_revision<revision OR readiness_revision IS DISTINCT FROM revision OR readiness_until<=now()
      UNION ALL
      SELECT workspace_id,CASE WHEN coverage THEN 'refreshGovernedCoverage' ELSE 'refreshStudioMap' END,
        3,min(changed_at),NOT coverage FROM public.signal_studio_pending GROUP BY workspace_id,coverage
      UNION ALL
      SELECT workspace_id,'refreshStudioMap',3,expires_at,false FROM public.signal_studio_maps WHERE expires_at<=now()
      UNION ALL
      SELECT workspace_id,'rebuildTopicFacts',4,served_at,false FROM signal_topic_fact_states
      WHERE served_at < now()-interval '7 days' AND source_digest<>'evicted'
    ) SELECT w.workspace_id,w.step FROM work w
      WHERE NOT EXISTS (SELECT FROM delays d WHERE d.workspace_id=w.workspace_id AND d.cooling AND d.step IN (w.step,'queue'))
        AND (priority<>3 OR NOT EXISTS (SELECT FROM public.signal_registry_facets f
          WHERE f.workspace_id=w.workspace_id AND f.built_revision<f.revision))
        AND (NOT w.marker OR w.since<=now()-make_interval(mins=>$2::int) OR NOT (
          EXISTS (SELECT FROM signal_labeling_runs run WHERE run.workspace_id=w.workspace_id AND run.status IN('queued','running'))
          OR EXISTS (SELECT FROM signal_listening_runs run WHERE run.workspace_id=w.workspace_id AND run.status IN('queued','running'))
          OR EXISTS (SELECT FROM signal_listening_cycles cycle WHERE cycle.workspace_id=w.workspace_id AND cycle.status IN('queued','running'))))
      ORDER BY EXISTS (SELECT FROM delays d WHERE d.workspace_id=w.workspace_id AND d.step IN (w.step,'queue')),
        priority,since,w.workspace_id,w.step LIMIT 1`,
    [JSON.stringify(delays), quiet_minutes],
  );
  return rows[0];
}

// Never take a queue row lock over the expensive build. A competing writer changes its
// revision in its own transaction. A serialization failure discards the entire snapshot.
export async function consumeTopicRefresh(client: Pick<PoolClient, "query">, workspace: string, observe?: Observe, target?: TopicStep) {
  const lock = await client.query(
    `SELECT pg_try_advisory_xact_lock(hashtextextended('topic-facts:'||$1,0)) acquired`,
    [workspace],
  );
  if (!lock.rows[0]?.acquired) return "busy";
  const pending = (
    await client.query<{ reason: string; revision: string }>(
      `SELECT reason,revision::text FROM signal_map_refresh_queue
    WHERE workspace_id=$1 ORDER BY reason`,
      [workspace],
    )
  ).rows;
  // Give pending maps priority. A failed registry read cannot prevent their publication.
  if (target==="refreshRegistryFacets" || (!target && !pending.length)) {
    observe?.("refreshRegistryFacets");
    if (await refreshRegistryFacets(client,workspace)) return "built";
    if (target) return "idle";
    observe?.("queue");
  }
  if (!pending.length) {
    const expired = await client.query(
      `UPDATE signal_topic_fact_states SET source_digest='evicted'
       WHERE workspace_id=$1 AND served_at < now()-interval '7 days' AND source_digest<>'evicted'`,
      [workspace],
    );
    if (expired.rowCount) {
      await client.query("DELETE FROM signal_topic_facts WHERE workspace_id=$1", [workspace]);
      await client.query("DELETE FROM signal_topic_day_bins WHERE workspace_id=$1", [workspace]);
      return "expired";
    }
    if (target || !(await client.query("SELECT 1 FROM signal_topic_fact_states WHERE workspace_id=$1 AND source_digest<>'evicted'",[workspace])).rowCount)
      return "idle";
  }
  observe?.("rebuildTopicFacts");
  const result = await rebuildTopicFacts(client, workspace);
  await acknowledge();
  return result;

  async function acknowledge() {
    for (const row of pending)
      await client.query(
        `DELETE FROM signal_map_refresh_queue WHERE workspace_id=$1 AND reason=$2 AND revision=$3`,
        [workspace, row.reason, row.revision],
      );
  }
}

export function refreshQueuedTopicFacts(database: Database, workspace: string, observe?: Observe, target?: TopicStep) {
  return signalListeningInternalsV1.transaction(database, async (client) => {
    await client.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
    if (observe) observe("queue",(await client.query("SELECT brand_id FROM signal_workspaces WHERE id=$1",[workspace])).rows[0]?.brand_id);
    if (!(await client.query("SELECT pg_try_advisory_xact_lock(hashtextextended('topic-facts:'||$1,0)) acquired",[workspace])).rows[0]?.acquired)
      return "busy";
    // Commit the registry before building the classified projection. Never
    // hold its writer lock while joining the classifier and provider tables.
    if (target) observe?.(target);
    if (target==="refreshGovernedCoverage" || target==="refreshStudioMap" || (!target && !(await client.query(`SELECT 1 FROM signal_map_refresh_queue WHERE workspace_id=$1
         UNION ALL SELECT 1 FROM public.signal_registry_facets WHERE workspace_id=$1 AND revision>built_revision`,[workspace])).rowCount)) {
      if (target && (await client.query("SELECT 1 FROM public.signal_registry_facets WHERE workspace_id=$1 AND revision>built_revision",[workspace])).rowCount) return "busy";
      const coverage = target!=="refreshStudioMap" && await client.query("DELETE FROM public.signal_studio_pending WHERE workspace_id=$1 AND coverage",[workspace]);
      if (coverage && coverage.rowCount) {
        observe?.("refreshGovernedCoverage");
        const { refreshGovernedCoverage } = await import("./admin-workspace-corpus-summary");
        await refreshGovernedCoverage(client, workspace);
        return "built";
      }
      if (target==="refreshGovernedCoverage") return "idle";
      const pending = await client.query("DELETE FROM public.signal_studio_pending WHERE workspace_id=$1 AND NOT coverage",[workspace]);
      if (pending.rowCount || (await client.query("SELECT 1 FROM public.signal_studio_maps WHERE workspace_id=$1 AND expires_at<=now()",[workspace])).rowCount) {
        observe?.("refreshStudioMap");
        const { refreshStudioMap } = await import("./signal-workspace-topics-serving");
        await refreshStudioMap(client,workspace,database);
        return "built";
      }
    }
    if (target==="refreshStudioMap") return "idle";
    return consumeTopicRefresh(client, workspace, observe, target);
  });
}
