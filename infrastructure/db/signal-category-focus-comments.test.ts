import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { signalCategoryFocusQuestionV1, signalCategoryFocusThreadQuestionV1, signalCategoryFocusThreadStateV1, signalListeningBaseConfigurationV1, signalListeningCostMicroUsdV1, SIGNAL_CATEGORY_FOCUS_RULE_V1 } from "@noisia/query-engine";
import { createSignalCategoryFocusCommentsSourceV1, estimateSignalCategoryFocusCommentsV1, requestSignalCategoryFocusCommentsV1, signalCategoryFocusCommentsEstimatedTokensV1,
  SIGNAL_CATEGORY_FOCUS_COMMENTS_ESTIMATE_V1, SIGNAL_CATEGORY_FOCUS_COMMENTS_SQL_V1 } from "./signal-category-focus-comments";
import { SIGNAL_CATEGORY_ASKED_WHOLE_SQL_V1, SIGNAL_CATEGORY_FOCUS_TEXT_SQL_V1 } from "./signal-category-focus";
import { SIGNAL_STUDY_PARENT_TEXT_SQL_V1 } from "./signal-study";

type Call = { sql: string; params: unknown[] };
const workspace = "00000000-0000-4000-8000-000000000002", actor = "00000000-0000-4000-8000-000000000009", map = "00000000-0000-4000-8000-0000000000a1", config = "00000000-0000-4000-8000-0000000000c0";
const root = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const may = { workspace_status: "active", brand_status: "active", organization_status: "active", brand_same_organization: true, actor_status: "active",
  user_type: "noisia_internal", primary_role: "noisia_admin", same_organization: true, brand_access_level: null };
const configuration = signalListeningBaseConfigurationV1({ category: "sparkling water", lexicon_terms: ["seltzer", "seltzer"], candidate_language: "en", defined_topics: [] });
const question = signalCategoryFocusThreadQuestionV1(configuration.model, configuration.category);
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
const isPage = (sql: string) => sql.startsWith("SELECT item.ordinal,item.root_id::text root_id");
const isAnswers = (sql: string) => sql.startsWith("SELECT root_id::text root_id,encode(input_sha,'hex') input_sha FROM signal_listening_answers");
const publication = "New seltzer flavours are out this week";
const comments: Record<string, string> = { [root(1)]: "how much is it?", [root(2)]: "my cousin would love this", [root(3)]: "where can I get it" };
const read = (id: string) => signalCategoryFocusThreadStateV1({ text: comments[id]!, parent: publication, lexicon_terms: ["seltzer"] });
const plan = { planner: "category_focus_comments_v1", configuration_id: config, map_id: map, lexicon_revision: 3, input_usd_per_mtok: 0.042, rule: SIGNAL_CATEGORY_FOCUS_RULE_V1 };
/** A map with three such comments, the third listed twice. The first was answered for this very reading; the third for another. */
function thread() {
  let pages = 0;
  return store(sql => isPage(sql) ? pages++ ? [] : [root(1), root(2), root(3), root(3)].map((id, index) => ({ ordinal: index + 1, root_id: id, text: comments[id], parent: publication }))
    : isAnswers(sql) ? [{ root_id: root(1), input_sha: read(root(1)).input_digest.slice(7) }, { root_id: root(3), input_sha: "ab".repeat(32) }]
    : finishedLoop(sql));
}

test("who is asked: the comments the lexicon does not reach, under a publication it does, as a study's cut chooses them", () => {
  const sql = SIGNAL_CATEGORY_FOCUS_COMMENTS_SQL_V1.replace(/\s+/gu, " ");
  // The mention's own text, as the question about the category reads any mention, and the publication it replies to.
  assert.ok(sql.startsWith(`SELECT item.ordinal,item.root_id::text root_id,${SIGNAL_CATEGORY_FOCUS_TEXT_SQL_V1} text,thread.parent FROM signal_mass_labeling_items item `));
  assert.ok(sql.includes(`CROSS JOIN LATERAL (SELECT ${SIGNAL_STUDY_PARENT_TEXT_SQL_V1} parent) thread`));
  assert.ok(sql.includes("thread.parent IS NOT NULL"));
  // Not what the lexicon put in the category: that is asked by the pass over the category, on its own text.
  assert.ok(sql.includes("AND NOT EXISTS(SELECT 1 FROM signal_mass_labeling_category_matches lexical WHERE lexical.workspace_id=item.workspace_id AND lexical.policy_revision=$3::int "
    + "AND lexical.root_id=item.root_id AND lexical.matched)"));
  // The publication is read by the function a study's cut reads it by, over the same text: the same comments.
  assert.ok(sql.includes("AND signal_mass_labeling_category_matches_v1(thread.parent,$4::text[])"));
  assert.match(readFileSync(new URL("./signal-study.ts", import.meta.url), "utf8"),
    /signal_mass_labeling_category_matches_v1\((?:\$\{SIGNAL_STUDY_PARENT_TEXT_SQL_V1\}|publication\.parent),\$\d::text\[\]\)/u);
  assert.ok(sql.includes("WHERE item.workspace_id=$1 AND item.map_id=$2 AND item.ordinal>$5 AND ($7::uuid[] IS NULL OR item.root_id=ANY($7::uuid[]))") && sql.endsWith("ORDER BY item.ordinal LIMIT $6"));
});

test("the pass is queued on the population of the brand's last finished loop, once, with its cap fixed, under its own name", async () => {
  const db = store(sql => finishedLoop(sql) ?? (sql.startsWith("INSERT INTO signal_listening_runs") ? [{ id: "run-1" }] : undefined));
  assert.deepEqual(await requestSignalCategoryFocusCommentsV1({ database: db.database, workspace_id: workspace, actor_user_id: actor, cap_micro_usd: 2_000_000, idempotency_key: "comments-1" }),
    { run_id: "run-1", replayed: false });
  const insert = db.calls.find(call => call.sql.startsWith("INSERT INTO signal_listening_runs"))!, stored = JSON.parse(insert.params[2] as string);
  assert.match(insert.sql, /VALUES\(\$1,\$2,'listening',\$3::jsonb,\$4,\$5,jsonb_build_object\('idempotency_key',\$6::text\)\)/u);
  assert.deepEqual(stored, { planner: "category_focus_comments_v1", configuration_id: config, map_id: map, lexicon_revision: 3, input_usd_per_mtok: stored.input_usd_per_mtok,
    rule: { ...SIGNAL_CATEGORY_FOCUS_RULE_V1 } });
  assert.deepEqual(insert.params.slice(3), [2_000_000, actor, "comments-1"]);
  // It is not the pass over the category: it never says «every mention of the category was asked».
  assert.ok(SIGNAL_CATEGORY_ASKED_WHOLE_SQL_V1.includes("run.plan->>'planner'='category_focus_v1'"));
  const pilot = store(sql => finishedLoop(sql) ?? (sql.startsWith("INSERT INTO signal_listening_runs") ? [{ id: "run-2" }] : undefined));
  await requestSignalCategoryFocusCommentsV1({ database: pilot.database, workspace_id: workspace, actor_user_id: actor, cap_micro_usd: 50_000, idempotency_key: "comments-pilot", roots: [root(2), root(1), root(2)] });
  assert.deepEqual(JSON.parse(pilot.calls.find(call => call.sql.startsWith("INSERT INTO signal_listening_runs"))!.params[2] as string).roots, [root(1), root(2)]);
  const again = store(sql => sql.includes("plan->>'planner'='category_focus_comments_v1' AND receipt->>'idempotency_key'=$2") ? [{ id: "run-1" }] : undefined);
  assert.deepEqual(await requestSignalCategoryFocusCommentsV1({ database: again.database, workspace_id: workspace, actor_user_id: actor, cap_micro_usd: 2_000_000, idempotency_key: "comments-1" }),
    { run_id: "run-1", replayed: true });
  assert.equal(again.calls.some(call => call.sql.startsWith("INSERT")), false);
});

test("the pass is not queued without a finished loop, over another run, without permission or with a cap out of range", async () => {
  const ask = (database: never, more: Record<string, unknown> = {}) => requestSignalCategoryFocusCommentsV1({ database, workspace_id: workspace, actor_user_id: actor, cap_micro_usd: 2_000_000,
    idempotency_key: "comments-1", ...more });
  await assert.rejects(ask(store(() => undefined).database), /category_focus_map_required/u);
  await assert.rejects(ask(store(sql => finishedLoop(sql) ?? (sql.includes("status IN('queued','running')") ? [{}] : undefined)).database), /listening_run_active/u);
  const denied = store(sql => sql.includes("brand_same_organization") ? [{ ...may, user_type: "client", primary_role: "client_viewer", brand_access_level: "view" }] : finishedLoop(sql));
  await assert.rejects(ask(denied.database));
  assert.equal(denied.calls.some(call => call.sql.startsWith("INSERT")), false);
  for (const cap_micro_usd of [0, 9_999, 200_000_001, 1.5]) await assert.rejects(ask(store(finishedLoop).database, { cap_micro_usd }), /category_focus_cap_invalid/u);
  for (const more of [{ idempotency_key: "short" }, { roots: [] }, { roots: ["not-a-mention"] }]) await assert.rejects(ask(store(finishedLoop).database, more), /category_focus_request_invalid/u);
});

test("each such comment is asked once, with its publication in front, and skipped when it was answered for exactly that reading", async () => {
  const db = thread();
  const source = await createSignalCategoryFocusCommentsSourceV1(db.database, { id: "run-1", workspace_id: workspace, plan: plan as never });
  const items = await source.next(500);
  assert.deepEqual(items.map(item => item.root_id), [root(2), root(3)], "the answered one is skipped, and a comment listed twice is asked once");
  assert.equal(items[0]!.request.state, read(root(2)).state);
  assert.ok(String(items[0]!.request.state).startsWith(`Publication the comment replies to:\n${publication}\n\nComment:\nmy cousin would love this`));
  // The question of such comments, not the one a mention read alone is asked: that one was answered for the publication.
  assert.notEqual(question.question_digest, signalCategoryFocusQuestionV1(configuration.model, configuration.category).question_digest);
  assert.deepEqual([items[0]!.input_digest, items[0]!.request.model, Object.keys(items[0]!.request.questions)], [read(root(2)).input_digest, configuration.model, ["q0"]]);
  assert.deepEqual(items[0]!.questions.map(asked => [asked.request_key, asked.question_digest]), [["q0", question.question_digest]]);
  assert.deepEqual(items[0]!.request.questions.q0, question.wire);
  assert.deepEqual(await source.next(500), []);
  const page = db.calls.find(call => isPage(call.sql))!;
  assert.equal(page.sql, SIGNAL_CATEGORY_FOCUS_COMMENTS_SQL_V1.replace(/\s+/gu, " ").trim());
  // The terms of the brand's lexicon, each once, and no pilot.
  assert.deepEqual(page.params, [workspace, map, 3, ["seltzer"], 0, 500, null]);
  assert.deepEqual(db.calls.find(call => isAnswers(call.sql))!.params, [workspace, 77, [root(1), root(2), root(3), root(3)]]);
  // Starting over reads the map from its beginning.
  source.rewind();
  await source.next(500);
  assert.deepEqual(db.calls.filter(call => isPage(call.sql)).map(call => call.params[4]), [0, 4, 0]);
  // A pilot reads only its mentions.
  const pilot = store(sql => isPage(sql) ? [] : undefined);
  await (await createSignalCategoryFocusCommentsSourceV1(pilot.database, { id: "run-2", workspace_id: workspace, plan: { ...plan, roots: [root(1)] } as never })).next(500);
  assert.deepEqual(pilot.calls.find(call => isPage(call.sql))!.params[6], [root(1)]);
  // A plan that is not this one is refused before anything is read: the pass over the category has its own source.
  for (const planner of ["category_focus_v1", "listening_v1"]) {
    await assert.rejects(createSignalCategoryFocusCommentsSourceV1(db.database, { id: "run-3", workspace_id: workspace, plan: { ...plan, planner } as never }), /listening_plan_invalid/u);
  }
});

test("a page whose comments were all answered is passed over, and a brand without lexicon asks nobody", async () => {
  let pages = 0;
  const db = store(sql => isPage(sql) ? [[{ ordinal: 1, root_id: root(1), text: comments[root(1)], parent: publication }], [{ ordinal: 2, root_id: root(2), text: comments[root(2)], parent: publication }], []][pages++]
    : isAnswers(sql) ? [{ root_id: root(1), input_sha: read(root(1)).input_digest.slice(7) }] : undefined);
  const source = await createSignalCategoryFocusCommentsSourceV1(db.database, { id: "run-1", workspace_id: workspace, plan: plan as never });
  assert.deepEqual((await source.next(1)).map(item => item.root_id), [root(2)]);
  assert.deepEqual(db.calls.filter(call => isPage(call.sql)).map(call => call.params[4]), [0, 1]);
  const bare = signalListeningBaseConfigurationV1({ category: "sparkling water", lexicon_terms: [], candidate_language: "en", defined_topics: [] });
  const none = store(sql => sql.startsWith("SELECT configuration FROM") ? [{ configuration: bare }] : undefined);
  assert.deepEqual(await (await createSignalCategoryFocusCommentsSourceV1(none.database, { id: "run-1", workspace_id: workspace, plan: plan as never })).next(500), []);
  assert.equal(none.calls.some(call => isPage(call.sql)), false);
});

test("the estimate counts what the pass would send, asks nothing and writes nothing", async () => {
  const db = thread();
  const estimate = (await estimateSignalCategoryFocusCommentsV1({ database: db.database, workspace_id: workspace, actor_user_id: actor }))!;
  const characters = read(root(2)).state.length + read(root(3)).state.length;
  const tokens = Math.ceil(characters / 3.2 + 2 * (185 + Math.ceil(JSON.stringify(question.wire).length / 3.2)));
  assert.deepEqual({ ...estimate, estimated_at: "" }, { contract_version: "signal-category-focus-comments-estimate-v1", map_id: map, lexicon_revision: 3, comments: 3, to_ask: 2, already_answered: 1,
    characters, estimated_input_tokens: tokens, input_usd_per_mtok: estimate.input_usd_per_mtok, estimated_micro_usd: signalListeningCostMicroUsdV1(tokens, estimate.input_usd_per_mtok), estimated_at: "" });
  assert.equal(signalCategoryFocusCommentsEstimatedTokensV1({ to_ask: 2, characters }, question), tokens);
  assert.equal(signalCategoryFocusCommentsEstimatedTokensV1({ to_ask: 0, characters: 0 }, question), 0);
  // The comments are read by the statement the pass reads them by.
  assert.equal(db.calls.find(call => isPage(call.sql))!.sql, SIGNAL_CATEGORY_FOCUS_COMMENTS_SQL_V1.replace(/\s+/gu, " ").trim());
  // Only who may process the brand is told; nothing is written, and the question is not created by asking for a figure.
  assert.ok(db.calls.some(call => call.sql.includes("brand_same_organization")));
  assert.equal(db.calls.some(call => /^(INSERT|UPDATE|DELETE)\b/u.test(call.sql)), false);
  // A brand whose question was never asked has no answer to skip: every comment is to ask.
  let pages = 0;
  const never = store(sql => sql.startsWith("SELECT id::text,question_digest FROM signal_listening_questions") ? [{ id: "1", question_digest: "sha256:other" }]
    : isPage(sql) ? pages++ ? [] : [root(1), root(2)].map((id, index) => ({ ordinal: index + 1, root_id: id, text: comments[id], parent: publication })) : finishedLoop(sql));
  const first = (await estimateSignalCategoryFocusCommentsV1({ database: never.database, workspace_id: workspace, actor_user_id: actor }))!;
  assert.deepEqual([first.comments, first.to_ask, first.already_answered], [2, 2, 0]);
  assert.equal(never.calls.some(call => isAnswers(call.sql)), false);
  // Before a finished loop there is no population to estimate on.
  assert.equal(await estimateSignalCategoryFocusCommentsV1({ database: store(() => undefined).database, workspace_id: workspace, actor_user_id: actor }), null);
  const denied = store(sql => sql.includes("brand_same_organization") ? [{ ...may, user_type: "client", primary_role: "client_viewer", brand_access_level: "view" }] : finishedLoop(sql));
  await assert.rejects(estimateSignalCategoryFocusCommentsV1({ database: denied.database, workspace_id: workspace, actor_user_id: actor }));
  assert.equal(denied.calls.some(call => isPage(call.sql)), false);
});

test("the worker runs the pass under its own name, and the operator can ask for its estimate or queue it", () => {
  const job = readFileSync(new URL("../../services/workers/src/workers/signal-listening-job.ts", import.meta.url), "utf8");
  assert.ok(job.includes('planner === "category_focus_comments_v1" ? await createSignalCategoryFocusCommentsSourceV1(database, run)'));
  const script = readFileSync(new URL("../../services/workers/scripts/signal-listening-run.ts", import.meta.url), "utf8");
  assert.ok(script.includes('mode === "focus-comments-estimate" ? await estimateSignalCategoryFocusCommentsV1(who)'));
  assert.ok(script.includes('await requestSignalCategoryFocusCommentsV1({ ...who, cap_micro_usd: Math.round(Number(required("cap-usd")) * 1e6)'));
});

test("the estimate is what the passes that asked this question were charged, and says so of a pass over comments", () => {
  // The two passes over a real category, on the same question: what they sent and what they were charged for it. The
  // wording of that question, as it travels, was 1,138 characters.
  const ran = { requests: 43_605, characters: 23_073_984, charged_tokens: 30_793_408, charged_micro_usd: 1_293_345 };
  const asked = { wire: "x".repeat(1136) } as never;
  assert.equal(JSON.stringify("x".repeat(1136)).length, 1138);
  const estimated = signalCategoryFocusCommentsEstimatedTokensV1({ to_ask: ran.requests, characters: ran.characters }, asked);
  assert.equal(estimated, 30_800_925);
  assert.ok(estimated >= ran.charged_tokens && estimated / ran.charged_tokens < 1.001, "never under what was charged, and within a thousandth of it");
  assert.ok(Math.abs(signalListeningCostMicroUsdV1(estimated, 0.042) - ran.charged_micro_usd) < 400);
  // With what the listening supposes of a request, the same passes came out a fifth under their charge.
  const supposed = Math.ceil(ran.characters / 3.2 + ran.requests * (30 + Math.ceil(1138 / 3.2)));
  assert.equal(supposed, 24_042_150);
  assert.ok(ran.charged_tokens / supposed > 1.28);
  assert.deepEqual({ ...SIGNAL_CATEGORY_FOCUS_COMMENTS_ESTIMATE_V1 }, { characters_per_token: 3.2, tokens_per_request: 185 });
  // The comments of that brand under a publication that names its category, as the estimate read them: 40,148 to ask.
  const comments = signalCategoryFocusCommentsEstimatedTokensV1({ to_ask: 40_148, characters: 41_372_216 }, asked);
  assert.equal(comments, 34_648_886);
  assert.equal(signalListeningCostMicroUsdV1(comments, 0.042), 1_455_254);
});
