import test from "node:test";
import assert from "node:assert/strict";
import { signalListeningBaseConfigurationV1, SIGNAL_STUDY_TB_TEMPLATE_V3_11, SIGNAL_STUDY_TB_TEMPLATE_V3_12 } from "@noisia/query-engine";
import { applySignalListeningHumanEditV1, signalListeningEditsInternalsV1 } from "./signal-listening-edits";
import { leaveSignalStudyOutsideTopicsV1, matchSignalStudyCategoryTopicsV1, type SignalStudyCutV1, type SignalStudyV1 } from "./signal-study";

type Call = { sql: string; params: unknown[] };
const workspace = "00000000-0000-4000-8000-000000000002", actor = "00000000-0000-4000-8000-0000000000c1", map = "00000000-0000-4000-8000-000000000003";
const configuration = signalListeningBaseConfigurationV1({ category: "sparkling water", lexicon_terms: ["seltzer"], candidate_language: "en", defined_topics: [] });
const topic = (topic_key: string, domain: string, theme_key: string | null) => ({ topic_key, domain, theme_key });
/** The map of a finished loop: two themes, a topic the loop read as outside, and a topic folded into another one. */
const catalog = [topic("taste", "category", "drinking"), topic("price", "category", "drinking"), topic("share_price", "category", "markets"), topic("earnings", "category", "markets"),
  topic("football", "outside", null), topic("old_price", "category", "drinking")];
/** A database with that map, where an internal administrator asks. `marks` are the last marks people left, one per topic. */
function fake(options: { marks?: Array<{ topic_key: string; outside: boolean; reason: string | null; at: string }>; base_map_id?: string; deleted?: number; cycle?: boolean; lease_lost?: boolean } = {}) {
  const calls: Call[] = [];
  const query = async (sql: string, params: unknown[] = []) => {
    calls.push({ sql, params });
    // The statements that read the map as people see it name its tables too: they are told apart first.
    if (sql.includes("DELETE FROM signal_study_lexicon_matches")) return { rows: [], rowCount: options.deleted ?? 0 };
    if (sql.includes("INSERT INTO signal_study_lexicon_matches")) return { rows: [], rowCount: 0 };
    if (sql.startsWith("UPDATE signal_studies SET state=state||")) return { rows: [], rowCount: options.lease_lost ? 0 : 1 };
    if (sql.includes("grant_access.access_level brand_access_level")) return { rows: [{ workspace_status: "active", brand_status: "active", organization_status: "active",
      brand_same_organization: true, actor_status: "active", user_type: "noisia_internal", primary_role: "noisia_admin", same_organization: true, brand_access_level: "admin" }], rowCount: 1 };
    if (sql.includes("FROM signal_listening_cycles")) return { rows: options.cycle === false ? [] : [{ id: "00000000-0000-4000-8000-0000000000bb", base_map_id: options.base_map_id ?? map,
      completed_at: "2026-12-01", policy: { approval: 0.85 } }] };
    if (sql.includes("FROM signal_listening_rounds")) return { rows: [{ id: "00000000-0000-4000-8000-0000000000aa", round_no: 4, themes: [], closing: null, catalog }] };
    if (sql.includes("operation='merge_topics'")) return { rows: [{ source: "old_price", target: "price" }] };
    if (sql.includes("operation='set_topic_scope'")) return { rows: options.marks ?? [] };
    if (sql.includes("FROM signal_listening_configurations")) return { rows: [{ configuration }] };
    if (sql.includes("count(*)::int matched")) return { rows: [{ matched: 42 }] };
    return { rows: [], rowCount: 1 };
  };
  return { calls, database: { query, connect: async () => ({ query, release: () => undefined }) } as never, client: { query } as never };
}
const inserts = (calls: Call[]) => calls.filter(call => call.sql.startsWith("INSERT INTO signal_listening_human_edits"))
  .map(call => ({ operation: call.params[1], topic_key: call.params[2], root_id: call.params[3], payload: JSON.parse(call.params[4] as string) as Record<string, unknown>, by: call.params[5] }));
const access = (database: never) => ({ database, workspace_id: workspace, actor_user_id: actor });

test("a person marks a topic as outside the brand's subject: one appended correction, with who and why", async () => {
  const { calls, database } = fake();
  assert.deepEqual(await applySignalListeningHumanEditV1({ ...access(database), edit: { operation: "set_topic_scope", topic_key: "share_price", outside: true, reason: " The brief leaves markets out. " } }),
    { applied: "set_topic_scope", topics: 1 });
  assert.deepEqual(inserts(calls), [{ operation: "set_topic_scope", topic_key: "share_price", root_id: null, by: actor,
    payload: { outside: true, reason: "The brief leaves markets out.", cycle_id: "00000000-0000-4000-8000-0000000000bb", applied: "set_topic_scope" } }]);
  assert.equal(calls.some(call => /^(UPDATE|DELETE)/u.test(call.sql)), false, "nothing of the map is rewritten or removed");
});

test("taking the mark back is the same correction with outside false, and it needs no reason", async () => {
  const { calls, database } = fake();
  await applySignalListeningHumanEditV1({ ...access(database), edit: { operation: "set_topic_scope", topic_key: "football", outside: false } });
  assert.deepEqual(inserts(calls).map(row => [row.topic_key, row.payload.outside, "reason" in row.payload]), [["football", false, false]]);
});

test("a whole theme is marked topic by topic, for the topics the map shows under it", async () => {
  const { calls, database } = fake();
  assert.deepEqual(await applySignalListeningHumanEditV1({ ...access(database), edit: { operation: "set_theme_scope", theme_key: "markets", outside: true, reason: "The brief leaves markets out." } }),
    { applied: "set_theme_scope", topics: 2 });
  assert.deepEqual(inserts(calls).map(row => [row.operation, row.topic_key, row.payload.theme_key, row.payload.applied]),
    [["set_topic_scope", "earnings", "markets", "set_theme_scope"], ["set_topic_scope", "share_price", "markets", "set_theme_scope"]]);
  // A topic folded into another is no longer shown: the theme it was under does not mark it.
  const drinking = fake();
  await applySignalListeningHumanEditV1({ ...access(drinking.database), edit: { operation: "set_theme_scope", theme_key: "drinking", outside: true } });
  assert.deepEqual(inserts(drinking.calls).map(row => row.topic_key), ["price", "taste"]);
});

test("a mark on a topic or a theme the map does not show, or with a reason that says nothing, is refused and records nothing", async () => {
  for (const edit of [{ operation: "set_topic_scope", topic_key: "unknown_topic", outside: true }, { operation: "set_topic_scope", topic_key: "old_price", outside: true },
    { operation: "set_theme_scope", theme_key: "no_such_theme", outside: true }, { operation: "set_topic_scope", topic_key: "taste", outside: true, reason: "   " },
    { operation: "set_topic_scope", topic_key: "taste", outside: true, reason: "x".repeat(401) }, { operation: "set_topic_scope", topic_key: "taste", outside: "yes" }] as never[]) {
    const { calls, database } = fake();
    await assert.rejects(applySignalListeningHumanEditV1({ ...access(database), edit }), (error: { code?: string; status?: number }) => error.code === "listening_edit_invalid" && error.status === 422);
    assert.equal(inserts(calls).length, 0);
  }
  // Without a finished loop there is no reviewed map to mark.
  const none = fake({ cycle: false });
  await assert.rejects(applySignalListeningHumanEditV1({ ...access(none.database), edit: { operation: "set_topic_scope", topic_key: "taste", outside: true } }),
    (error: { code?: string }) => error.code === "listening_map_required");
});

test("marking a theme touches only what it changes, so taking the mark back leaves the theme as it was", async () => {
  const themed = [...catalog, topic("share_tips", "outside", "markets")];
  const withTheme = (marks: Array<{ topic_key: string; outside: boolean; reason: string | null; at: string }>) => {
    const made = fake({ marks });
    const query = (made.database as unknown as { query: (sql: string, params?: unknown[]) => Promise<{ rows: unknown[] }> }).query;
    const wrapped = async (sql: string, params: unknown[] = []) => sql.includes("FROM signal_listening_rounds")
      ? { rows: [{ id: "00000000-0000-4000-8000-0000000000aa", round_no: 4, themes: [], closing: null, catalog: themed }] } : query(sql, params);
    return { calls: made.calls, database: { query: wrapped, connect: async () => ({ query: wrapped, release: () => undefined }) } as never };
  };
  // The loop read one topic of the theme as outside. Marking the theme marks the other two, not that one.
  const marking = withTheme([]);
  assert.deepEqual(await applySignalListeningHumanEditV1({ ...access(marking.database), edit: { operation: "set_theme_scope", theme_key: "markets", outside: true } }),
    { applied: "set_theme_scope", topics: 2 });
  assert.deepEqual(inserts(marking.calls).map(row => row.topic_key), ["earnings", "share_price"]);
  // Taking the mark back undoes what a person marked and leaves what the loop read.
  const at = "2026-12-06 17:00:00+00", undoing = withTheme([{ topic_key: "earnings", outside: true, reason: null, at }, { topic_key: "share_price", outside: true, reason: null, at }]);
  assert.deepEqual(await applySignalListeningHumanEditV1({ ...access(undoing.database), edit: { operation: "set_theme_scope", theme_key: "markets", outside: false } }),
    { applied: "set_theme_scope", topics: 2 });
  assert.deepEqual(inserts(undoing.calls).map(row => [row.topic_key, row.payload.outside]), [["earnings", false], ["share_price", false]]);
  // A theme with nothing left to change records nothing and says so; it is not an error.
  const again = withTheme([{ topic_key: "earnings", outside: true, reason: null, at }, { topic_key: "share_price", outside: true, reason: null, at }]);
  assert.deepEqual(await applySignalListeningHumanEditV1({ ...access(again.database), edit: { operation: "set_theme_scope", theme_key: "markets", outside: true } }),
    { applied: "set_theme_scope", topics: 0 });
  assert.equal(inserts(again.calls).length, 0);
});

const reviewed = { catalog: catalog as never, merged: new Map([["old_price", "price"]]) };

test("outside the subject: what the loop read as outside unless a person says it is not, and what a person marked", async () => {
  const none = await signalListeningEditsInternalsV1.outOfSubject(fake().client, workspace, reviewed);
  assert.deepEqual([...none], [["football", { by: "loop", reason: null, at: null }]]);
  const marked = await signalListeningEditsInternalsV1.outOfSubject(fake({ marks: [
    { topic_key: "share_price", outside: true, reason: "The brief leaves markets out.", at: "2026-12-06 17:00:00+00" },
    { topic_key: "football", outside: false, reason: null, at: "2026-12-06 17:01:00+00" },
    // A mark taken back on a topic of the subject leaves it in the subject; one on a folded topic marks nothing shown.
    { topic_key: "earnings", outside: false, reason: null, at: "2026-12-06 17:02:00+00" }, { topic_key: "old_price", outside: true, reason: null, at: "2026-12-06 17:03:00+00" }] }).client, workspace, reviewed);
  assert.deepEqual([...marked], [["share_price", { by: "person", reason: "The brief leaves markets out.", at: "2026-12-06 17:00:00+00" }]]);
});

const study = (template: typeof SIGNAL_STUDY_TB_TEMPLATE_V3_12, extra: Partial<SignalStudyCutV1> = {}): SignalStudyV1 => {
  const { market: _market, base: _base, ...rules } = template.rules.cut;
  return { id: "00000000-0000-4000-8000-000000000001", workspace_id: workspace, base_map_id: map, configuration_id: "00000000-0000-4000-8000-000000000004", lexicon_revision: 7, name: "x",
    methodology: template as never, cut: { ...rules, start_at: null, end_at: null, ...extra } as SignalStudyCutV1,
    subject: { kind: "category", name: "sparkling water", category: "sparkling water", own_brand: "Brand One", competitors: [], alternatives: [] },
    status: "running", step: "created", cap_micro_usd: 1, spent_micro_usd: 0, state: {}, output: null, error_code: null, receipt: {}, lease_token: null, created_at: "", started_at: null, completed_at: null };
};
const marks = [{ topic_key: "share_price", outside: true, reason: "The brief leaves markets out.", at: "2026-12-06 17:00:00+00" }];

test("a study leaves out the posts the reviewed map places only in topics outside the subject, and says how many", async () => {
  const { calls, database } = fake({ marks, deleted: 37 });
  assert.deepEqual(await leaveSignalStudyOutsideTopicsV1(database, study(SIGNAL_STUDY_TB_TEMPLATE_V3_12)), { matched: 42,
    source: { cycle_id: "00000000-0000-4000-8000-0000000000bb", round_id: "00000000-0000-4000-8000-0000000000aa", topics: 2, by_person: 1, left: 37 } });
  const at = calls.findIndex(call => call.sql.includes("DELETE FROM signal_study_lexicon_matches")), gone = calls[at]!;
  assert.ok(calls.slice(0, at).some(call => call.sql === "SET LOCAL enable_nestloop=off"));
  // A post leaves only when every topic it holds on the map, as people see it, is outside: one topic of the subject keeps it.
  assert.match(gone.sql, /SELECT effective\.root_id FROM effective GROUP BY effective\.root_id HAVING bool_and\(effective\.topic_key=ANY\(\$8::text\[\]\)\)\) gone\s+WHERE kept\.study_id=\$7::uuid AND kept\.root_id=gone\.root_id$/u);
  assert.deepEqual(gone.params, [workspace, map, "00000000-0000-4000-8000-0000000000aa", 0.85, ["old_price"], ["price"], "00000000-0000-4000-8000-000000000001", ["football", "share_price"]]);
  // Only the study's own list of posts loses rows, and only the study's own record is written: nothing of the map, the
  // corrections or the corpus.
  const written = calls.filter(call => /\b(DELETE FROM|UPDATE|INSERT INTO) \w+/u.test(call.sql));
  assert.deepEqual(written.map(call => /(DELETE FROM|UPDATE|INSERT INTO) (\w+)/u.exec(call.sql)![2]), ["signal_study_lexicon_matches", "signal_studies"]);
  // What left is kept with the study before the transaction that took it out ends: both or neither.
  const kept = written[1]!, begin = calls.map(call => call.sql).lastIndexOf("BEGIN", at), commit = calls.findIndex((call, index) => call.sql === "COMMIT" && index > at);
  assert.ok(begin < at && at < calls.indexOf(kept) && calls.indexOf(kept) < commit);
  assert.deepEqual([kept.params[0], kept.params[1], JSON.parse(kept.params[2] as string)], ["00000000-0000-4000-8000-000000000001", null,
    { scope_outside: { cycle_id: "00000000-0000-4000-8000-0000000000bb", round_id: "00000000-0000-4000-8000-0000000000aa", topics: 2, by_person: 1, left: 37 }, lexicon_matched: 42 }]);
});

test("a worker that lost the study takes nothing out: the leaving and its record are undone together", async () => {
  const { calls, database } = fake({ marks, deleted: 37, lease_lost: true });
  await assert.rejects(leaveSignalStudyOutsideTopicsV1(database, study(SIGNAL_STUDY_TB_TEMPLATE_V3_12)), /study_lease_lost/u);
  assert.ok(calls.some(call => call.sql === "ROLLBACK"));
  assert.equal(calls.some(call => call.sql === "COMMIT"), false);
});

test("without a reviewed map on the study's own map nothing leaves, and the study can say so", async () => {
  for (const options of [{ cycle: false }, { base_map_id: "00000000-0000-4000-8000-0000000000ff" }]) {
    const { calls, database } = fake(options);
    assert.deepEqual(await leaveSignalStudyOutsideTopicsV1(database, study(SIGNAL_STUDY_TB_TEMPLATE_V3_12)), { matched: 42, source: null });
    assert.equal(calls.some(call => call.sql.includes("DELETE")), false);
  }
});

test("an earlier template, and a study with its own lexicon, leave nothing out and read no map", async () => {
  for (const kept of [study(SIGNAL_STUDY_TB_TEMPLATE_V3_11 as never), study(SIGNAL_STUDY_TB_TEMPLATE_V3_12, { lexicon_terms: ["bubbles"] })]) {
    const { calls, database } = fake({ marks, deleted: 37 });
    assert.deepEqual(await leaveSignalStudyOutsideTopicsV1(database, kept), { matched: 42, source: null });
    assert.equal(calls.some(call => call.sql.includes("FROM signal_listening_cycles") || call.sql.includes("DELETE")), false);
  }
});

test("a topic of the category a person marked as outside the subject no longer widens the study", async () => {
  const widened = (calls: Call[]) => calls.find(call => call.sql.includes("INSERT INTO signal_study_lexicon_matches"))!.params.at(-1);
  const is = fake({ marks });
  await matchSignalStudyCategoryTopicsV1(is.database, study(SIGNAL_STUDY_TB_TEMPLATE_V3_12));
  assert.deepEqual(widened(is.calls), ["earnings", "old_price", "price", "taste"]);
  // A study made before r16b-v3.12 widens with every topic of the category, as it did, and reads no mark.
  const was = fake({ marks });
  await matchSignalStudyCategoryTopicsV1(was.database, study(SIGNAL_STUDY_TB_TEMPLATE_V3_11 as never));
  assert.deepEqual(widened(was.calls), ["earnings", "old_price", "price", "share_price", "taste"]);
  assert.equal(was.calls.some(call => call.sql.includes("operation='set_topic_scope'")), false);
});
