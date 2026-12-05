import test from "node:test";
import assert from "node:assert/strict";
import { signalCategoryFocusLeavesSqlV1, signalCategoryFocusQuestionV1, signalCategoryFocusStateV1, signalListeningBaseConfigurationV1, SIGNAL_CATEGORY_FOCUS_RULE_V1 } from "@noisia/query-engine";
import { createSignalCategoryFocusSourceV1, readSignalCategoryFocusLabelsV1, readSignalCategoryUniverseV1, requestSignalCategoryFocusV1 } from "./signal-category-focus";

type Call = { sql: string; params: unknown[] };
const workspace = "00000000-0000-4000-8000-000000000002", actor = "00000000-0000-4000-8000-000000000009", map = "00000000-0000-4000-8000-0000000000a1", config = "00000000-0000-4000-8000-0000000000c0";
const root = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const may = { workspace_status: "active", brand_status: "active", organization_status: "active", brand_same_organization: true, actor_status: "active",
  user_type: "noisia_internal", primary_role: "noisia_admin", same_organization: true, brand_access_level: null };
const configuration = signalListeningBaseConfigurationV1({ category: "sparkling water", lexicon_terms: ["seltzer"], candidate_language: "en", defined_topics: [] });
const question = signalCategoryFocusQuestionV1(configuration.model, configuration.category);
const scope = { workspace_id: workspace, map_id: map, configuration_id: config, lexicon_revision: 3 };
/** A database that answers by the shape of the statement and keeps every statement it was sent. */
function store(route: (sql: string, params: unknown[]) => unknown[] | undefined) {
  const calls: Call[] = [];
  const query = async (text: string, params: unknown[] = []) => {
    const sql = text.replace(/\s+/gu, " ").trim(); calls.push({ sql, params });
    const rows = route(sql, params) ?? (sql.includes("brand_same_organization") ? [may] : sql.startsWith("SELECT configuration FROM") ? [{ configuration }]
      : sql.startsWith("SELECT id::text,question_digest FROM signal_listening_questions") ? [{ id: "77", question_digest: question.question_digest }] : []);
    return { rows, rowCount: rows.length || 1 };
  };
  return { calls, database: { query, connect: async () => ({ query, release: () => undefined }) } as never };
}
const finishedLoop = (sql: string) => sql.startsWith("SELECT base_map_id,configuration_id,lexicon_revision FROM signal_listening_cycles")
  ? [{ base_map_id: map, configuration_id: config, lexicon_revision: 3 }] : undefined;

test("the pass is queued on the population of the brand's last finished loop, once, with its cap fixed", async () => {
  const db = store(sql => finishedLoop(sql) ?? (sql.startsWith("INSERT INTO signal_listening_runs") ? [{ id: "run-1" }] : undefined));
  assert.deepEqual(await requestSignalCategoryFocusV1({ database: db.database, workspace_id: workspace, actor_user_id: actor, cap_micro_usd: 600_000, idempotency_key: "focus-c-1" }),
    { run_id: "run-1", replayed: false });
  const insert = db.calls.find(call => call.sql.startsWith("INSERT INTO signal_listening_runs"))!;
  assert.match(insert.sql, /VALUES\(\$1,\$2,'listening',\$3::jsonb,\$4,\$5,jsonb_build_object\('idempotency_key',\$6::text\)\)/u);
  assert.deepEqual(JSON.parse(insert.params[2] as string), { planner: "category_focus_v1", configuration_id: config, map_id: map, lexicon_revision: 3,
    input_usd_per_mtok: JSON.parse(insert.params[2] as string).input_usd_per_mtok, rule: SIGNAL_CATEGORY_FOCUS_RULE_V1 });
  assert.deepEqual(insert.params.slice(3), [600_000, actor, "focus-c-1"]);
  // A pilot names its mentions; they travel with the plan, once each.
  const pilot = store(sql => finishedLoop(sql) ?? (sql.startsWith("INSERT INTO signal_listening_runs") ? [{ id: "run-2" }] : undefined));
  await requestSignalCategoryFocusV1({ database: pilot.database, workspace_id: workspace, actor_user_id: actor, cap_micro_usd: 50_000, idempotency_key: "focus-pilot-1", roots: [root(2), root(1), root(2)] });
  assert.deepEqual(JSON.parse(pilot.calls.find(call => call.sql.startsWith("INSERT INTO signal_listening_runs"))!.params[2] as string).roots, [root(1), root(2)]);
  // The same request sent twice is the same run.
  const again = store(sql => sql.includes("plan->>'planner'='category_focus_v1' AND receipt->>'idempotency_key'=$2") ? [{ id: "run-1" }] : undefined);
  assert.deepEqual(await requestSignalCategoryFocusV1({ database: again.database, workspace_id: workspace, actor_user_id: actor, cap_micro_usd: 600_000, idempotency_key: "focus-c-1" }),
    { run_id: "run-1", replayed: true });
  assert.equal(again.calls.some(call => call.sql.startsWith("INSERT")), false);
});

test("the pass is not queued without a finished loop, over another run, without permission or with a cap out of range", async () => {
  const request = (database: never, change: Record<string, unknown> = {}) => requestSignalCategoryFocusV1({ database, workspace_id: workspace, actor_user_id: actor,
    cap_micro_usd: 600_000, idempotency_key: "focus-c-1", ...change });
  await assert.rejects(request(store(() => undefined).database), /category_focus_map_required/u);
  const busy = store(sql => finishedLoop(sql) ?? (sql.includes("status IN('queued','running')") ? [{ ok: 1 }] : undefined));
  await assert.rejects(request(busy.database), /listening_run_active/u);
  assert.equal(busy.calls.some(call => call.sql.startsWith("INSERT")), false);
  const viewer = store(sql => sql.includes("brand_same_organization") ? [{ ...may, user_type: "client", primary_role: "client_viewer", brand_access_level: "viewer" }] : finishedLoop(sql));
  await assert.rejects(request(viewer.database), /listening_forbidden/u);
  for (const change of [{ cap_micro_usd: 9_999 }, { cap_micro_usd: 0.5 }, { idempotency_key: "short" }, { roots: [] }, { roots: ["not-an-id"] }]) {
    await assert.rejects(request(store(finishedLoop).database, change), /category_focus_(cap|request)_invalid/u);
  }
});

test("each mention of the category is asked once, on its whole text, and skipped when it was answered for exactly what it would be shown", async () => {
  const long = `${"filler ".repeat(450)}Among the sponsors was a seltzer brand. ${"more ".repeat(400)}`.trim();
  const texts: Record<string, string> = { [root(1)]: "I only drink seltzer.", [root(2)]: long, [root(3)]: "Seltzer again." };
  const read = (id: string) => signalCategoryFocusStateV1({ text: texts[id]!, lexicon_terms: configuration.lexicon_terms });
  let pages = 0;
  const db = store((sql, params) => {
    if (sql.startsWith("SELECT item.ordinal,item.root_id::text root_id")) return pages++ ? [] : [root(1), root(2), root(3), root(3)].map((id, index) => ({ ordinal: index + 1, root_id: id, text: texts[id] }));
    // The first was answered for this very text; the third for another reading of it.
    if (sql.startsWith("SELECT root_id::text root_id,encode(input_sha,'hex') input_sha FROM signal_listening_answers")) return [
      { root_id: root(1), input_sha: read(root(1)).input_digest.slice(7) }, { root_id: root(3), input_sha: "ab".repeat(32) }];
    if (sql.startsWith("INSERT INTO signal_listening_questions")) return [];
    return undefined;
  });
  const plan = { planner: "category_focus_v1", configuration_id: config, map_id: map, lexicon_revision: 3, input_usd_per_mtok: 0.042, rule: SIGNAL_CATEGORY_FOCUS_RULE_V1 };
  const source = await createSignalCategoryFocusSourceV1(db.database, { id: "run-1", workspace_id: workspace, plan: plan as never });
  const items = await source.next(500);
  assert.deepEqual(items.map(item => item.root_id), [root(2), root(3)], "the answered one is skipped, and a mention listed twice is asked once");
  // The long article is read as its beginning and the passage that names the category, with the note of the whole text.
  assert.equal(items[0]!.request.state, read(root(2)).state);
  assert.ok(read(root(2)).windowed && String(items[0]!.request.state).includes("Among the sponsors was a seltzer brand."));
  assert.deepEqual([items[0]!.input_digest, items[0]!.request.model, Object.keys(items[0]!.request.questions)], [read(root(2)).input_digest, configuration.model, ["q0"]]);
  assert.deepEqual(items[0]!.questions.map(asked => [asked.request_key, asked.question_digest]), [["q0", question.question_digest]]);
  assert.deepEqual(await source.next(500), []);
  // Only mentions the lexicon put in the category are read, with the whole text of the mention and not the fragment of the map.
  const page = db.calls.find(call => call.sql.startsWith("SELECT item.ordinal,item.root_id::text root_id"))!;
  assert.match(page.sql, /JOIN signal_mass_labeling_category_matches lexical ON .* lexical\.policy_revision=\$5::int AND lexical\.root_id=item\.root_id AND lexical\.matched/u);
  assert.match(page.sql, /COALESCE\(NULLIF\(mention\.text_clean,''\),NULLIF\(mention\.text_raw,''\),item\.text\) text/u);
  assert.deepEqual(page.params, [workspace, map, 0, 500, 3, null]);
  // A pilot reads only its mentions.
  const pilot = store(sql => sql.startsWith("SELECT item.ordinal") ? [] : undefined);
  await (await createSignalCategoryFocusSourceV1(pilot.database, { id: "run-2", workspace_id: workspace, plan: { ...plan, roots: [root(1)] } as never })).next(500);
  assert.deepEqual(pilot.calls.find(call => call.sql.startsWith("SELECT item.ordinal"))!.params[5], [root(1)]);
  // A plan that is not this one is refused before anything is read.
  await assert.rejects(createSignalCategoryFocusSourceV1(db.database, { id: "run-3", workspace_id: workspace, plan: { ...plan, planner: "listening_v1" } as never }), /listening_plan_invalid/u);
});

test("the universe counts what each mention was labelled, and loses a mention only for a kind of text that has a line", async () => {
  const row = { category_roots: 1000, about_roots: 520, passing_roots: 330, other_sense_roots: 30, unsure_roots: 70 };
  const db = store(sql => sql.startsWith("WITH category AS") ? [row] : undefined);
  const universe = await readSignalCategoryUniverseV1(db.database, scope, { article: 0.9 });
  assert.deepEqual([universe.base, universe.exclusion, universe.base_roots, universe.unsure_roots, universe.unknown_roots, universe.unknown_flag], ["category_not_passing", { article: 0.9 }, 640, 70, 50, true]);
  const counted = db.calls.find(call => call.sql.startsWith("WITH category AS"))!;
  assert.deepEqual(counted.params, [workspace, map, 3, 77, JSON.stringify({ article: 0.9 })]);
  // The line of a mention is the one of its kind of text; a kind without a line loses nothing.
  // Whether it leaves is the one rule the code that counts outside the database applies too, written once.
  assert.ok(counted.sql.includes(`${signalCategoryFocusLeavesSqlV1({ choice: "answer.choice", probabilities: "answer.probabilities", content_type: "mention.content_type", exclusion: "$5::jsonb" })} leaves`));
  // The probability compared is the one of the label the classifier chose, not the confidence it reports beside it;
  // both it and the line are read as double precision, with no rounding at the edge.
  assert.match(counted.sql, /\(answer\.probabilities->>answer\.choice\)::float8>=\(\$5::jsonb->>mention\.content_type\)::float8/u);
  assert.doesNotMatch(counted.sql, /::real/u, "single precision would round a probability just under a line up to it");
  assert.doesNotMatch(counted.sql, /answer\.probability\b/u, "the confidence column is another number, and no line was measured on it");
  // It starts with no line for any kind: the universe is the whole category, and what was labelled is counted as staying.
  const off = store(sql => sql.startsWith("WITH category AS") ? [{ category_roots: 1000, about_roots: 520, passing_roots: 0, other_sense_roots: 0, unsure_roots: 430 }] : undefined);
  const whole = await readSignalCategoryUniverseV1(off.database, scope);
  assert.deepEqual([whole.base, whole.exclusion, whole.base_roots, whole.unsure_roots, off.calls.find(call => call.sql.startsWith("WITH category AS"))!.params[4]], ["category", {}, 1000, 430, "{}"]);
  // Before the question was ever asked, every mention is unknown.
  const fresh = store(sql => sql.startsWith("SELECT id::text,question_digest") ? [] : sql.startsWith("WITH category AS") ? [{ category_roots: 1000, about_roots: 0, passing_roots: 0, other_sense_roots: 0, unsure_roots: 0 }] : undefined);
  const before = await readSignalCategoryUniverseV1(fresh.database, scope);
  assert.deepEqual([before.base_roots, before.unknown_roots, fresh.calls.find(call => call.sql.startsWith("WITH category AS"))!.params[3]], [1000, 1000, null]);
  // The labels of given mentions, for a comparison with a judge, each with the probability of the label chosen.
  const labels = store(sql => sql.startsWith("SELECT root_id::text root_id,choice, (probabilities->>choice)::float8 chosen_probability") ? [
    { root_id: root(1), choice: "about", chosen_probability: 0.9 }, { root_id: root(2), choice: "passing", chosen_probability: 0.8 }, { root_id: root(3), choice: null, chosen_probability: null }] : undefined);
  assert.deepEqual(await readSignalCategoryFocusLabelsV1(labels.database, scope, [root(1), root(2), root(3)]),
    [{ root_id: root(1), label: "about", chosen_probability: 0.9 }, { root_id: root(2), label: "passing", chosen_probability: 0.8 }]);
  assert.deepEqual(await readSignalCategoryFocusLabelsV1(labels.database, scope, []), []);
});
