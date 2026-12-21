import test from "node:test";
import assert from "node:assert/strict";
import { applySignalListeningReviewV1, compileSignalListeningConfigurationV1, markSignalListeningUncreatedGroupsV1, signalListeningBaseConfigurationV1, SIGNAL_LISTENING_CYCLE_POLICY_V1 as policy,
  SIGNAL_LISTENING_REWRITE_SYSTEM_V1, type SignalListeningCycleEvidenceV1 } from "@noisia/query-engine";
import type { SignalListeningCycleV1, SignalListeningRoundV1, SignalListeningStoredOrphanGroupV1 } from "@noisia/db";
import { checkListeningDefinitionsV1, ListeningReviewErrorV1, type ListeningReviewerV1 } from "./signal-listening-cycle-job";

const rule = policy.definition_check!;
const cycle = { id: "c1", workspace_id: "w1", base_map_id: "m1", configuration_id: "cfg", lexicon_revision: 1, policy, lease_token: "t1" } as unknown as SignalListeningCycleV1;
const worded = (topic_key: string) => ({ topic_key, localization: { original_language: "en", original: { name: topic_key, definition: `About ${topic_key}.` },
  en: { name: topic_key, definition: `About ${topic_key}.` }, es: { name: topic_key, definition: `Sobre ${topic_key}.` } }, domain: "category" as const, theme_key: null,
  origin: "agent" as const, human_locked: false, source_topic_keys: [], orphan_group_keys: [] });
const catalog = [worded("price")];
const uuid = (prefix: string, index: number) => `00000000-0000-4000-8000-${prefix}${String(index).padStart(11, "0")}`;
const group = (group_key: string, prefix: string, size: number): SignalListeningStoredOrphanGroupV1 => ({ group_key, roots: size, cohesion: 0.7, examples: ["an example"], centroid: [0],
  members: Array.from({ length: size }, (_, index) => uuid(prefix, index)), example_roots: Array.from({ length: Math.min(8, size) }, (_, index) => uuid(prefix, index)) });
/** Three groups: two large enough for both samples, and one too small to check anything on. */
const groups = [group("orphans_1", "a", 200), group("orphans_2", "b", 200), group("orphans_3", "c", 15)];
const fresh = (key: string, orphans: string) => ({ key, action: "new", source_topic_keys: [], orphan_group_keys: [orphans], domain: "category", theme_key: "water", original_language: "en",
  original: { name: key, definition: `Written for ${key}.` }, en: { name: key, definition: `Written for ${key}.` }, es: { name: key, definition: `Escrito para ${key}.` } });
/** The review creates one topic for each group. */
const reviewed = { themes: [{ key: "water", name_original: "Water", name_en: "Water", name_es: "Agua" }], kept: [{ key: "price", domain: "category", theme_key: "water" }],
  changed: [fresh("after_work", "orphans_1"), fresh("refill", "orphans_2"), fresh("tiny", "orphans_3")],
  orphan_groups: [{ key: "orphans_1", disposition: "new", topic_key: "after_work" }, { key: "orphans_2", disposition: "new", topic_key: "refill" }, { key: "orphans_3", disposition: "new", topic_key: "tiny" }] };
const evidence = { round: 1, roots: 1000, category_roots: 800, orphan_roots: 415, orphan_rate: 0.5, twin_roots: 0, twin_root_rate: 0, topics: [], twins: [] } as SignalListeningCycleEvidenceV1;
const apply = (output: unknown) => applySignalListeningReviewV1({ catalog, themes: [], orphan_groups: groups, output, rules: { policy, evidence, scope: { category: "sparkling water", lexicon_terms: ["seltzer"] } } });
const round = (definitions?: Record<string, unknown>) => ({ id: "r1", cycle_id: "c1", workspace_id: "w1", round_no: 1, step: "regrouped", catalog, themes: [], evidence,
  orphan_groups: groups, review: definitions ? { answer: {}, definitions } : { answer: {} }, run_id: "run" }) as unknown as SignalListeningRoundV1;
const rewording = { key: "after_work", original_language: "en", original: { name: "After work", definition: "Rewritten: a drink at the end of the day." },
  en: { name: "After work", definition: "Rewritten: a drink at the end of the day." }, es: { name: "Después del trabajo", definition: "Reescrito: una bebida al final del día." } };

/**
 * A database that keeps what the check stores and answers as a classifier would: each definition accepts the first
 * `accept(definition, sample)` posts of the sample it is asked over. Sample A of a group is its posts 8 to 67, and
 * sample B its posts 68 to 127.
 */
function store(accept: (definition: string, sample: "a" | "b") => number, runs: Record<string, string> = { completed: "completed" },
  /** How many confirmed members `price` gives as a sample, and how many of them its new wording keeps. */
  members: { price: number; kept: number } = { price: 60, kept: 40 },
  /** The passes whose cost was already charged to the cycle before this call. */
  charged: string[] = ["1", "2"],
  /** How many rewrite calls had begun before this call. */
  began = 0,
  /** What the rounds of the loop recorded of the purity of their topics. */
  readings: unknown[] = []) {
  const sent: Array<{ sql: string; params: unknown[] }> = [], questions = new Map<string, { id: number; wire: string }>(), plans: Array<{ pass: number; cap: number; asks: Array<{ topic_key: string; wording: { definition: string }; roots: string[] }> }> = [];
  const configuration = signalListeningBaseConfigurationV1({ category: "sparkling water", lexicon_terms: ["seltzer"], candidate_language: "en", defined_topics: [] });
  // The questions a loop registered before a restart are still there: every wording this file asks with is known.
  for (const [key, definition] of [["after_work", "Written for after_work."], ["refill", "Written for refill."], ["tiny", "Written for tiny."],
    ["after_work", rewording.en.definition], ["price", "Only what it costs."]] as const) {
    const question = compileSignalListeningConfigurationV1(configuration).topic(key, { name: key === "after_work" && definition === rewording.en.definition ? rewording.en.name : key, definition });
    questions.set(question.question_digest, { id: 100 + questions.size, wire: JSON.stringify(question.wire) });
  }
  const query = async (text: string, params: unknown[] = []) => {
    const sql = text.replace(/\s+/gu, " ").trim(); sent.push({ sql, params });
    let rows: unknown[] = [];
    if (sql.startsWith("SELECT configuration FROM")) rows = [{ configuration }];
    else if (sql.startsWith("SELECT round_no,catalog,evidence#>'{purity,topics}' purity_topics FROM signal_listening_rounds")) rows = readings;
    else if (sql.startsWith("SELECT 1 FROM signal_listening_cycles")) rows = [{ ok: 1 }];
    else if (sql.startsWith("SELECT review#>>ARRAY['definitions','runs'")) rows = [{ run_id: null }];
    else if (sql.startsWith("INSERT INTO signal_listening_questions")) {
      for (const question of JSON.parse(params[2] as string) as Array<{ question_digest: string; wire: unknown }>) {
        if (!questions.has(question.question_digest)) questions.set(question.question_digest, { id: 100 + questions.size, wire: JSON.stringify(question.wire) });
      }
    } else if (sql.startsWith("SELECT id::text,question_digest FROM signal_listening_questions")) {
      rows = (params[1] as string[]).flatMap(digest => questions.has(digest) ? [{ id: String(questions.get(digest)!.id), question_digest: digest }] : []);
    } else if (sql.startsWith("INSERT INTO signal_listening_runs")) {
      const plan = JSON.parse(params[2] as string) as { pass: number; asks: Array<{ topic_key: string; wording: { definition: string }; roots: string[] }> };
      plans.push({ pass: plan.pass, cap: params[3] as number, asks: plan.asks });
    } else if (sql.startsWith("UPDATE signal_listening_rounds") && sql.includes("'{definitions,rewrite_attempts}'")) {
      rows = began < (params[1] as number) ? [{ attempts: ++began }] : [];
      return { rows, rowCount: rows.length };
    } else if (sql.startsWith("UPDATE signal_listening_rounds") && sql.includes("'{definitions,charged}'")) {
      return { rows: [], rowCount: charged.includes(params[1] as string) ? 0 : 1 };
    } else if (sql.startsWith("SELECT status,error_code,spent_micro_usd::float8 spent_micro_usd,roots_done FROM signal_listening_runs")) {
      rows = [{ error_code:runs.error_code, status: runs[params[0] as string] ?? runs.completed ?? "completed", spent_micro_usd: 1_000, roots_done: 120 }];
    } else if (sql.startsWith("WITH valid AS MATERIALIZED") && sql.includes("ranked AS")) {
      // Members a topic confirmed, after the examples the review read: sixty of them for `price`.
      rows = (params[4] as string[]).flatMap(topic_key => topic_key === "price" ? Array.from({ length: members.price }, (_, index) => ({ topic_key, members: 300, root_id: uuid("d", index) })) : []);
    } else if (sql.startsWith("WITH valid AS MATERIALIZED") && sql.includes("asked AS MATERIALIZED")) {
      const asked = (params[5] as string[]).length;
      rows = members.kept < 0 ? [{ asked: 0, approved: 0, lost_with_another_topic: 0 }] : [{ asked, approved: members.kept, lost_with_another_topic: Math.min(30, asked - members.kept) }];
    } else if (sql.startsWith("SELECT answer.probability::float8 probability")) {
      const asked = [...questions.values()].find(question => question.id === params[2])!, roots = params[3] as string[];
      // A sample is told by where its posts sit in their group.
      const side = (root: string) => Number(root.slice(-11)) < 68 ? "a" as const : "b" as const;
      const seen = { a: 0, b: 0 };
      // A negative count stands for a question nobody answered: the pass that would have asked it never ran.
      rows = roots.flatMap(root => { const sample = side(root), accepted = accept(asked.wire, sample);
        return accepted < 0 ? [] : [{ probability: seen[sample]++ < accepted ? 0.95 : 0.3, text: `post ${root.slice(-3)}` }]; })
        .sort((x, y) => y.probability - x.probability);
    }
    return { rows, rowCount: rows.length || 1 };
  };
  return { sent, plans, questions, database: { query, connect: async () => ({ query, release: () => undefined }) } as never };
}
const noReviewer: ListeningReviewerV1 = async () => { throw new Error("the reviewer must not be called here"); };
const stored = (sent: Array<{ sql: string; params: unknown[] }>, path: string) => sent.filter(item => item.sql.startsWith("UPDATE signal_listening_rounds") && item.sql.includes(path)).map(item => item.params);
const check = (database: never, review: ReturnType<typeof round>, reviewer: ListeningReviewerV1 = noReviewer, remaining_micro_usd = 5_000_000) =>
  checkListeningDefinitionsV1({ database, cycle, round: review, groups, output: reviewed, apply, reviewer, remaining_micro_usd });
/** The original definition of after_work is accepted on 2 posts of sample A; refill on 40. */
const firstAnswers = (definition: string, sample: "a" | "b") => definition.includes("Written for after_work") ? 2 : definition.includes("Written for refill") ? (sample === "a" ? 40 : 20)
  : definition.includes("Rewritten") ? (sample === "a" ? 58 : 33) : 0;

test("a new topic's definition is asked over posts of its own group the review did not read, before the topic exists", async () => {
  const db = store(firstAnswers);
  assert.equal(await check(db.database, round()), "waiting");
  assert.equal(db.plans.length, 1);
  const [plan] = db.plans;
  assert.deepEqual([plan!.pass, plan!.cap, plan!.asks.map(ask => [ask.topic_key, ask.roots.length])], [1, rule.pass_cap_micro_usd, [["after_work", 60], ["refill", 60]]],
    "the group too small to check anything on is not asked");
  // Sample A: the 60 closest posts that were not shown to the review as examples.
  assert.deepEqual([plan!.asks[0]!.roots[0], plan!.asks[0]!.roots.at(-1)], [uuid("a", 8), uuid("a", 67)]);
  assert.equal(plan!.asks[0]!.roots.some(root => groups[0]!.example_roots!.includes(root)), false);
  assert.match(plan!.asks[0]!.wording.definition, /Written for after_work/u);
  // The id of the pass is kept with the round: a restart finds it and asks nothing again.
  assert.deepEqual(stored(db.sent, "'{definitions,runs}'").map(params => params[1]), ["1"]);
  // While the pass runs, nothing else happens.
  const running = store(firstAnswers, { run1: "running" });
  assert.equal(await check(running.database, round({ runs: { "1": "run1" } })), "waiting");
  assert.equal(running.plans.length, 0);
  for(const error_code of ["jev_http_401","jev_http_402","jev_http_403"]){
    const denied=store(firstAnswers,{run1:"failed",error_code});
    await assert.rejects(check(denied.database,round({runs:{"1":"run1"}})),new RegExp(error_code));
    assert.equal(denied.plans.length,0);
  }
});

test("a definition the classifier does not recognise is rewritten once, seeing what was accepted and rejected, and stored before it is used", async () => {
  const db = store(firstAnswers), calls: Array<{ system: string; payload: string }> = [];
  const reviewer: ListeningReviewerV1 = async request => { calls.push(request); return { model: "claude-sonnet-4-6", usage: { input_tokens: 20_000, output_tokens: 2_000 }, output: { topics: [rewording] } }; };
  assert.equal(await check(db.database, round({ runs: { "1": "run1" } }), reviewer), "again");
  assert.equal(calls.length, 1, "one call for every definition that failed");
  assert.equal(calls[0]!.system, SIGNAL_LISTENING_REWRITE_SYSTEM_V1);
  const payload = JSON.parse(calls[0]!.payload) as { topics: Array<{ key: string; posts_asked: number; posts_accepted: number; accepted: unknown[]; rejected: unknown[] }> };
  assert.deepEqual(payload.topics.map(topic => [topic.key, topic.posts_asked, topic.posts_accepted, topic.accepted.length, topic.rejected.length]), [["after_work", 60, 2, 2, rule.shown]],
    "refill stood on 40 of 60 and is not rewritten");
  const [rewrite] = stored(db.sent, "'{definitions,rewrite}'");
  assert.deepEqual([(JSON.parse(rewrite![1] as string) as { topics: string[]; cost_micro_usd: number }).topics, db.plans.length], [["after_work"], 0]);
  // The attempt is marked and its reserve charged before the provider is called; the storing settles it to what it cost.
  const spent = (sent: Array<{ sql: string; params: unknown[] }>) => sent.filter(item => item.sql.includes("UPDATE signal_listening_cycles SET spent_micro_usd")).map(item => item.params[1]);
  const cost = (JSON.parse(rewrite![1] as string) as { cost_micro_usd: number; attempt: number }).cost_micro_usd;
  assert.deepEqual(spent(db.sent), [rule.rewrite_reserve_micro_usd, cost - rule.rewrite_reserve_micro_usd]);
  assert.ok(cost > 0 && cost < rule.rewrite_reserve_micro_usd);
  const order = db.sent.map(item => item.sql);
  assert.ok(order.findIndex(sql => sql.includes("'{definitions,rewrite_attempts}'")) < order.findIndex(sql => sql.includes("'{definitions,rewrite}',$2")), "the attempt is stored first");
  // A rewrite that fails never fails the loop: the definition stays as it failed, and the call costs what it used.
  const broken = store(firstAnswers);
  const failing: ListeningReviewerV1 = async () => { throw new ListeningReviewErrorV1("listening_review_truncated", { input_tokens: 20_000, output_tokens: 16_000 }); };
  assert.equal(await check(broken.database, round({ runs: { "1": "run1" } }), failing), "again");
  assert.equal((JSON.parse(stored(broken.sent, "'{definitions,rewrite}'")[0]![1] as string) as { error: string }).error, "listening_review_truncated");
});

test("a rewritten definition is asked again over other posts of the group, and those alone decide it", async () => {
  const rewrite = { model: "claude-sonnet-4-6", cost_micro_usd: 90_000, output: { topics: [rewording] }, topics: ["after_work"] };
  const db = store(firstAnswers);
  assert.equal(await check(db.database, round({ runs: { "1": "run1" }, rewrite })), "waiting");
  const [plan] = db.plans;
  // The rewritten definition over A (to report) and B (to decide); the one that stood, over B (to report).
  assert.deepEqual([plan!.pass, plan!.asks.map(ask => [ask.topic_key, ask.roots.length, /Rewritten/u.test(ask.wording.definition)])], [2, [["after_work", 120, true], ["refill", 60, false]]]);
  assert.deepEqual([plan!.asks[0]!.roots[60], plan!.asks[0]!.roots.at(-1)], [uuid("a", 68), uuid("a", 127)], "sample B follows sample A and shares nothing with it");
  // Both passes are done: the decision is stored, and then read back.
  const done = store(firstAnswers);
  assert.equal(await check(done.database, round({ runs: { "1": "run1", "2": "run2" }, rewrite })), "again");
  const result = JSON.parse(stored(done.sent, "'{definitions,result}'")[0]![1] as string) as { checks: Array<Record<string, any>>; reworded: Record<string, unknown>; min_approval: number };
  assert.deepEqual(result.checks.map(item => [item.topic_key, item.verdict, item.a_before?.approved ?? null, item.a_after?.approved ?? null, item.b?.approved ?? null, item.rewritten]), [
    ["after_work", "passed_rewritten", 2, 58, 33, true], ["refill", "passed", 40, null, 20, false], ["tiny", "too_small_to_validate", null, null, null, false]]);
  assert.deepEqual([Object.keys(result.reworded), result.min_approval], [["after_work"], 0.5]);
  const read = await check(store(firstAnswers).database, round({ runs: { "1": "run1", "2": "run2" }, rewrite, result }));
  assert.ok(typeof read === "object");
  if (typeof read !== "object") return;
  // The review is applied with the rewritten wording and without the topic that could not be checked.
  const built = apply(read.output);
  assert.deepEqual(built.catalog.map(topic => [topic.topic_key, topic.localization.en.definition]), [["after_work", "Rewritten: a drink at the end of the day."], ["price", "About price."],
    ["refill", "Written for refill."]]);
  assert.deepEqual([[...read.uncreated], [...read.written_for]], [[["tiny", "too_small_to_validate"]], [["tiny", ["orphans_3"]]]]);
  // A review that names no destination for the group, only the topic that lists it, ends the same way: the destination
  // the dropped topic implied is recovered from the check's own record.
  const implied = apply({ ...(read.output as Record<string, unknown>), orphan_groups: reviewed.orphan_groups.filter(item => item.key !== "orphans_3") });
  assert.deepEqual(implied.dispositions!.groups.find(item => item.group_key === "orphans_3")!.reason, "missing");
  assert.deepEqual(markSignalListeningUncreatedGroupsV1(implied.dispositions, read.uncreated, read.written_for)!.groups.filter(item => item.group_key === "orphans_3")
    .map(item => [item.topic_key, item.applied, item.reason]), [["tiny", false, "too_small_to_validate"]]);
  // Its group has no destination: it goes neither to noise nor outside, and its posts stay orphans.
  assert.deepEqual(markSignalListeningUncreatedGroupsV1(built.dispositions, read.uncreated)!.groups.map(item => [item.group_key, item.disposition, item.applied, item.reason ?? null]),
    [["orphans_1", "new", true, null], ["orphans_2", "new", true, null], ["orphans_3", "new", false, "too_small_to_validate"]]);
});

test("a rewrite that only fits the posts it saw creates no topic, and neither does a definition nobody could ask about", async () => {
  const rewrite = { model: "claude-sonnet-4-6", cost_micro_usd: 90_000, output: { topics: [rewording] }, topics: ["after_work"] };
  // The rewritten definition is accepted on 58 of sample A, which it saw, and on 12 of sample B.
  const fitted = store((definition, sample) => definition.includes("Rewritten") ? (sample === "a" ? 58 : 12) : firstAnswers(definition, sample));
  assert.equal(await check(fitted.database, round({ runs: { "1": "run1", "2": "run2" }, rewrite })), "again");
  const result = JSON.parse(stored(fitted.sent, "'{definitions,result}'")[0]![1] as string) as { checks: Array<Record<string, any>> };
  assert.deepEqual(result.checks.filter(item => item.topic_key === "after_work").map(item => [item.verdict, item.a_after.approved, item.b.approved]), [["undescribable", 58, 12]]);
  const read = await check(store(firstAnswers).database, round({ runs: { "1": "run1", "2": "run2" }, rewrite, result }));
  if (typeof read !== "object") return assert.fail("the stored decision is read back");
  assert.deepEqual([...read.uncreated].sort(), [["after_work", "undescribable"], ["tiny", "too_small_to_validate"]]);
  assert.equal(apply(read.output).catalog.some(topic => topic.topic_key === "after_work"), false);
  // Without room for the pass nothing is asked, nothing is paid, and no topic is created on the review's word alone.
  const poor = store(() => -1);
  assert.equal(await check(poor.database, round(), noReviewer, rule.pass_cap_micro_usd), "again");
  assert.equal(poor.plans.length, 0);
  const unasked = JSON.parse(stored(poor.sent, "'{definitions,result}'")[0]![1] as string) as { checks: Array<{ topic_key: string; verdict: string }> };
  assert.deepEqual(unasked.checks.map(item => [item.topic_key, item.verdict]), [["after_work", "not_answered"], ["refill", "not_answered"], ["tiny", "too_small_to_validate"]]);
});

test("a loop stored before the rule, and a review that creates nothing, check nothing", async () => {
  const { definition_check: _rule, ...older } = policy, db = store(firstAnswers);
  const plain = await checkListeningDefinitionsV1({ database: db.database, cycle: { ...cycle, policy: older } as unknown as SignalListeningCycleV1, round: round(), groups, output: reviewed, apply,
    reviewer: noReviewer, remaining_micro_usd: 5_000_000 });
  assert.deepEqual([typeof plain === "object" && plain.output === reviewed, typeof plain === "object" && plain.receipt, db.sent.length], [true, null, 0]);
  const kept = { ...reviewed, changed: [], orphan_groups: [] }, quiet = store(firstAnswers);
  const nothing = await checkListeningDefinitionsV1({ database: quiet.database, cycle, round: round(), groups, output: kept, apply, reviewer: noReviewer, remaining_micro_usd: 5_000_000 });
  assert.deepEqual([typeof nothing === "object" && [...nothing.uncreated], quiet.plans.length, quiet.sent.some(item => item.sql.startsWith("UPDATE"))], [[], 0, false]);
});

/** The same review, which also redefines `price`, a topic of the map. */
const redefining = { ...reviewed, kept: [], changed: [...reviewed.changed, { key: "price", action: "redefine", source_topic_keys: ["price"], orphan_group_keys: [], domain: "category", theme_key: "water",
  original_language: "en", original: { name: "price", definition: "Only what it costs." }, en: { name: "price", definition: "Only what it costs." }, es: { name: "precio", definition: "Sólo lo que cuesta." } }] };
const checkRedefining = (database: never, review: ReturnType<typeof round>) =>
  checkListeningDefinitionsV1({ database, cycle, round: review, groups, output: redefining, apply, reviewer: noReviewer, remaining_micro_usd: 5_000_000 });

test("a redefinition is asked over members the topic already confirmed, in the same pass, and is applied only if it keeps enough of them", async () => {
  const db = store(firstAnswers);
  assert.equal(await checkRedefining(db.database, round()), "waiting");
  // One pass: the new topics over sample A of their groups, and the redefined topic over sixty of its own members.
  assert.deepEqual(db.plans[0]!.asks.map(ask => [ask.topic_key, ask.roots.length, ask.wording.definition]),
    [["after_work", 60, "Written for after_work."], ["refill", 60, "Written for refill."], ["price", 60, "Only what it costs."]]);
  assert.equal(db.plans[0]!.asks[2]!.roots[0], uuid("d", 0));
  const sample = db.sent.find(item => item.sql.includes("ranked AS"))!;
  assert.match(sample.sql, /WHERE position>\$6::int AND position<=\$6::int\+\$7::int/u, "after the examples the review read");
  assert.deepEqual(sample.params.slice(4), [["price"], policy.examples_per_stratum, rule.sample]);
  // It keeps 40 of 60: applied. The decision is stored with what it lost and where that went.
  const rewrite = { model: "claude-sonnet-4-6", cost_micro_usd: 90_000, output: { topics: [rewording] }, topics: ["after_work"] };
  const kept = store(firstAnswers);
  assert.equal(await checkRedefining(kept.database, round({ runs: { "1": "run1", "2": "run2" }, rewrite })), "again");
  const applied = JSON.parse(stored(kept.sent, "'{definitions,result}'")[0]![1] as string) as { redefinitions: Array<Record<string, any>> };
  assert.deepEqual(applied.redefinitions, [{ topic_key: "price", members: 300, sample: 60, kept: { asked: 60, approved: 40, rate: 40 / 60 }, lost: 20, lost_with_another_topic: 20, verdict: "applied" }]);
  const read = await checkRedefining(store(firstAnswers).database, round({ runs: { "1": "run1", "2": "run2" }, rewrite, result: applied }));
  if (typeof read !== "object") return assert.fail("the stored decision is read back");
  assert.equal(apply(read.output).catalog.find(topic => topic.topic_key === "price")!.localization.en.definition, "Only what it costs.");
  // It keeps 7 of 60: the topic keeps the wording its members answered, and nothing rewrites it.
  const emptied = store(firstAnswers, undefined, { price: 60, kept: 7 });
  assert.equal(await checkRedefining(emptied.database, round({ runs: { "1": "run1", "2": "run2" }, rewrite })), "again");
  const refused = JSON.parse(stored(emptied.sent, "'{definitions,result}'")[0]![1] as string) as { redefinitions: Array<Record<string, any>> };
  assert.deepEqual(refused.redefinitions.map(item => [item.verdict, item.kept.approved, item.lost, item.lost_with_another_topic]), [["kept_previous", 7, 53, 30]]);
  const back = await checkRedefining(store(firstAnswers).database, round({ runs: { "1": "run1", "2": "run2" }, rewrite, result: refused }));
  if (typeof back !== "object") return assert.fail("the stored decision is read back");
  const built = apply(back.output);
  assert.equal(built.catalog.find(topic => topic.topic_key === "price")!.localization.en.definition, "About price.");
  assert.ok(built.catalog.some(topic => topic.topic_key === "after_work"), "the new topics of the same review are decided on their own");
  // With too few members to tell, the new wording is not asked and not applied.
  const few = store(firstAnswers, undefined, { price: 12, kept: 12 });
  assert.equal(await checkRedefining(few.database, round()), "waiting");
  assert.deepEqual(few.plans[0]!.asks.map(ask => ask.topic_key), ["after_work", "refill"]);
  const small = store(firstAnswers, undefined, { price: 12, kept: 12 });
  assert.equal(await checkRedefining(small.database, round({ runs: { "1": "run1", "2": "run2" }, rewrite })), "again");
  assert.deepEqual((JSON.parse(stored(small.sent, "'{definitions,result}'")[0]![1] as string) as { redefinitions: Array<Record<string, any>> }).redefinitions.map(item => [item.verdict, item.sample]),
    [["too_small_to_validate", 12]]);
});

test("a pass charged in this step ends the step, so what is spent next is checked against what the cycle really has left", async () => {
  // The first pass has just finished and nobody charged it yet: settling it charges the cycle, and the step ends there.
  const settling = store(firstAnswers, undefined, undefined, []), calls: unknown[] = [];
  const reviewer: ListeningReviewerV1 = async request => { calls.push(request); return { model: "claude-sonnet-4-6", usage: { input_tokens: 1, output_tokens: 1 }, output: { topics: [rewording] } }; };
  assert.equal(await check(settling.database, round({ runs: { "1": "run1" } }), reviewer), "again");
  assert.ok(settling.sent.some(item => item.sql.includes("UPDATE signal_listening_cycles SET spent_micro_usd")), "charged to the cycle");
  assert.deepEqual([calls.length, settling.plans.length, stored(settling.sent, "'{definitions,rewrite}'").length], [0, 0, 0], "no rewrite and no second pass on the budget of before");
  // The same for the second pass: nothing is decided in the step that charges it.
  const rewrite = { model: "claude-sonnet-4-6", cost_micro_usd: 90_000, output: { topics: [rewording] }, topics: ["after_work"] };
  const second = store(firstAnswers, undefined, undefined, ["1"]);
  assert.equal(await check(second.database, round({ runs: { "1": "run1", "2": "run2" }, rewrite })), "again");
  assert.equal(stored(second.sent, "'{definitions,result}'").length, 0);
  // Entered again with what is left: too little for a rewrite, so the definition stays as it failed and no call is made.
  const short = store(firstAnswers);
  assert.equal(await check(short.database, round({ runs: { "1": "run1" } }), reviewer, rule.rewrite_reserve_micro_usd), "again");
  assert.equal(calls.length, 0);
  const unpaid = JSON.parse(stored(short.sent, "'{definitions,rewrite}'")[0]![1] as string) as { error: string; topics: string[]; cost_micro_usd: number };
  assert.equal(unpaid.error, "listening_rewrite_no_budget");
  // And with too little for the second pass as well: the definition that stood on sample A still creates its topic,
  // since sample B would only have been reported; the one that failed is undescribable and says no rewrite was tried.
  const last = store(firstAnswers);
  assert.equal(await check(last.database, round({ runs: { "1": "run1" }, rewrite: unpaid }), reviewer, rule.pass_cap_micro_usd), "again");
  assert.equal(last.plans.length, 0, "no second pass is asked for");
  const decided = JSON.parse(stored(last.sent, "'{definitions,result}'")[0]![1] as string) as { checks: Array<Record<string, any>>; rewrite_error: string };
  assert.deepEqual(decided.checks.map(item => [item.topic_key, item.verdict, item.rewrite_failed ?? false, item.b]),
    [["after_work", "undescribable", true, null], ["refill", "passed", false, null], ["tiny", "too_small_to_validate", false, null]]);
  assert.equal(decided.rewrite_error, "listening_rewrite_no_budget");
});

test("a rewrite call marks its attempt and charges its reserve before the provider is called, so a restart pays nothing outside the cap", async () => {
  const spent = (sent: Array<{ sql: string; params: unknown[] }>) => sent.filter(item => item.sql.includes("UPDATE signal_listening_cycles SET spent_micro_usd")).map(item => item.params[1]);
  const reserve = rule.rewrite_reserve_micro_usd;
  // The worker stops while the provider answers: nothing is stored after the call, but the attempt and its reserve are.
  const stopped = store(firstAnswers);
  let seen: Array<{ sql: string }> = [];
  const dying: ListeningReviewerV1 = async () => { seen = [...stopped.sent]; throw new Error("the worker stopped here"); };
  // (A thrown error that is not the provider's own is stored as a failed call; a stopped worker stores nothing. What
  // matters here is what was already written when the provider was called.)
  await check(stopped.database, round({ runs: { "1": "run1" } }), dying);
  assert.ok(seen.some(item => item.sql.includes("'{definitions,rewrite_attempts}'")), "the attempt was stored before the call");
  assert.deepEqual(spent(seen as never), [reserve], "and its reserve charged");
  assert.equal(seen.some(item => item.sql.includes("'{definitions,rewrite}',$2")), false);
  // Entered again after the stop: one attempt began and stored no answer. The call is made once more, on what is left,
  // and its record says what stays charged for the one that was lost.
  const again = store(firstAnswers, undefined, undefined, undefined, 1), calls: unknown[] = [];
  const reviewer: ListeningReviewerV1 = async request => { calls.push(request); return { model: "claude-sonnet-4-6", usage: { input_tokens: 20_000, output_tokens: 2_000 }, output: { topics: [rewording] } }; };
  assert.equal(await check(again.database, round({ runs: { "1": "run1" }, rewrite_attempts: 1 }), reviewer), "again");
  const second = JSON.parse(stored(again.sent, "'{definitions,rewrite}',$2")[0]![1] as string) as { attempt: number; held_micro_usd: number; cost_micro_usd: number };
  assert.deepEqual([calls.length, second.attempt, second.held_micro_usd], [1, 2, reserve]);
  assert.deepEqual(spent(again.sent), [reserve, second.cost_micro_usd - reserve], "the lost call keeps its reserve; this one is settled to its cost");
  // With too little left after the lost call, no other is made.
  const short = store(firstAnswers, undefined, undefined, undefined, 1);
  assert.equal(await check(short.database, round({ runs: { "1": "run1" }, rewrite_attempts: 1 }), noReviewer, reserve), "again");
  assert.deepEqual([JSON.parse(stored(short.sent, "'{definitions,rewrite}',$2")[0]![1] as string), spent(short.sent)],
    [{ cost_micro_usd: 0, error: "listening_rewrite_no_budget", topics: ["after_work"], held_micro_usd: reserve }, []], "no new debit or usage event for an attempt that never started");
  // Two calls began and neither stored an answer: no third is made, nothing more is charged, and the definition stays
  // as it failed, saying that no rewrite of it could be used.
  const lost = store(firstAnswers, undefined, undefined, undefined, 2);
  assert.equal(await check(lost.database, round({ runs: { "1": "run1" }, rewrite_attempts: 2 }), noReviewer), "again");
  const interrupted = JSON.parse(stored(lost.sent, "'{definitions,rewrite}',$2")[0]![1] as string) as Record<string, unknown>;
  assert.deepEqual([interrupted, spent(lost.sent)], [{ cost_micro_usd: 0, error: "listening_rewrite_interrupted", topics: ["after_work"], held_micro_usd: 2 * reserve }, []], "no new debit or usage event after exhausting both attempts");
  const decided = store(firstAnswers);
  assert.equal(await check(decided.database, round({ runs: { "1": "run1", "2": "run2" }, rewrite_attempts: 2, rewrite: interrupted })), "again");
  const result = JSON.parse(stored(decided.sent, "'{definitions,result}'")[0]![1] as string) as { checks: Array<Record<string, unknown>>; rewrite_error: string; rewrite_held_micro_usd: number };
  assert.deepEqual([result.checks.find(item => item.topic_key === "after_work")!.verdict, result.checks.find(item => item.topic_key === "after_work")!.rewrite_failed, result.rewrite_error, result.rewrite_held_micro_usd],
    ["undescribable", true, "listening_rewrite_interrupted", 2 * reserve]);
});

test("the redefinition of a topic under the floor is applied although it keeps few of its members, and the review lists every topic under the floor", async () => {
  const rewrite = { model: "claude-sonnet-4-6", cost_micro_usd: 90_000, output: { topics: [rewording] }, topics: ["after_work"] };
  // What the rounds of the loop read: both halves of the control of price, thirty posts, clearly under the floor.
  const low = (topic_key: string) => ({ topic_key, kind: "placed", members: 300, placed: 40, sample: { judged: 15, yes: 9, partial: 0 }, control: { judged: 15, yes: 5, partial: 0 },
    control_more: { judged: 15, yes: 5, partial: 0 }, sample_yes_rate: 0.6, control_yes_rate: 1 / 3, kept: false, reason: "below_floor", under_floor: { judged: 30, yes: 10, p_value: 0.0001 } });
  const readings = [{ round_no: 1, catalog, purity_topics: [low("price")] }];
  // The new wording keeps 15 of 60 members: under six in ten, over a fifth.
  const kept = store(firstAnswers, undefined, { price: 60, kept: 15 }, undefined, 0, readings);
  assert.equal(await checkRedefining(kept.database, round({ runs: { "1": "run1", "2": "run2" }, rewrite })), "again");
  const result = JSON.parse(stored(kept.sent, "'{definitions,result}'")[0]![1] as string) as { redefinitions: Array<Record<string, any>>; under_floor: Array<Record<string, any>> };
  assert.deepEqual(result.redefinitions.map(item => [item.topic_key, item.verdict, item.under_floor, item.kept.approved, item.lost]), [["price", "applied_under_floor", true, 15, 45]]);
  assert.deepEqual(result.under_floor, [{ topic_key: "price", measured_in_round: 1, judged: 30, yes: 10, p_value: 0.0001, redefinition: "applied_under_floor" }]);
  assert.deepEqual(kept.sent.find(item => item.sql.startsWith("SELECT round_no,catalog,evidence#>"))!.params, ["c1", 1], "the rounds of this loop up to the one under review");
  // Read back, the review is applied with the new wording.
  const read = await checkRedefining(store(firstAnswers, undefined, undefined, undefined, 0, readings).database, round({ runs: { "1": "run1", "2": "run2" }, rewrite, result }));
  if (typeof read !== "object") return assert.fail("the stored decision is read back");
  assert.equal(apply(read.output).catalog.find(topic => topic.topic_key === "price")!.localization.en.definition, "Only what it costs.");
  // It keeps 7 of 60: it would empty the topic. The wording stays, and the topic is listed as under the floor.
  const emptied = store(firstAnswers, undefined, { price: 60, kept: 7 }, undefined, 0, readings);
  assert.equal(await checkRedefining(emptied.database, round({ runs: { "1": "run1", "2": "run2" }, rewrite })), "again");
  const refused = JSON.parse(stored(emptied.sent, "'{definitions,result}'")[0]![1] as string) as { redefinitions: Array<Record<string, any>>; under_floor: Array<Record<string, any>> };
  assert.deepEqual([refused.redefinitions.map(item => [item.verdict, item.under_floor]), refused.under_floor.map(item => [item.topic_key, item.redefinition])], [[["kept_previous", true]], [["price", "kept_previous"]]]);
  // A review that redefines nothing and creates nothing still says which topics are under the floor, without asking anything.
  const unchanged = { themes: reviewed.themes, kept: [{ key: "price", domain: "category", theme_key: "water" }], changed: [], orphan_groups: [] };
  const quiet = store(firstAnswers, undefined, undefined, undefined, 0, readings);
  const listed = await checkListeningDefinitionsV1({ database: quiet.database, cycle, round: round(), groups, output: unchanged, apply, reviewer: noReviewer, remaining_micro_usd: 5_000_000 });
  if (typeof listed !== "object") return assert.fail("nothing to wait for");
  assert.deepEqual([(listed.receipt as { under_floor: Array<Record<string, any>> }).under_floor.map(item => [item.topic_key, item.redefinition]), quiet.plans.length], [[["price", "none"]], 0]);
  // With every control reading well, the same redefinition is held to six in ten and the receipt lists nothing.
  const fine = store(firstAnswers, undefined, { price: 60, kept: 15 });
  assert.equal(await checkRedefining(fine.database, round({ runs: { "1": "run1", "2": "run2" }, rewrite })), "again");
  const usual = JSON.parse(stored(fine.sent, "'{definitions,result}'")[0]![1] as string) as { redefinitions: Array<Record<string, any>>; under_floor?: unknown };
  assert.deepEqual([usual.redefinitions.map(item => [item.verdict, item.under_floor ?? false]), "under_floor" in usual], [[["kept_previous", false]], false]);
});
