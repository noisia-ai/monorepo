import test from "node:test";
import assert from "node:assert/strict";
import { signalCategoryBaseV1, signalCategoryFocusActivationDigestV1, signalCategoryFocusQuestionV1, signalCategoryLeavingDigestV1, signalListeningBaseConfigurationV1,
  SIGNAL_CATEGORY_FOCUS_RULE_V1, SIGNAL_STUDY_TB_TEMPLATE_V3_8, SIGNAL_STUDY_TB_TEMPLATE_V3_9 } from "@noisia/query-engine";
import { countSignalStudyCutV1, fixSignalStudyBaseV1, readSignalStudiesV1, recountSignalStudyV1, signalStudyBaseReceiptV1, type SignalStudyCutV1, type SignalStudyV1 } from "./signal-study";

type Call = { sql: string; params: unknown[] };
const workspace = "00000000-0000-4000-8000-000000000002", map = "00000000-0000-4000-8000-000000000003", config = "00000000-0000-4000-8000-000000000004";
const actor = "00000000-0000-4000-8000-000000000009", root = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const configuration = signalListeningBaseConfigurationV1({ category: "sparkling water", lexicon_terms: ["seltzer"], candidate_language: "en", defined_topics: [] });
const may = { workspace_status: "active", brand_status: "active", organization_status: "active", brand_same_organization: true, actor_status: "active",
  user_type: "noisia_internal", primary_role: "noisia_admin", same_organization: true, brand_access_level: null };
/** A database that answers by the shape of the statement and keeps every statement it was sent. */
function fake(answer: (call: Call) => unknown[] | undefined = () => undefined) {
  const calls: Call[] = [];
  const query = async (text: string, params: unknown[] = []) => {
    const sql = text.replace(/\s+/gu, " ").trim(); calls.push({ sql, params });
    const given = answer({ sql, params });
    if (given) return { rows: given, rowCount: given.length || 1 };
    if (sql.includes("brand_same_organization")) return { rows: [may], rowCount: 1 };
    if (sql.includes("FROM signal_listening_configurations")) return { rows: [{ configuration }], rowCount: 1 };
    if (sql.includes("FROM signal_listening_questions")) return { rows: (params[1] as string[]).map((digest, index) => ({ id: String(11 + index), question_digest: digest })), rowCount: 1 };
    if (sql.startsWith("SELECT metadata->'category_focus' activation")) return { rows: [{ activation: null }], rowCount: 1 };
    return { rows: [{ roots: 5 }], rowCount: 1 };
  };
  return { calls, database: { query, connect: async () => ({ query, release: () => undefined }) } as never };
}
const cutOf = (template: typeof SIGNAL_STUDY_TB_TEMPLATE_V3_9): SignalStudyCutV1 => {
  const { or_category_topic: _topics, also_voices: _voices, market: _market, ...rest } = template.rules.cut;
  return { ...rest, start_at: null, end_at: null } as SignalStudyCutV1;
};
const study = (template = SIGNAL_STUDY_TB_TEMPLATE_V3_9, state: Record<string, unknown> = {}): SignalStudyV1 => ({
  id: "00000000-0000-4000-8000-000000000001", workspace_id: workspace, base_map_id: map, configuration_id: config, lexicon_revision: 7, name: "x", methodology: template as never,
  cut: cutOf(template), subject: { kind: "category", name: "sparkling water", category: "sparkling water", own_brand: "Brand One", competitors: [], alternatives: [] },
  status: "running", step: "created", cap_micro_usd: 1, spent_micro_usd: 0, state, output: null, error_code: null, receipt: {}, lease_token: "lease",
  created_at: "", started_at: null, completed_at: null });
/** A base with two long articles out of it, as a study keeps it. */
const base = signalCategoryBaseV1({ lines: { lines: { "article:long": 0.9 }, skipped: {}, activation_digest: "sha256:activation" }, mentions: [101, 102].map(n =>
  ({ root_id: root(n), content_type: "article", label: "passing" as const, chosen_probability: 0.99, reading: { long: true, current: true } })) });
const scope = { map_id: map, configuration_id: config, lexicon_revision: 7 };
const counted = (calls: Call[]) => calls.filter(call => call.sql.startsWith("SELECT count(*)::int roots FROM ("));

test("a study that counts on the base fixes it when it starts, on its own map, configuration and lexicon, and keeps it", async () => {
  // Made with r16b-v3.8, a study counts on the whole category: it has no base and nothing is read for one.
  const older = fake();
  assert.equal(await fixSignalStudyBaseV1(older.database, study(SIGNAL_STUDY_TB_TEMPLATE_V3_8)), null);
  assert.equal(older.calls.length, 0);
  const db = fake(({ sql, params }) => sql.startsWith("SELECT DISTINCT ON (item.root_id)") ? [{ root_id: root(5), content_type: "comment", choice: "about", chosen_probability: 0.9, answered: null }]
    : sql.startsWith("UPDATE signal_studies SET state=state||jsonb_build_object('category_base'") ? [{ base: JSON.parse(params[2] as string) }] : undefined);
  const fresh = study(), universe = await fixSignalStudyBaseV1(db.database, fresh);
  assert.deepEqual([universe!.base, universe!.category_roots, universe!.leaving_digest], ["category", 1, signalCategoryLeavingDigestV1([])]);
  // The population is the study's, not the one of the brand's last loop.
  assert.deepEqual(db.calls.find(call => call.sql.startsWith("SELECT DISTINCT ON (item.root_id)"))!.params.slice(0, 3), [workspace, map, 7]);
  assert.deepEqual(db.calls.find(call => call.sql.includes("FROM signal_listening_configurations"))!.params, [config, workspace]);
  // It is kept in the working state of the study, with what it was resolved on, and only if the study has none yet.
  const kept = db.calls.find(call => call.sql.startsWith("UPDATE signal_studies SET state=state||jsonb_build_object('category_base'"))!;
  assert.match(kept.sql, /WHERE id=\$1 AND lease_token=\$2 AND status='running' AND NOT state \? 'category_base' RETURNING state->'category_base' base$/u);
  assert.deepEqual([kept.params.slice(0, 2), JSON.parse(kept.params[2] as string).scope, JSON.parse(kept.params[2] as string).universe], [[fresh.id, "lease"], scope, universe]);
  assert.doesNotMatch(kept.sql, /step=/u, "fixing the base does not move the study");
  // From then on the study carries it: asked again, nothing is resolved.
  const again = fake();
  assert.deepEqual(await fixSignalStudyBaseV1(again.database, fresh), universe);
  assert.equal(again.calls.length, 0);
});

test("a base that is fixed is never written over: a second call with other lines takes the one stored", async () => {
  // The brand turned a line on after the study fixed its base. A step that still holds the study as it was before the
  // base was there resolves again, with the new lines, and finds the study already has one.
  const exclusion = { "article:long": { line: 0.9, evidence: { question_digest: signalCategoryFocusQuestionV1(configuration.model, configuration.category).question_digest, rule: { ...SIGNAL_CATEGORY_FOCUS_RULE_V1 },
    model: configuration.model, measured_on: "2026-12-05", judged: 10, strata: { head: { judged: 10, weight: 1 } }, conservation: { value: 0.9, low: 0.8, high: 1 },
    out_about: { value: 0.01, low: 0, high: 0.05 }, not_about_out: { value: 0.9, low: 0.8, high: 1 } } } };
  const activation = { contract_version: "signal-category-focus-activation-v1", exclusion, activated_at: "2026-12-06T00:00:00.000Z", activated_by: actor, activation_digest: signalCategoryFocusActivationDigestV1(exclusion) };
  let stored: unknown = null;
  const database = (lines: unknown) => fake(({ sql, params }) => sql.startsWith("SELECT metadata->'category_focus' activation") ? [{ activation: lines }]
    : sql.startsWith("SELECT DISTINCT ON (item.root_id)") ? [{ root_id: root(5), content_type: "comment", choice: "about", chosen_probability: 0.9, answered: null }]
    : sql.startsWith("UPDATE signal_studies SET state=state||jsonb_build_object('category_base'") ? stored === null ? [{ base: stored = JSON.parse(params[2] as string) }] : []
    : sql.startsWith("SELECT state->'category_base' base FROM signal_studies") ? [{ base: stored }]
    // With a line on, the texts of its kind are read page by page: the category here has no article.
    : sql.startsWith("SELECT item.ordinal,item.root_id::text root_id,COALESCE") ? [] : undefined);
  const first = await fixSignalStudyBaseV1(database(null).database, study());
  assert.deepEqual([first!.activation_digest, first!.exclusion], [null, {}]);
  const late = study(), second = await fixSignalStudyBaseV1(database(activation).database, late);
  // The second call did resolve with the line on, and it is the first base that stays, in the study and in what it returns.
  assert.deepEqual(second, first);
  assert.deepEqual((stored as { universe: unknown }).universe, first);
  assert.deepEqual((late.state.category_base as { universe: unknown }).universe, first);
  // A worker that no longer owns the study, and finds no base stored, fixes nothing.
  const lost = fake(({ sql }) => sql.startsWith("SELECT DISTINCT ON (item.root_id)") ? [] : sql.startsWith("UPDATE signal_studies SET state=state||jsonb_build_object('category_base'") ? []
    : sql.startsWith("SELECT state->'category_base' base FROM signal_studies") ? [{ base: null }] : undefined);
  await assert.rejects(fixSignalStudyBaseV1(lost.database, study()), /study_lease_lost/u);
});

test("the cut of a study on the base leaves out the mentions that left it, and its count says both figures", async () => {
  const on = study(SIGNAL_STUDY_TB_TEMPLATE_V3_9, { category_base: { ...base, scope } });
  const db = fake(({ sql }) => sql.startsWith("SELECT count(*)::int roots FROM (SELECT on_whole.*") ? [{ roots: 40 }] : sql.startsWith("SELECT count(*)::int roots FROM (") ? [{ roots: 43 }] : undefined);
  assert.deepEqual(await countSignalStudyCutV1(db.database, on), { cut_roots: 40, corpus_roots: 5, whole_cut_roots: 43 });
  const [onBase, whole] = counted(db.calls) as [Call, Call];
  // The same cut, with the mentions that left taken out in the one place every reader of the cut passes through.
  assert.match(onBase.sql, /^SELECT count\(\*\)::int roots FROM \(SELECT on_whole\.\* FROM \(SELECT consumer\.root_id .*\) on_whole WHERE NOT on_whole\.root_id=ANY\(\$\d+::uuid\[\]\)\) included$/u);
  assert.deepEqual(onBase.params.at(-1), [root(101), root(102)]);
  assert.equal(onBase.sql.includes(whole.sql.replace("SELECT count(*)::int roots FROM (", "").replace(/\) included$/u, "")), true, "wrapped, not rewritten");
  assert.deepEqual(onBase.params.slice(0, -1), whole.params);
  assert.equal(Number(onBase.sql.match(/ANY\(\$(\d+)::uuid\[\]\)\) included$/u)![1]), onBase.params.length, "its list is the last parameter, after the cut's own");
  // A study made with r16b-v3.8 counts as it always did: no base, one count, the same statement.
  const before = fake();
  assert.deepEqual(await countSignalStudyCutV1(before.database, study(SIGNAL_STUDY_TB_TEMPLATE_V3_8)), { cut_roots: 5, corpus_roots: 5 });
  assert.deepEqual([counted(before.calls).length, counted(before.calls)[0]!.sql], [1, whole.sql]);
  // A study that counts on the base and has none fixed does not count on the whole category instead.
  await assert.rejects(countSignalStudyCutV1(fake().database, study()), /study_base_not_fixed/u);
  // Nor on a list that is not the one its universe was counted with.
  await assert.rejects(countSignalStudyCutV1(fake().database, study(SIGNAL_STUDY_TB_TEMPLATE_V3_9, { category_base: { ...base, scope, leaving_roots: [root(9)] } })), /study_base_invalid/u);
});

test("what a study publishes of its base is the universe and what it was resolved on, never the mentions that left", () => {
  const on = study(SIGNAL_STUDY_TB_TEMPLATE_V3_9, { category_base: { ...base, scope } });
  const receipt = signalStudyBaseReceiptV1(on)!;
  assert.deepEqual(receipt, { universe: base.universe, resolved_on: scope });
  assert.deepEqual([receipt.universe.leaving_digest, receipt.universe.passing_roots], [signalCategoryLeavingDigestV1([root(102), root(101)]), 2]);
  assert.equal(/leaving_roots|000000000101|000000000102/u.test(JSON.stringify(receipt)), false);
  assert.equal(signalStudyBaseReceiptV1(study(SIGNAL_STUDY_TB_TEMPLATE_V3_8, { category_base: { ...base, scope } })), null, "a study that does not count on the base publishes none");
  assert.equal(signalStudyBaseReceiptV1(study()), null);
});

test("a read of a study through the API never carries the mentions that left its base", async () => {
  // The stored row holds the list in its working state. The fake hands back only the columns a statement names.
  const on = study(SIGNAL_STUDY_TB_TEMPLATE_V3_9, { category_base: { ...base, scope } });
  const row: Record<string, unknown> = { id: on.id, name: "x", status: "completed", step: "published", subject: on.subject, cut: on.cut, spent_micro_usd: 1, cap_micro_usd: 2,
    created_at: "2026-12-06", completed_at: "2026-12-06", error_code: null, state: on.state, receipt: {}, methodology_key: "triggers_barriers", methodology_version: "r16b-v3.9",
    output: { contract_version: "signal-study-output-v1", cut: { ...on.cut, mentions: 40, category_base: { ...signalStudyBaseReceiptV1(on), mentions_on_whole_category: 43, mentions_on_base: 40 } } } };
  const db = fake(({ sql }) => {
    if (!sql.includes("FROM signal_studies WHERE workspace_id=$1")) return sql.includes("FROM signal_study_promotions") ? [] : undefined;
    const named = sql.slice("SELECT ".length, sql.indexOf(" FROM signal_studies")).split(",").map(column => column.trim().split(/\s+/u).at(-1)!.replace(/^.*\./u, "").replace(/::\w+$/u, ""));
    return [Object.fromEntries(named.filter(column => column in row).map(column => [column, row[column]]))];
  });
  for (const study_id of [on.id, undefined]) {
    const read = await readSignalStudiesV1({ database: db.database, workspace_id: workspace, actor_user_id: actor, ...(study_id ? { study_id } : {}) });
    const sent = JSON.stringify(read);
    assert.equal(read.studies.length, 1);
    assert.equal(sent.includes("leaving_roots"), false, "the list is not in what is sent");
    assert.equal(sent.includes(root(101)) || sent.includes(root(102)), false, "nor is any mention that left");
    assert.equal("state" in read.studies[0]!, false, "the working state of a study is not read for a screen");
  }
  // What a screen does get: the universe, with the digest of the list, and both figures side by side.
  const published = (await readSignalStudiesV1({ database: db.database, workspace_id: workspace, actor_user_id: actor, study_id: on.id })).studies[0]!.output as { cut: { category_base: Record<string, unknown> } };
  assert.deepEqual([published.cut.category_base.mentions_on_whole_category, published.cut.category_base.mentions_on_base, (published.cut.category_base.universe as { leaving_digest: string }).leaving_digest,
    published.cut.category_base.resolved_on], [43, 40, base.universe.leaving_digest, scope]);
});

test("a study counted again keeps the base it was counted on, whatever lines the brand has on today", async () => {
  // A recount asks nothing: it must count the posts the finished study asked about.
  const source: SignalStudyV1 = { ...study(SIGNAL_STUDY_TB_TEMPLATE_V3_9, { groups: [], category_base: { ...base, scope } }), status: "completed", step: "published" };
  const db = fake(({ sql }) => sql.includes("receipt->>'idempotency_key'") ? [] : sql.includes("status='completed'") ? [source] : undefined);
  const done = await recountSignalStudyV1({ database: db.database, workspace_id: workspace, actor_user_id: actor, source_study_id: source.id, name: "again", cap_micro_usd: 2_000_000,
    idempotency_key: "recount-of-a-v3-9-study" });
  assert.equal(done.replayed, false);
  const insert = db.calls.find(call => call.sql.startsWith("INSERT INTO signal_studies"))!;
  const state = JSON.parse(insert.params[9] as string) as { category_base: unknown; recount_of: string };
  assert.deepEqual([state.category_base, state.recount_of, (JSON.parse(insert.params[8] as string) as SignalStudyCutV1).base], [{ ...base, scope }, source.id, "category_not_passing"]);
  // So the recount has its base before it reads anything, and never resolves another: the lines of today are not read.
  assert.equal(db.calls.some(call => call.sql.startsWith("SELECT metadata->'category_focus' activation")), false);
  const recount = study(SIGNAL_STUDY_TB_TEMPLATE_V3_9, state as never), again = fake();
  assert.deepEqual(await fixSignalStudyBaseV1(again.database, recount), base.universe);
  assert.equal(again.calls.length, 0);
});
