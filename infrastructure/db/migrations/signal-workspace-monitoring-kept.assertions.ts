import assert from "node:assert/strict";
import type { Pool } from "pg";
import { SIGNAL_STUDY_STANCE_WRITE_SQL_V1 } from "../signal-study-stance";
import { findSignalWorkspaceMonitoringBehindV1, loadSignalWorkspaceTopicsOverviewV1, refreshSignalWorkspaceMonitoringAggregateV1,
  SIGNAL_MONITORING_SEGMENTS_V1 } from "../signal-workspace-topics-serving";

/**
 * The default view of the Monitoring page, kept: on the migrated schema, what is kept is what a visit computes, a view
 * that is not the default one is still computed, and a row computed for another kind of brand is never served.
 */
export async function assertSignalWorkspaceMonitoringKeptV1(input: {
  access: { database: Pool; workspace_id: string; actor_user_id: string; timezone?: string };
  query: (sql: string, values?: unknown[]) => Promise<{ rows: Array<Record<string, unknown>> }>;
}) {
  const { access, query } = input;
  await query("SAVEPOINT monitoring_kept");
  try {
    const page = { ...access, conversation_segment: "conversation" as const, category_focus: ["about" as const, "undetermined" as const] };
    const read = async () => {
      const view = await loadSignalWorkspaceTopicsOverviewV1(page, { surface: "monitoring" });
      assert.ok(view?.monitoring, "the brand is served from a map");
      // As it travels: what is not defined is not there.
      return JSON.parse(JSON.stringify(view)) as NonNullable<typeof view> & { observed_at: string; scope_digest: string; consumer_indicators?: { mixed?: number } };
    };
    const rows = async () => (await query(`SELECT conversation_segment,stance_kind,direction_rule,payload->>'observed_at' observed_at,payload->>'scope_digest' scope,
      payload#>>'{monitoring,scope_digest}' monitoring_scope FROM signal_workspace_monitoring_aggregates WHERE workspace_id=$1 ORDER BY 1`, [access.workspace_id])).rows;
    const refresh = (conversation_segment: typeof SIGNAL_MONITORING_SEGMENTS_V1[number] = "conversation") => refreshSignalWorkspaceMonitoringAggregateV1({ database: access.database,
      workspace_id: access.workspace_id, conversation_segment, timezone: access.timezone ?? "UTC" });

    assert.deepEqual(await rows(), [], "nothing is kept before the step runs");
    const computed = await read();
    const first = await refresh();
    assert.deepEqual([first.computed, first.kept], [true, true]);
    const kept = await rows();
    assert.equal(kept.length, 1);
    // The kept row says the kind of brand and the rule it was computed with, and holds nothing of a reader.
    assert.deepEqual([kept[0]!.conversation_segment, kept[0]!.stance_kind, kept[0]!.direction_rule, kept[0]!.scope, kept[0]!.monitoring_scope],
      ["conversation", "consumption", "mass-trigger-barrier@0.7", "", ""]);

    const served = await read();
    assert.equal(served.observed_at, kept[0]!.observed_at, "the visit reads the kept row: it says when it was observed");
    assert.notEqual(served.observed_at, computed.observed_at);
    assert.deepEqual({ ...served, observed_at: null }, { ...computed, observed_at: null },
      "what is kept is what a visit computes: every count, every series, the consumer indicators and the reader's own scope digest");

    // Asked again with nothing changed, nothing is computed: the row is the same one.
    const again = await refresh();
    assert.deepEqual([again.computed, again.kept], [false, true]);
    assert.equal((await rows())[0]!.observed_at, kept[0]!.observed_at);

    // A view that is not the default one is computed for the visit: another segment, or every label.
    const whole = await loadSignalWorkspaceTopicsOverviewV1({ ...page, conversation_segment: "all" }, { surface: "monitoring" });
    assert.notEqual(whole!.observed_at, kept[0]!.observed_at);
    const every = await loadSignalWorkspaceTopicsOverviewV1({ ...access, conversation_segment: "conversation" }, { surface: "monitoring" });
    assert.notEqual(every!.observed_at, kept[0]!.observed_at, "a request that names no labels is not the page's default view");

    // The brand is marked as a matter of position: the kept row is of another kind of brand and is not served.
    await query(SIGNAL_STUDY_STANCE_WRITE_SQL_V1, [access.workspace_id, "position", "human", access.actor_user_id]);
    const marked = await read();
    assert.notEqual(marked.observed_at, kept[0]!.observed_at, "a row computed for a brand of consumers is not served to a brand of position");
    assert.equal(typeof marked.consumer_indicators?.mixed, "number", "and what is computed is the reading of position");
    // The step keeps it again, as what it now is; the visit reads that.
    const remade = await refresh();
    assert.deepEqual([remade.computed, remade.kept], [true, true]);
    const now = await rows();
    assert.deepEqual([now.length, now[0]!.stance_kind, now[0]!.direction_rule], [1, "position", "signal-position-direction-v1@0.6"]);
    const after = await read();
    assert.equal(after.observed_at, now[0]!.observed_at);
    assert.deepEqual({ ...after, observed_at: null }, { ...marked, observed_at: null });

    // What the worker looks at next is a segment of a served map, and never one it was told to leave.
    const behind = await findSignalWorkspaceMonitoringBehindV1(access.database, []);
    if (behind) assert.ok(SIGNAL_MONITORING_SEGMENTS_V1.includes(behind.conversation_segment));
    const left = await findSignalWorkspaceMonitoringBehindV1(access.database, SIGNAL_MONITORING_SEGMENTS_V1.map(segment => `${access.workspace_id}:${segment}`));
    assert.notEqual(left?.workspace_id, access.workspace_id);
  } finally {
    await query("ROLLBACK TO SAVEPOINT monitoring_kept");
    await query("RELEASE SAVEPOINT monitoring_kept");
  }
}
