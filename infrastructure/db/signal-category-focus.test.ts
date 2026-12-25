import test from "node:test";
import { validateSignalListeningPlanV1 } from "./signal-listening";
import { focusQuestions, listeningFocusSource } from "./signal-listening-focus";
import assert from "node:assert/strict";
import { signalCategoryFocusActivationDigestV1, signalCategoryLeavingDigestV1, signalCategoryFocusQuestionV1, signalCategoryFocusStateV1, signalListeningBaseConfigurationV1, SIGNAL_CATEGORY_FOCUS_RULE_V1,
  type SignalCategoryFocusActivationV1 } from "@noisia/query-engine";
import { activateSignalCategoryFocusV1, createSignalCategoryFocusSourceV1, readSignalCategoryFocusLabelsV1, readSignalCategoryUniverseV1, requestSignalCategoryFocusV1, resolveSignalCategoryBaseV1,
  SIGNAL_CATEGORY_FOCUS_TEXT_SQL_V1, SIGNAL_CATEGORY_ASKED_WHOLE_SQL_V1 } from "./signal-category-focus";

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
  assert.ok(page.sql.includes(`${SIGNAL_CATEGORY_FOCUS_TEXT_SQL_V1} text`));
  assert.match(page.sql, /mention.content_type='review'.*row,context.*mention.text_clean/u);
  assert.deepEqual(page.params, [workspace, map, 0, 500, 3, null]);
  // A pilot reads only its mentions.
  const pilot = store(sql => sql.startsWith("SELECT item.ordinal") ? [] : undefined);
  await (await createSignalCategoryFocusSourceV1(pilot.database, { id: "run-2", workspace_id: workspace, plan: { ...plan, roots: [root(1)] } as never })).next(500);
  assert.deepEqual(pilot.calls.find(call => call.sql.startsWith("SELECT item.ordinal"))!.params[5], [root(1)]);
  // A plan that is not this one is refused before anything is read.
  await assert.rejects(createSignalCategoryFocusSourceV1(db.database, { id: "run-3", workspace_id: workspace, plan: { ...plan, planner: "listening_v1" } as never }), /listening_plan_invalid/u);
});

const evidence = { question_digest: question.question_digest, rule: { ...SIGNAL_CATEGORY_FOCUS_RULE_V1 }, model: configuration.model, measured_on: "2026-12-05", judged: 400,
  strata: { head: { judged: 300, weight: 3845 }, window: { judged: 100, weight: 6723 } },
  conservation: { value: 0.944, low: 0.881, high: 0.988 }, out_about: { value: 0.006, low: 0.002, high: 0.013 }, not_about_out: { value: 0.829, low: 0.775, high: 0.879 } };
const exclusion = { "article:long": { line: 0.9, evidence } };
const stored: SignalCategoryFocusActivationV1 = { contract_version: "signal-category-focus-activation-v1", exclusion, activated_at: "2026-12-06T00:00:00.000Z", activated_by: actor,
  activation_digest: signalCategoryFocusActivationDigestV1(exclusion) };
const long = (n: number) => `Article ${n} about something else that names seltzer once. ${"word ".repeat(400)}`.trim();
const digestOf = (text: string) => signalCategoryFocusStateV1({ text, lexicon_terms: configuration.lexicon_terms }).input_digest;
/** A category of five mentions: three long articles, a short one and a comment, each with its label. */
function category(options: { activation?: unknown; texts?: Record<number, string>; answered?: Record<number, string | null> } = {}) {
  const texts: Record<number, string> = { 1: long(1), 2: long(2), 3: long(3), 4: "A short article about seltzer.", ...options.texts };
  const labels = [{ n: 1, content_type: "article", choice: "passing", chosen_probability: 0.97 }, { n: 2, content_type: "article", choice: "about", chosen_probability: 0.99 },
    { n: 3, content_type: "article", choice: "passing", chosen_probability: 0.86 }, { n: 4, content_type: "article", choice: "passing", chosen_probability: 0.99 },
    { n: 5, content_type: "comment", choice: "other_sense", chosen_probability: 0.99 }];
  return store((sql, params) => sql.startsWith("SELECT metadata->'category_focus' activation FROM signal_workspaces") ? [{ activation: options.activation === undefined ? stored : options.activation }]
    : sql.startsWith("SELECT DISTINCT ON (item.root_id)") ? labels.map(({ n, ...row }) => ({ root_id: root(n), ...row,
      answered: options.answered && n in options.answered ? options.answered[n] : n in texts ? digestOf(texts[n]!) : digestOf("a comment") }))
    : sql.startsWith(`SELECT item.ordinal,item.root_id::text root_id,${SIGNAL_CATEGORY_FOCUS_TEXT_SQL_V1}`) ? (params[3] as number) > 0 ? []
      : [1, 2, 3, 4].map(n => ({ ordinal: n, root_id: root(n), text: texts[n]! }))
    : undefined);
}

test("the base of a count takes out the long articles the classifier is sure are not about the category, and says why", async () => {
  const db = category();
  const base = await resolveSignalCategoryBaseV1(db.database, scope);
  assert.deepEqual(base.leaving_roots, [root(1)]);
  assert.deepEqual(base.universe, { base: "category_not_passing", exclusion: { "article:long": 0.9 }, exclusion_skipped: {}, activation_digest: stored.activation_digest,
    category_roots: 5, about_roots: 1, passing_roots: 1, other_sense_roots: 0, unsure_roots: 3, stale_roots: 0, unknown_roots: 0, unanswered_roots: 0, near_line: { within: 0.05, roots: 1 },
    base_roots: 4, unknown_share: 0, unknown_flag: false, leaving_digest: signalCategoryLeavingDigestV1([root(1)]) });
  // The labels are read with the probability of the label the classifier chose, not the confidence it reports beside it.
  const labels = db.calls.find(call => call.sql.startsWith("SELECT DISTINCT ON (item.root_id)"))!;
  assert.match(labels.sql, /\(answer\.probabilities->>answer\.choice\)::float8 chosen_probability/u);
  assert.doesNotMatch(labels.sql, /answer\.probability\b/u);
  assert.deepEqual(labels.params, [workspace, map, 3, 77]);
  // The digest an answer was given for is read in the same row as its label: a pass that replaces an answer meanwhile
  // cannot leave an old label beside the digest of the new one.
  assert.match(labels.sql, /answer\.choice,\(answer\.probabilities->>answer\.choice\)::float8 chosen_probability,'sha256:'\|\|encode\(answer\.input_sha,'hex'\) answered/u);
  // Only the texts of the content types a line speaks of are read, and that read touches no answer.
  const texts = db.calls.filter(call => call.sql.startsWith(`SELECT item.ordinal,item.root_id::text root_id,${SIGNAL_CATEGORY_FOCUS_TEXT_SQL_V1}`));
  assert.deepEqual(texts.map(call => [call.params[3], call.params[4]]), [[0, ["article"]], [4, ["article"]]]);
  assert.match(texts[0]!.sql, /mention\.content_type=ANY\(\$5::text\[\]\)/u);
  assert.doesNotMatch(texts[0]!.sql, /signal_listening_answers/u);
  // The base reads the same text of a mention the pass showed the classifier: one expression, written once.
  const read = `${SIGNAL_CATEGORY_FOCUS_TEXT_SQL_V1} text`;
  const source = store(sql => sql.startsWith("SELECT item.ordinal,item.root_id::text root_id") ? [] : sql.startsWith("INSERT INTO signal_listening_questions") ? [{ id: "77", question_digest: question.question_digest }] : undefined);
  await (await createSignalCategoryFocusSourceV1(source.database, { id: "run-1", workspace_id: workspace, plan: { planner: "category_focus_v1", configuration_id: config, map_id: map, lexicon_revision: 3,
    input_usd_per_mtok: 0.042, rule: SIGNAL_CATEGORY_FOCUS_RULE_V1 } as never })).next(10);
  assert.ok(source.calls.some(call => call.sql.includes(read)) && texts[0]!.sql.includes(read));
  assert.deepEqual(await readSignalCategoryUniverseV1(category().database, scope), base.universe);
});

test("without a line turned on, the base is the whole category and no text is read", async () => {
  const db = category({ activation: null });
  const base = await resolveSignalCategoryBaseV1(db.database, scope);
  assert.deepEqual([base.leaving_roots, base.universe.base, base.universe.base_roots, base.universe.about_roots, base.universe.unsure_roots, base.universe.activation_digest], [[], "category", 5, 1, 4, null]);
  assert.equal(db.calls.some(call => call.sql.startsWith(`SELECT item.ordinal,item.root_id::text root_id,${SIGNAL_CATEGORY_FOCUS_TEXT_SQL_V1}`)), false);
});

test("a line is not applied over an article revised since its label, over evidence of another question, or over a missing label", async () => {
  // The text of the first article changed after it was labelled: its answer is of another reading.
  const revised = await resolveSignalCategoryBaseV1(category({ answered: { 1: digestOf(long(9)) } }).database, scope);
  assert.deepEqual([revised.leaving_roots, revised.universe.base, revised.universe.exclusion_skipped, revised.universe.stale_roots],
    [[], "category", { "article:long": { reason: "incomplete_coverage", missing: 1 } }, 1]);
  // A long article nobody labelled.
  const missing = await resolveSignalCategoryBaseV1(category({ answered: { 3: null } }).database, scope);
  assert.deepEqual(missing.universe.exclusion_skipped, { "article:long": { reason: "incomplete_coverage", missing: 1 } });
  // The short article is not of the kind the line is for: its label, of whatever reading, holds nothing back.
  const short = await resolveSignalCategoryBaseV1(category({ answered: { 4: null } }).database, scope);
  assert.deepEqual([short.leaving_roots, short.universe.exclusion], [[root(1)], { "article:long": 0.9 }]);
  // Evidence measured with another classifier.
  const other = { ...exclusion, "article:long": { line: 0.9, evidence: { ...evidence, model: "jev-next" } } };
  const mismatch = await resolveSignalCategoryBaseV1(category({ activation: { ...stored, exclusion: other, activation_digest: signalCategoryFocusActivationDigestV1(other) } }).database, scope);
  assert.deepEqual([mismatch.leaving_roots, mismatch.universe.exclusion_skipped], [[], { "article:long": { reason: "evidence_mismatch" } }]);
});

test("lines are turned on with their evidence by who may process the brand, and the workspace keeps who and when", async () => {
  const db = store(sql => sql.startsWith("UPDATE signal_workspaces SET updated_at=clock_timestamp()") ? [{}] : undefined);
  const done = await activateSignalCategoryFocusV1({ database: db.database, workspace_id: workspace, actor_user_id: actor, exclusion });
  assert.deepEqual(done, { activation_digest: stored.activation_digest, kinds: ["article:long"] });
  const written = db.calls.find(call => call.sql.startsWith("UPDATE signal_workspaces SET updated_at=clock_timestamp()"))!;
  assert.match(written.sql, /jsonb_set\(metadata,'\{category_focus\}',\$2::jsonb\)/u);
  const saved = JSON.parse(written.params[1] as string) as SignalCategoryFocusActivationV1;
  assert.deepEqual([saved.contract_version, saved.exclusion, saved.activated_by, saved.activation_digest, /^\d{4}-\d{2}-\d{2}T/u.test(saved.activated_at)],
    ["signal-category-focus-activation-v1", exclusion, actor, stored.activation_digest, true]);
  // An empty set turns every line off.
  const off = store(sql => sql.startsWith("UPDATE signal_workspaces SET updated_at=clock_timestamp()") ? [{}] : undefined);
  assert.deepEqual(await activateSignalCategoryFocusV1({ database: off.database, workspace_id: workspace, actor_user_id: actor, exclusion: {} }), { activation_digest: null, kinds: [] });
  assert.equal(off.calls.find(call => call.sql.startsWith("UPDATE signal_workspaces"))!.params[1], null);
  // A line without complete evidence, or out of range, is refused before anything is read or written.
  for (const invalid of [{ "article:long": { line: 0.9 } }, { "article:long": { line: 0.9, evidence: { ...evidence, judged: 399 } } }, { "article:long": { line: 1.2, evidence } }, { "Article Long": { line: 0.9, evidence } }]) {
    const refused = store(() => undefined);
    await assert.rejects(activateSignalCategoryFocusV1({ database: refused.database, workspace_id: workspace, actor_user_id: actor, exclusion: invalid as never }), /category_focus_activation_invalid/u);
    assert.equal(refused.calls.length, 0);
  }
  // Someone who may not process the brand turns nothing on.
  const denied = store(sql => sql.includes("brand_same_organization") ? [{ ...may, user_type: "client", primary_role: "client_viewer", brand_access_level: "viewer" }] : undefined);
  await assert.rejects(activateSignalCategoryFocusV1({ database: denied.database, workspace_id: workspace, actor_user_id: actor, exclusion }));
  assert.equal(denied.calls.some(call => call.sql.startsWith("UPDATE signal_workspaces")), false);
});

test("the labels of given mentions are read with the probability of the label chosen", async () => {
  const labels = store(sql => sql.startsWith("SELECT root_id::text root_id,choice, (probabilities->>choice)::float8 chosen_probability") ? [
    { root_id: root(1), choice: "about", chosen_probability: 0.9 }, { root_id: root(2), choice: "passing", chosen_probability: 0.8 }, { root_id: root(3), choice: null, chosen_probability: null }] : undefined);
  assert.deepEqual(await readSignalCategoryFocusLabelsV1(labels.database, scope, [root(1), root(2), root(3)]),
    [{ root_id: root(1), label: "about", chosen_probability: 0.9 }, { root_id: root(2), label: "passing", chosen_probability: 0.8 }]);
  assert.deepEqual(await readSignalCategoryFocusLabelsV1(labels.database, scope, []), []);
});

test("a long article the classifier could not answer holds its line only until a pass over the whole category has finished", async () => {
  // Three long articles: one in passing over the line, one about the category, and one with no answer at all.
  const texts: Record<number, string> = { 1: long(1), 2: long(2), 3: long(3) };
  const whole = SIGNAL_CATEGORY_ASKED_WHOLE_SQL_V1.replace(/\s+/gu, " ").trim();
  const brand = (finished: boolean) => store((sql, params) => sql.startsWith("SELECT metadata->'category_focus' activation FROM signal_workspaces") ? [{ activation: stored }]
    : sql.startsWith("SELECT DISTINCT ON (item.root_id)") ? [{ root_id: root(1), content_type: "article", choice: "passing", chosen_probability: 0.97, answered: digestOf(texts[1]!) },
      { root_id: root(2), content_type: "article", choice: "about", chosen_probability: 0.99, answered: digestOf(texts[2]!) },
      { root_id: root(3), content_type: "article", choice: null, chosen_probability: null, answered: null }]
    : sql.startsWith(`SELECT item.ordinal,item.root_id::text root_id,${SIGNAL_CATEGORY_FOCUS_TEXT_SQL_V1}`) ? (params[3] as number) > 0 ? [] : [1, 2, 3].map(n => ({ ordinal: n, root_id: root(n), text: texts[n]! }))
    : sql === whole ? (finished ? [{ "?column?": 1 }] : []) : undefined);
  const before = await resolveSignalCategoryBaseV1(brand(false).database, scope);
  assert.deepEqual([before.leaving_roots, before.universe.exclusion_skipped, before.universe.unanswered_roots], [[], { "article:long": { reason: "incomplete_coverage", missing: 1 } }, 0]);
  const db = brand(true), after = await resolveSignalCategoryBaseV1(db.database, scope);
  assert.deepEqual([after.leaving_roots, after.universe.exclusion, after.universe.exclusion_skipped, after.universe.base_roots, after.universe.unknown_roots, after.universe.unanswered_roots],
    [[root(1)], { "article:long": 0.9 }, {}, 2, 1, 1]);
  // The pass that counts: finished, over this map and this lexicon, for the whole category, with this rule and this question.
  const asked = db.calls.find(call => call.sql === whole)!;
  assert.deepEqual(asked.params, [workspace, map, "3", JSON.stringify(SIGNAL_CATEGORY_FOCUS_RULE_V1), configuration.model, configuration.category]);
  assert.match(whole, /run\.status='completed' AND run\.plan->>'planner'='category_focus_v1' AND run\.plan->>'map_id'=\$2::text AND run\.plan->>'lexicon_revision'=\$3::text AND NOT run\.plan \? 'roots' AND run\.plan->'rule'=\$4::jsonb/u);
  assert.match(whole, /asked\.configuration->>'model'=\$5 AND btrim\(asked\.configuration->>'category'\)=btrim\(\$6\) LIMIT 1$/u);
});

test("old authorizations never acquire a new stage on retry", () => {
  const plan = { planner: "listening_v1", map_id: map, configuration_id: config, lexicon_revision: 1, input_usd_per_mtok: 0.042 };
  assert.deepEqual(validateSignalListeningPlanV1(plan), plan);
  assert.throws(() => validateSignalListeningPlanV1({ ...plan, category_focus: "other" }), /listening_plan_invalid/);
  const current = { ...plan, category_focus: "all_roots_v1" };
  assert.deepEqual(validateSignalListeningPlanV1(current), current);
});

test("focus reads late terms and replies, skips cached pages and reopens a changed thread", async () => {
  const configuration = signalListeningBaseConfigurationV1({ category: "Synthetic", lexicon_terms: ["synthetic"], candidate_language: "en", defined_topics: [] });
  const ctx = { configuration, workspace, map, revision: 4 };
  const [post, reply] = focusQuestions(configuration);
  const ids = new Map([[post.question_digest, 8], [reply.question_digest, 9]]);
  const rows = [
    { root_id: root(1), ordinal: 1, text: "x ".repeat(1200) + "synthetic", parent: null, cached: "" },
    { root_id: root(2), ordinal: 2, text: "When?", parent: "New synthetic product", cached: "" },
  ];
  const source = listeningFocusSource({ query: async (_: string, params: unknown[]) => {
    const cursor = Number(params[2]);
    assert.deepEqual(params, [ctx.workspace, ctx.map, cursor, 1, 4, 8, 9]);
    return { rows: rows.slice(cursor, cursor + 1) };
  } } as never, ctx, ids);
  for (const [i, question] of [post, reply].entries()) {
    const [item] = await source.next(1);
    assert.ok(item);
    assert.equal(item.questions[0]?.question_digest, question.question_digest);
    assert.match(String(item.request.state), /synthetic/);
    rows[i]!.cached = item.input_digest.slice(7);
  }
  source.rewind();
  assert.deepEqual(await source.next(1), []);
  rows[1]!.parent = "Another synthetic product";
  source.rewind();
  assert.deepEqual((await source.next(1)).map(item => item.root_id), [rows[1]!.root_id]);
});
