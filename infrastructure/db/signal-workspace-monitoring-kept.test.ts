import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { findSignalWorkspaceMonitoringBehindV1, signalMonitoringDirectionRuleV1, SIGNAL_MONITORING_AGGREGATES_BEHIND_SQL_V1, SIGNAL_MONITORING_AGGREGATE_WRITE_SQL_V1,
  SIGNAL_MONITORING_KEPT_WHILE_UPDATING_V1, SIGNAL_MONITORING_MENTION_DECISIONS_SQL_V1, SIGNAL_MONITORING_SEGMENTS_V1, SIGNAL_MONITORING_STORED_CONTRACT_V1 } from "./signal-workspace-topics-serving";

/**
 * The default view of the Monitoring page is kept, one row per map and segment, and served only for exactly what it was
 * computed from. Rehearsed on a real brand: the visit that computed the page took 52 s and 28 statements; the same
 * visit reading the kept row took under 10 s, with an answer equal to the computed one in every field. The integration
 * test on the migrated schema holds that equality (`signal-workspace-monitoring-kept.assertions.ts`).
 */
const source = readFileSync(new URL("./signal-workspace-topics-serving.ts", import.meta.url), "utf8");
const flat = (sql: string) => sql.replace(/\s+/gu, " ").trim();

test("a kept row says the kind of brand and the rule its trigger and barrier were read with", () => {
  assert.deepEqual(signalMonitoringDirectionRuleV1(undefined), { stance_kind: "consumption", direction_rule: "mass-trigger-barrier@0.7" });
  assert.deepEqual(signalMonitoringDirectionRuleV1(null), { stance_kind: "consumption", direction_rule: "mass-trigger-barrier@0.7" });
  assert.deepEqual(signalMonitoringDirectionRuleV1({ line: 0.6 }), { stance_kind: "position", direction_rule: "signal-position-direction-v1@0.6" });
  // Another line is another rule: a row read at one is never taken for the other.
  assert.notEqual(signalMonitoringDirectionRuleV1({ line: 0.7 }).direction_rule, signalMonitoringDirectionRuleV1({ line: 0.6 }).direction_rule);
  assert.equal(SIGNAL_MONITORING_STORED_CONTRACT_V1, "signal-workspace-monitoring-stored-v1");
  assert.deepEqual([...SIGNAL_MONITORING_SEGMENTS_V1], ["conversation", "all", "advertising", "hashtags"]);
});

test("a kept row is served only for the same map, segment, kind of brand, rule and rights, to a reader the server checked", () => {
  // The read: the map, the segment, the brand, its kind, the rule its two sides are read with and the rights of today
  // are in the condition. A row kept for other rights, or for another reading, is not there to serve.
  assert.ok(flat(source).includes("FROM signal_workspace_monitoring_aggregates WHERE map_id=$1::uuid AND conversation_segment=$2 AND workspace_id=$3::uuid "
    + "AND stance_kind=$4 AND direction_rule=$5 AND rights_digest=$6`"));
  assert.ok(flat(source).includes("[state.map_id, ctx.filters.conversation_segment ?? \"all\", args.workspace_id, state.stance_kind, state.direction_rule, state.rights])).rows[0];"));
  // It is reached only after the reader's right to see the brand was checked, and only for the page's surface.
  const load = source.slice(source.indexOf("export async function loadSignalWorkspaceTopicsOverviewV1(args: Args, options"));
  const checked = load.indexOf("const ctx = await context(client, args);"), kept = load.indexOf("await keptMonitoring(client, args, ctx) ?? monitoringWithin(client, args, ctx)");
  assert.ok(checked > 0 && kept > checked);
  assert.match(load.slice(checked, kept), /if \(options\?\.surface !== "monitoring"\) return topicsWithin\(client, args, ctx\);/u);
  // The only caller that reads the context without a reader is the step that keeps the row.
  assert.equal((source.match(/"none_the_server_itself"\)/gu) ?? []).length, 1);
  assert.match(source, /const ctx = await context\(client, reader, "none_the_server_itself"\);/u);
  // Nothing of a reader is kept: the digest of a scope is put back for each one.
  assert.match(source, /payload: \{ \.\.\.monitoringForReader\(await monitoringWithin\(client, reader, ctx\), ""\), kept_state \}/u);
  // What the view says of itself for the server stays on the server: it is taken out of whatever a reader is given.
  assert.match(source, /const \{ kept_state: _kept_state, \.\.\.kept \} = payload as/u);
  assert.match(source, /const kept = monitoringForReader\(row\.payload, massScopeDigest\(args, ctx, state\.rights\)\);/u);
});

test("when only what the view was computed from moved, the kept view is served saying it is being updated, and not for ever", () => {
  const kept = source.slice(source.indexOf("async function keptMonitoring("), source.indexOf("/** The reader of a kept view while it is computed"));
  // Computed from exactly what there is now: it is the page, and says nothing more.
  assert.match(kept, /if \(row\.state_key === state\.key\) return kept;/u);
  // Otherwise it is served only while the step that keeps the views is keeping up, and it says so and since when.
  assert.match(kept, /return row\.recent && same_decisions \? \{ \.\.\.kept, kept_view: \{ updating: true, computed_at: row\.computed_at \} \} : null;/u);
  assert.ok(flat(kept).includes("computed_at>=now()-interval '${SIGNAL_MONITORING_KEPT_WHILE_UPDATING_V1}' recent FROM signal_workspace_monitoring_aggregates"));
  // Never across a decision of a person about a mention: the view shows conversations with their text, and one taken
  // out since it was computed may be among them. The view says which decisions it was computed with, and they are
  // compared with the ones there are; a view kept before it said so is served only when there are none.
  assert.match(kept, /const with_decisions = row\.payload\.kept_state\?\.mention_decisions \?\? \{ events: 0, last: null \};/u);
  assert.match(kept, /const same_decisions = with_decisions\.events === state\.decided\.events && with_decisions\.last === state\.decided\.last;/u);
  assert.match(source, /const kept_state: KeptState = \{ mention_decisions: state\.decided \};/u);
  assert.equal(/created_at>=kept\.computed_at/u.test(source), false, "no clock is compared: a decision and a view may be written in one transaction");
  // That age is the one at which the step computes a view again whatever happened.
  assert.equal(SIGNAL_MONITORING_KEPT_WHILE_UPDATING_V1, "6 hours");
  assert.ok(SIGNAL_MONITORING_AGGREGATES_BEHIND_SQL_V1.includes("kept.computed_at<now()-interval '6 hours'"));
  // No row for these rights, this kind of brand and this rule: nothing is served, and the page is computed.
  assert.match(kept, /if \(!row\) return null;/u);
  // The state is not part of the read any more, and the rights still are.
  assert.equal(kept.includes("state_key=$"), false);
  assert.ok(kept.includes("rights_digest=$6"));
});

test("the state a row is computed from covers what the page depends on", () => {
  const state = source.slice(source.indexOf("async function monitoringState("), source.indexOf("function monitoringForReader("));
  for (const part of ["map: [map.id, map.map_digest, map.input_revision]", "current: ctx.is_current", "new_data_pending:", "selection: ctx.selection", "mass_r13_state:", "mass_study_policy:",
    "topics: displayedTopics(ctx)", "filters: ctx.filters", "membership_state:", "direction: { ...rule, position: ctx.mass_position ?? null", "attributes, position_answers"]) {
    assert.ok(state.includes(part), part);
  }
  // What people decided of single mentions is part of it, once the brand has such a decision: a mention taken out by
  // hand changes the counts and may be one of the conversations shown. A brand with none keeps the views it had.
  assert.equal(SIGNAL_MONITORING_MENTION_DECISIONS_SQL_V1, "SELECT count(*)::int events,max(created_at)::text last FROM signal_mention_governance_events WHERE workspace_id=$1::uuid");
  assert.ok(state.includes("await client.query<{ events: number; last: string | null }>(SIGNAL_MONITORING_MENTION_DECISIONS_SQL_V1, [args.workspace_id])"));
  assert.ok(state.includes("focus_rule: SIGNAL_MENTION_FOCUS_RULE_V1, ...(decided.events ? { mention_decisions: decided } : {}) });"));
  // The labels kept per mention, and the answers there are to the two questions of a brand of position.
  // By what they are read from and when they last changed: a read that wrote no row is no change, and moves no view.
  assert.ok(state.includes("SELECT state.sources_digest,${SIGNAL_MENTION_ATTRIBUTES_CHANGED_AT_SQL_V1}::text changed_at FROM signal_mass_labeling_attribute_states state WHERE state.map_id=$1::uuid"));
  assert.ok(state.includes("SELECT count(*)::int answers,max(created_at)::text last FROM signal_listening_answers WHERE workspace_id=$1::uuid AND question_id=ANY($2::bigint[])"));
  // No reader is part of it: the same row serves every reader the server lets in.
  assert.equal(state.includes("actor"), false);
});

test("the default view is the page's: no period, no country, the labels it shows when nobody chose, the selected topics", () => {
  const view = source.slice(source.indexOf("function monitoringDefaultView("), source.indexOf("async function monitoringState("));
  for (const part of ["Boolean(ctx.mass_labeling)", "!args.include_unselected", "filters.date_from === null", "filters.date_to === null", "filters.countries === undefined",
    "SIGNAL_MENTION_CATEGORY_FOCUS_SHOWN_V1"]) assert.ok(view.includes(part), part);
});

test("the row is written whole, one per map and segment", () => {
  assert.equal(flat(SIGNAL_MONITORING_AGGREGATE_WRITE_SQL_V1), "INSERT INTO signal_workspace_monitoring_aggregates AS kept "
    + "(workspace_id,map_id,conversation_segment,stance_kind,direction_rule,state_key,rights_digest,payload,compute_ms) VALUES($1::uuid,$2::uuid,$3,$4,$5,$6,$7,$8::jsonb,$9) "
    + "ON CONFLICT(map_id,conversation_segment) DO UPDATE SET stance_kind=EXCLUDED.stance_kind,direction_rule=EXCLUDED.direction_rule,state_key=EXCLUDED.state_key, "
    + "rights_digest=EXCLUDED.rights_digest,payload=EXCLUDED.payload,compute_ms=EXCLUDED.compute_ms,computed_at=clock_timestamp()");
  const table = readFileSync(new URL("./migrations/0309_signal_workspace_monitoring_aggregates.sql", import.meta.url), "utf8").replace(/--.*$/gmu, "");
  assert.match(table, /PRIMARY KEY\(map_id,conversation_segment\)/u);
  assert.match(table, /stance_kind text NOT NULL CHECK\(stance_kind IN\('consumption','position'\)\)/u);
  assert.match(table, /FOREIGN KEY\(workspace_id,map_id\) REFERENCES signal_mass_labeling_maps\(workspace_id,id\)/u);
  assert.equal(/\b(DROP|DELETE|TRUNCATE|UPDATE)\b/u.test(table), false, "additive: one new table and nothing else");
});

test("the worker looks at a brand when something its page is computed from is newer than what is kept, and at none while a heavy job is at work", async () => {
  const sql = flat(SIGNAL_MONITORING_AGGREGATES_BEHIND_SQL_V1);
  // What moves the page: the topics selected, the brand's settings, how its subject is talked about, a pass that ended, the labels kept per mention.
  for (const part of ["selection.selected_at", "workspace.updated_at", "COALESCE(stance.updated_at,'-infinity')",
    "SELECT max(run.completed_at) FROM signal_listening_runs run WHERE run.workspace_id=selection.workspace_id",
    "SELECT COALESCE((to_jsonb(state)->>'changed_at')::timestamptz,state.refreshed_at) FROM signal_mass_labeling_attribute_states state WHERE state.map_id=selection.map_id",
    // A study that ended moves the page too: it was the one thing that left a view behind with nothing saying so.
    "SELECT max(study.updated_at) FROM signal_studies study WHERE study.workspace_id=selection.workspace_id",
    // And a mention a person took out or put back.
    "SELECT max(decided.created_at) FROM signal_mention_governance_events decided WHERE decided.workspace_id=selection.workspace_id"]) assert.ok(sql.includes(part), part);
  // Newer than when the view began to be computed: what moved while it was computed is not in it.
  assert.ok(sql.includes("kept.map_id IS NULL OR kept.stance_kind<>served.stance_kind OR kept.computed_at-make_interval(secs=>kept.compute_ms/1000.0)<served.changed_at "
    + "OR kept.computed_at<now()-interval '6 hours' OR kept.computed_at<$3::timestamptz"));
  // While a pass, a loop or a study is waiting or at work, of any brand, no view is computed: the read is heavy and
  // the database's sessions are few.
  assert.ok(sql.includes("NOT EXISTS(SELECT 1 FROM signal_listening_runs run WHERE run.status IN('queued','running'))"));
  assert.ok(sql.includes("NOT EXISTS(SELECT 1 FROM signal_listening_cycles cycle WHERE cycle.status IN('queued','running'))"));
  assert.ok(sql.includes("NOT EXISTS(SELECT 1 FROM signal_studies study WHERE study.status IN('queued','running'))"));
  // None of the three is tied to the brand whose view is behind.
  assert.equal(/status IN\('queued','running'\)[^)]*workspace_id|workspace_id=selection\.workspace_id AND (?:run|cycle|study)\.status/u.test(sql), false);
  // The page's own segment first, then the others; the ones never kept before the oldest.
  assert.ok(sql.endsWith("ORDER BY kept.computed_at NULLS FIRST,segment.place,served.workspace_id LIMIT 1"));
  const calls: unknown[][] = [];
  const found = await findSignalWorkspaceMonitoringBehindV1({ query: async (_sql: string, params: unknown[]) => { calls.push(params); return { rows: [] }; } } as never, ["w:conversation"]);
  assert.equal(found, null);
  assert.deepEqual(calls, [[["w:conversation"], ["conversation", "all", "advertising", "hashtags"], "-infinity"]]);
  // The step that keeps the views says when it started: every view not looked at since then is looked at once, so a
  // view kept by an earlier version of the server is not trusted for six hours.
  const later: unknown[][] = [];
  await findSignalWorkspaceMonitoringBehindV1({ query: async (_sql: string, params: unknown[]) => { later.push(params); return { rows: [] }; } } as never, [], new Date("2026-12-12T15:00:00.000Z"));
  assert.deepEqual(later, [[[], ["conversation", "all", "advertising", "hashtags"], "2026-12-12T15:00:00.000Z"]]);
});
