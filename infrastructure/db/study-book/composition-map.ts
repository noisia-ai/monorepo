import type { Pool } from "pg";
import { refreshQueuedTopicFacts } from "../signal-topic-refresh";
import { studioMap } from "../signal-workspace-topics-serving";
import { transaction, type Scope } from "./composition-revisions";
import { scoped, requireMap } from "./data-scope";

// A classification update between units invalidates the projection even when
// the editor still has access. Use the worker's locked refresh, never remove a
// marker or read stale roots to get past the rights check.
export async function prepareRecoveryMap(pool: Pool, s: Scope) {
  const ready = await scoped(pool,s,async (db,ctx) =>
    !!ctx.map && !!await studioMap(db,s.workspace,ctx.map));
  if (ready) return true;
  // Recheck the processing capability before asking for a rebuild. A change
  // in effective rights can invalidate the digest without leaving a marker.
  await transaction(pool,s,async db => {
    await db.query(`INSERT INTO signal_studio_pending(workspace_id)
      SELECT workspace_id FROM signal_studies st
      WHERE st.workspace_id=$1 AND st.id=$2
        AND NOT EXISTS (SELECT FROM signal_studio_maps m WHERE m.workspace_id=$1 AND m.map_id<>st.base_map_id)
        AND NOT EXISTS (SELECT FROM signal_studio_pending WHERE workspace_id=$1 AND NOT coverage)`,
      [s.workspace,s.study]);
  });
  for (const step of ["refreshRegistryFacets","refreshStudioMap"] as const) {
    if (await refreshQueuedTopicFacts(pool,s.workspace,undefined,step) === "busy") return false;
  }
  await scoped(pool,s,(db,ctx)=>requireMap(db,s,ctx));
  return true;
}
