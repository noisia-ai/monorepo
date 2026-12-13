import { assertAgentMonitoringSeries } from "./agent-monitoring.assertions";
import assert from "node:assert/strict";
import type { Pool } from "pg";
import { SIGNAL_STUDY_STANCE_WRITE_SQL_V1 } from "../signal-study-stance";
import { findSignalWorkspaceMonitoringBehindV1, loadSignalWorkspaceTopicsOverviewV1, refreshSignalWorkspaceMonitoringAggregateV1,
  SIGNAL_MONITORING_SEGMENTS_V1, SIGNAL_WORKSPACE_RIGHTS_DIGEST_SQL_V1 } from "../signal-workspace-topics-serving";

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
    // A read of Topics plans its statement with index scans off, as Monitoring does, and leaves the setting as it was.
    const scans = (await query("SHOW enable_indexscan")).rows[0]!.enable_indexscan;
    const topics = await loadSignalWorkspaceTopicsOverviewV1(page);
    assert.ok(topics && topics.denominator >= 0, "the Topics page is read");
    assert.equal((await query("SHOW enable_indexscan")).rows[0]!.enable_indexscan, scans, "a read of Topics leaves index scans as it found them");
    const computed = await read();
    await assertAgentMonitoringSeries(access, computed.monitoring!.series);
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

    // Something the view was computed from moved, and the step has not computed it again yet: the visit reads the kept
    // view, which says it is being updated and since when it stands. Everything else in it is the kept view.
    const key = (await query("SELECT state_key FROM signal_workspace_monitoring_aggregates WHERE workspace_id=$1 AND conversation_segment='conversation'", [access.workspace_id])).rows[0]!.state_key as string;
    const set = (assignment: string, values: unknown[] = []) => query(`UPDATE signal_workspace_monitoring_aggregates SET ${assignment} WHERE workspace_id=$1 AND conversation_segment='conversation'`,
      [access.workspace_id, ...values]);
    await set("state_key='sha256:'||repeat('0',64)");
    const meanwhile = await read() as Awaited<ReturnType<typeof read>> & { kept_view?: { updating: boolean; computed_at: string } };
    assert.equal(meanwhile.observed_at, kept[0]!.observed_at, "the kept view is served while it is computed again");
    assert.equal(meanwhile.kept_view?.updating, true);
    assert.match(meanwhile.kept_view!.computed_at, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u);
    assert.deepEqual({ ...meanwhile, kept_view: undefined }, { ...served, kept_view: undefined });
    // A view the step has not confirmed for longer than it takes to compute them all again is not served: the visit computes.
    await set("computed_at=clock_timestamp()-interval '7 hours'");
    const old = await read() as typeof meanwhile;
    assert.notEqual(old.observed_at, kept[0]!.observed_at);
    assert.equal(old.kept_view, undefined);
    await set("computed_at=clock_timestamp()");
    // Never for other sources than the reader may see today: the visit computes, and says nothing of updating.
    const rights = (await query("SELECT rights_digest FROM signal_workspace_monitoring_aggregates WHERE workspace_id=$1 AND conversation_segment='conversation'", [access.workspace_id])).rows[0]!.rights_digest as string;
    await set("rights_digest='sha256:'||repeat('1',64)");
    const other = await read() as typeof meanwhile;
    assert.notEqual(other.observed_at, kept[0]!.observed_at, "a view kept for other rights is never served");
    assert.equal(other.kept_view, undefined);
    // Back as it was kept: the visit reads the row again, and it says nothing of updating.
    await set("state_key=$2,rights_digest=$3", [key, rights]);
    const back = await read() as typeof meanwhile;
    assert.equal(back.observed_at, kept[0]!.observed_at);
    assert.equal(back.kept_view, undefined);

    // The digest of rights is read from the sources, their licences and their retention alone, with no mention read,
    // and it is the one the kept view was written with. When a retention ends it is another digest from that moment:
    // what was kept under the earlier one is no longer there to serve.
    await query("SAVEPOINT rights_end");
    try {
      const rightsOf = async () => (await query(SIGNAL_WORKSPACE_RIGHTS_DIGEST_SQL_V1, [access.workspace_id])).rows[0]!.digest as string;
      const allowed = await rightsOf();
      assert.equal(allowed, rights, "the digest read without the mentions is the one the view carries");
      const ended = (await query(`UPDATE signal_retention_policies SET status='retired',effective_to=now(),updated_at=now()
        WHERE workspace_id=$1 AND status='active' RETURNING id`, [access.workspace_id])).rows.length;
      assert.ok(ended > 0, "the brand's sources are kept under a retention");
      assert.notEqual(await rightsOf(), allowed, "a retention that ended leaves another digest of rights");
    } finally {
      await query("ROLLBACK TO SAVEPOINT rights_end");
      await query("RELEASE SAVEPOINT rights_end");
    }

    // A person takes a mention out by hand. The kept view may show it among its conversations, so it is not served, not
    // even as a view being updated: the visit computes the page and the step keeps it again.
    const taken = (await query(`SELECT item.root_id::text root_id FROM signal_mass_labeling_items item JOIN signal_mass_labeling_selections selection ON selection.map_id=item.map_id
      WHERE selection.workspace_id=$1 ORDER BY item.ordinal LIMIT 1`, [access.workspace_id])).rows[0]!.root_id as string;
    await query(`INSERT INTO signal_mention_governance_events(workspace_id,mention_id,action,previous_inclusion_status,next_inclusion_status,next_exclusion_reason,actor_user_id,reason,idempotency_key)
      VALUES($1,$2,'exclude','included','excluded','out of scope',$3,'taken out by hand','sha256:'||repeat('2',64))`, [access.workspace_id, taken, access.actor_user_id]);
    const decided = await read() as typeof meanwhile;
    assert.notEqual(decided.observed_at, kept[0]!.observed_at, "a view kept before a person took a mention out is not served");
    assert.equal(decided.kept_view, undefined);
    const afterDecision = await refresh();
    assert.deepEqual([afterDecision.computed, afterDecision.kept], [true, true], "what a person decided of a mention is part of what the view is computed from");
    const renewed = (await rows())[0]!;
    const seen = await read() as typeof meanwhile;
    assert.equal(seen.observed_at, renewed.observed_at);
    assert.equal(seen.kept_view, undefined);
    kept[0] = renewed;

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
