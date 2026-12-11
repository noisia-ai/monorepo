import test from "node:test";
import assert from "node:assert/strict";
import Anthropic from "@anthropic-ai/sdk";
import type { SignalListeningCycleV1, SignalListeningRoundV1 } from "@noisia/db";
import { signalListeningBaseConfigurationV1, signalListeningReviewCostMicroUsdV1, signalListeningReviewPromptV1, signalListeningUnderFloorTopicsV1,
  SIGNAL_LISTENING_CYCLE_POLICY_V1 } from "@noisia/query-engine";
import { createSonnetListeningReviewerV1, ListeningReviewErrorV1, placeListeningOrphansV1, signalListeningCycleErrorCodeV1, signalListeningCycleErrorDetailV1,
  signalListeningCycleWaitsForConnectionV1,
  startSignalListeningCycleDrainerV1,
  stepSignalListeningCycleV1, type ListeningReviewerV1 } from "./signal-listening-cycle-job";

type Sent = { model: string; max_tokens: number; system: string; thinking: unknown; output_config: { format: { type: string; schema: unknown } };
  messages: Array<{ role: string; content: string }> };
function fakeClient(message: { stop_reason: string; content: Array<{ type: string; text?: string }>; usage?: unknown; model?: string }) {
  const sent: Sent[] = [];
  const client = { messages: { stream(body: Sent) { sent.push(body); return { finalMessage: async () => ({ usage: { input_tokens: 10, output_tokens: 5 },
    model: "claude-sonnet-4-6", ...message }) }; } } };
  return { sent, reviewer: createSonnetListeningReviewerV1({ apiKey: "synthetic-test-key", client: client as never }) };
}

test("the review is one streamed Sonnet 4.6 request constrained to the review schema", async () => {
  const { sent, reviewer } = fakeClient({ stop_reason: "end_turn", content: [{ type: "thinking" }, { type: "text", text: '{"themes":[],' }, { type: "text", text: '"topics":[]}' }] });
  const answer = await reviewer({ system: "rules", payload: '{"topics":[]}' });
  assert.deepEqual(answer.output, { themes: [], topics: [] });
  assert.deepEqual(answer.usage, { input_tokens: 10, output_tokens: 5 });
  assert.equal(sent.length, 1);
  assert.equal(sent[0]!.model, "claude-sonnet-4-6", "product calls use Sonnet 4.6");
  assert.equal(sent[0]!.system, "rules");
  assert.deepEqual(sent[0]!.messages, [{ role: "user", content: '{"topics":[]}' }]);
  assert.equal(sent[0]!.output_config.format.type, "json_schema");
  assert.deepEqual(sent[0]!.thinking, { type: "disabled" }, "the whole output limit is left to the map");
});

test("a refusal, a truncated answer or broken JSON is an error, never a partial map", async () => {
  await assert.rejects(fakeClient({ stop_reason: "refusal", content: [] }).reviewer({ system: "", payload: "{}" }), /listening_review_refused/);
  await assert.rejects(fakeClient({ stop_reason: "max_tokens", content: [{ type: "text", text: '{"themes":[' }] }).reviewer({ system: "", payload: "{}" }),
    (error: unknown) => error instanceof ListeningReviewErrorV1 && error.code === "listening_review_truncated" && error.usage?.output_tokens === 5,
    "a truncated review keeps its usage so it can still be charged");
  await assert.rejects(fakeClient({ stop_reason: "end_turn", content: [{ type: "text", text: "not json" }] }).reviewer({ system: "", payload: "{}" }), /listening_review_output_invalid/);
});

test("the same model judges purity samples with their own schema and a short answer", async () => {
  const { sent, reviewer } = fakeClient({ stop_reason: "end_turn", content: [{ type: "text", text: '{"verdicts":[]}' }] });
  await reviewer({ system: "judge", payload: "{}", schema: { type: "object" }, max_tokens: 8000 });
  assert.deepEqual([sent[0]!.model, sent[0]!.max_tokens, sent[0]!.output_config.format.schema], ["claude-sonnet-4-6", 8000, { type: "object" }]);
  await reviewer({ system: "rules", payload: "{}" });
  assert.equal(sent[1]!.max_tokens, 64_000, "the map review keeps its own limit and schema");
  assert.deepEqual((sent[1]!.output_config.format.schema as { required: string[] }).required, ["themes", "changed", "kept"], "a loop without orphan destinations is asked as before");
  await reviewer({ ...signalListeningReviewPromptV1(SIGNAL_LISTENING_CYCLE_POLICY_V1), payload: "{}" });
  assert.deepEqual((sent[2]!.output_config.format.schema as { required: string[] }).required, ["themes", "orphan_groups", "changed", "kept"]);
});

// ---------- placing orphans: what is paid, when it is charged, and what stays

const policy = SIGNAL_LISTENING_CYCLE_POLICY_V1;
const cycle = { id: "c1", workspace_id: "w1", base_map_id: "m1", configuration_id: "cfg", lexicon_revision: 1, policy, lease_token: "t1" } as unknown as SignalListeningCycleV1;
const worded = (topic_key: string) => ({ topic_key, localization: { original_language: "en", original: { name: topic_key, definition: `About ${topic_key}.` },
  en: { name: topic_key, definition: `About ${topic_key}.` }, es: { name: topic_key, definition: `Sobre ${topic_key}.` } }, domain: "category" as const, theme_key: null,
  origin: "agent" as const, human_locked: false, source_topic_keys: [], orphan_group_keys: [] });
const catalog = [worded("price"), worded("bitter")];
/** The same map after a review that created `fresh` from an orphan group. */
const withFresh = [...catalog, { ...worded("fresh"), orphan_group_keys: ["orphans_1"] }];
const root = (name: string) => `00000000-0000-4000-8000-${Buffer.from(name).toString("hex").padStart(12, "0").slice(-12)}`, sha = (name: string) => Buffer.from(name.padEnd(32, "_")).toString("hex");
const orphans = { price: ["a1", "a2", "a3"], bitter: ["b1", "b2"] } as Record<string, string[]>;
const members = { price: ["m1", "m2", "m3"], bitter: ["n1", "n2", "n3"] } as Record<string, string[]>;

function placementDatabase(options: { already_decided?: number; out_of_attempts?: boolean;
  /** Every orphan answers that none of its topics fits: the round places nothing. */ none?: boolean;
  /** The round also holds `fresh`, a topic the last review created, with members of its own. */ fresh?: boolean;
  /** What the earlier rounds of the loop recorded: their map and how purity decided each batch. */ earlier?: unknown[];
  /** The members a topic confirmed on its own, when the test needs more of them than the three it has by default. */ members_of?: Record<string, string[]> } = {}) {
  const sent: Array<{ sql: string; params: unknown[] }> = [];
  const configuration = signalListeningBaseConfigurationV1({ category: "sparkling water", lexicon_terms: ["seltzer"], candidate_language: "en", defined_topics: [] });
  const names = [...orphans.price!, ...orphans.bitter!];
  let pages = 0;
  const route = (sql: string, params: unknown[]): unknown[] => {
    if (sql.startsWith("SELECT id FROM signal_listening_rounds")) return [{ id: "prev" }];
    if (sql.startsWith("SELECT round_no,catalog,evidence#>'{purity,topics}' purity_topics FROM signal_listening_rounds")) return options.earlier ?? [];
    if (sql.startsWith("SELECT configuration FROM")) return [{ configuration }];
    if (sql.startsWith("SELECT topic_key,question_id::text FROM signal_listening_round_topics")) return [{ topic_key: "price", question_id: "11" }, { topic_key: "bitter", question_id: "12" },
      ...(options.fresh ? [{ topic_key: "fresh", question_id: "13" }] : [])];
    if (sql.startsWith("SELECT catalog FROM signal_listening_rounds")) return [{ catalog: options.fresh ? withFresh : catalog }];
    if (sql.includes("FROM signal_mass_labeling_items item WHERE")) return pages++ ? [] : names.map((name, index) => ({ ordinal: index + 1, root_id: root(name), input_digest: `sha256:${sha(name)}` }));
    if (sql.includes("signal_mass_labeling_category_matches")) return (params[2] as string[]).map(root_id => ({ root_id }));
    if (sql.includes("FROM signal_listening_round_topics topic JOIN signal_listening_answers")) return names.flatMap(name => ["price", "bitter"].map(topic_key => ({
      round_id: (params[3] as string[])[0], root_id: root(name), topic_key, input_sha: sha(name), probability: topic_key === "price" ? 0.6 : 0.4, ok: false })));
    if (sql.startsWith("SELECT id::text,question_digest FROM signal_listening_questions")) return (params[1] as string[]).map(question_digest => ({ id: "500", question_digest }));
    if (sql.includes("choice,encode(input_sha,'hex') input_sha FROM signal_listening_answers")) return names.map(name => ({ root_id: root(name), question_id: "500",
      choice: options.none ? "none" : name.startsWith("a") ? "price" : "bitter", input_sha: sha(name) }));
    if (sql.startsWith("WITH wanted AS")) return (params[2] as string[]).flatMap(topic_key => (topic_key === "fresh" ? ["f1", "f2", "f3"] : options.members_of?.[topic_key] ?? members[topic_key] ?? []).map(name => ({ topic_key,
      members: topic_key === "price" ? 100 : topic_key === "fresh" ? 40 : 50, root_id: root(name), text: `member ${name}` })));
    if (sql.startsWith("SELECT root_id::text root_id,left(text,$4::int) text")) return (params[2] as string[]).map(root_id => ({ root_id, text: `placed ${root_id}` }));
    if (sql.includes("purity_attempts") && sql.includes("RETURNING")) return options.out_of_attempts ? [] : [{ attempts: 1 }];
    if (sql.startsWith("SELECT 1 FROM signal_listening_cycles")) return [{ ok: 1 }];
    return [];
  };
  const query = async (sql: string, params: unknown[] = []) => { const flat = sql.replace(/\s+/gu, " ").trim(); sent.push({ sql: flat, params });
    const rows = route(flat, params);
    // A post the loop had already decided on for that topic is not written again.
    if (flat.startsWith("INSERT INTO signal_listening_answer_overrides")) return { rows, rowCount: (params[2] as unknown[]).length - (options.already_decided ?? 0) };
    return { rows, rowCount: rows.length || 1 }; };
  return { sent, database: { query, connect: async () => ({ query, release: () => undefined }) } as never };
}
const isBegin = (sql: string) => sql.startsWith("UPDATE signal_listening_rounds") && sql.includes("jsonb_build_object('purity_attempts'");
const isStored = (sql: string) => sql.startsWith("UPDATE signal_listening_rounds") && sql.includes("jsonb_build_object('purity_answers'");
const isCharge = (sql: string) => sql.startsWith("UPDATE signal_listening_cycles SET spent_micro_usd");
const reserve = policy.purity!.call_reserve_micro_usd;
const round = (review: Record<string, unknown> | null = null) => ({ id: "r2", cycle_id: "c1", workspace_id: "w1", round_no: 2, step: "asked", catalog, themes: [],
  evidence: null, orphan_groups: null, review, run_id: "run" }) as unknown as SignalListeningRoundV1;
const previous = { ...round(), id: "prev", round_no: 1 } as unknown as SignalListeningRoundV1;
/** A judge that says yes to members and to posts placed in price, and no to posts placed in bitter and to everything in `fresh`. */
function judge() {
  const calls: Array<{ system: string; payload: string }> = [];
  const reviewer: ListeningReviewerV1 = async request => {
    calls.push(request);
    const { posts } = JSON.parse(request.payload) as { posts: Array<{ id: string; topic: string; text: string }> };
    return { model: "claude-sonnet-4-6", usage: { input_tokens: 10_000, output_tokens: 1_000 },
      output: { verdicts: posts.map(post => ({ id: post.id, fit: post.topic === "fresh" || (post.text.startsWith("placed") && post.topic === "bitter") ? "no" : "yes" })) } };
  };
  return { calls, reviewer };
}

test("a placed batch stays only if its blind sample fits like the topic's members, and every paid answer is charged before it is used", async () => {
  const db = placementDatabase(), { calls, reviewer } = judge();
  const record = await placeListeningOrphansV1({ database: db.database, cycle, round: round(), previous, reviewer, budget_micro_usd: 5_000_000 });
  assert.equal(calls.length, 1, "one call holds both topics");
  assert.doesNotMatch(calls[0]!.payload, /"side"|control|sample/u, "the judge is not told which posts were placed");
  assert.deepEqual(record!.placement.topics, [{ topic_key: "bitter", placed: 2, kept: false, reason: "below_floor" }, { topic_key: "price", placed: 3, kept: true, reason: "fits_like_control" }]);
  assert.deepEqual(record!.placement.closed_by_purity, [], "no earlier round dropped a batch: every topic takes placements, and the receipt says so");
  assert.deepEqual([record!.placement.kept, record!.placement.dropped, record!.purity!.calls, record!.purity!.cost_micro_usd], [3, 2, 1, signalListeningReviewCostMicroUsdV1({ input_tokens: 10_000, output_tokens: 1_000 })]);
  assert.equal(record!.purity!.map_purity_before, 1);
  const at = (test: (sql: string) => boolean) => db.sent.findIndex(item => test(item.sql));
  const begun = at(isBegin), stored = at(isStored), written = at(sql => sql.startsWith("INSERT INTO signal_listening_answer_overrides"));
  const charges = db.sent.flatMap((item, index) => isCharge(item.sql) ? [{ index, amount: item.params[1] as number }] : []);
  // The reserve is charged with the attempt, before the call; the answer is stored and its charge settled to its cost before it is used.
  assert.deepEqual(charges.map(charge => charge.amount), [reserve, signalListeningReviewCostMicroUsdV1({ input_tokens: 10_000, output_tokens: 1_000 }) - reserve]);
  assert.ok(begun > 0 && begun < charges[0]!.index && charges[0]!.index < stored && stored < charges[1]!.index && charges[1]!.index < written,
    "reserved, then stored and settled, then used");
  assert.deepEqual(db.sent[written]!.params.slice(2, 5), [[11, 11, 11], [root("a1"), root("a2"), root("a3")], [500, 500, 500]], "only the batch that stays is written");
  assert.deepEqual(db.sent[at(sql => sql.startsWith("DELETE FROM signal_listening_answer_overrides"))]!.params.slice(1, 3), [[12, 12], [root("b1"), root("b2")]]);
  // Placing never touches what the classifier answered: it only adds decisions of the loop.
  assert.equal(db.sent.some(item => /^(INSERT|UPDATE|DELETE) \w* ?signal_listening_answers\b/u.test(item.sql)), false);
});

test("after a restart a stored answer is reused, a finished step is read back, and a call the budget cannot cover is not made", async () => {
  const first = placementDatabase(), { reviewer } = judge();
  await placeListeningOrphansV1({ database: first.database, cycle, round: round(), previous, reviewer, budget_micro_usd: 5_000_000 });
  const record = first.sent.find(item => isStored(item.sql))!;
  const answers = { [record.params[1] as string]: JSON.parse(record.params[2] as string) };
  // The answer was stored but the step did not finish: the same batch is found and nothing is paid again.
  const again = placementDatabase(), second = judge();
  const replayed = await placeListeningOrphansV1({ database: again.database, cycle, round: round({ purity_answers: answers }), previous, reviewer: second.reviewer, budget_micro_usd: 5_000_000 });
  assert.equal(second.calls.length, 0);
  assert.equal(again.sent.some(item => isCharge(item.sql) || isBegin(item.sql)), false);
  assert.equal(replayed!.placement.kept, 3);
  // The step finished: its record is returned as it was, without reading or writing anything.
  const done = placementDatabase();
  assert.deepEqual(await placeListeningOrphansV1({ database: done.database, cycle, round: round({ placement: replayed }), previous, reviewer: second.reviewer, budget_micro_usd: 0 }), replayed);
  assert.equal(done.sent.length, 0);
  // Without room for a call nothing is judged, so nothing placed stays.
  const poor = placementDatabase(), third = judge();
  const unjudged = await placeListeningOrphansV1({ database: poor.database, cycle, round: round(), previous, reviewer: third.reviewer, budget_micro_usd: reserve - 1 });
  assert.equal(third.calls.length, 0);
  assert.deepEqual([unjudged!.placement.kept, unjudged!.placement.dropped, unjudged!.placement.topics.map(topic => topic.reason)], [0, 5, ["not_judged", "not_judged"]]);
  // The receipt says apart what no judge read, so a round short of budget is not taken for one that rejected its batches.
  assert.deepEqual(unjudged!.placement.not_judged, { topics: 2, placed: 5 });
  assert.deepEqual(replayed!.placement.not_judged, { topics: 0, placed: 0 });
  assert.equal(poor.sent.some(item => item.sql.startsWith("INSERT INTO signal_listening_answer_overrides")), false);
});

test("a billed answer that cannot be read is charged once and leaves its batch unjudged; a cycle without the purity rule keeps every placement", async () => {
  const db = placementDatabase();
  const failing: ListeningReviewerV1 = async () => { throw new ListeningReviewErrorV1("listening_review_truncated", { input_tokens: 10_000, output_tokens: 8_000 }); };
  const record = await placeListeningOrphansV1({ database: db.database, cycle, round: round(), previous, reviewer: failing, budget_micro_usd: 5_000_000 });
  assert.deepEqual([record!.purity!.failed_calls, record!.placement.kept], [1, 0]);
  const charged = db.sent.filter(item => isCharge(item.sql)).map(item => item.params[1] as number);
  assert.equal(charged.reduce((sum, amount) => sum + amount, 0), signalListeningReviewCostMicroUsdV1({ input_tokens: 10_000, output_tokens: 8_000 }),
    "the reserve is settled to what the unusable answer used");
  const { purity: _purity, ...unchecked } = policy;
  const plain = placementDatabase(), none = judge();
  const kept = await placeListeningOrphansV1({ database: plain.database, cycle: { ...cycle, policy: unchecked }, round: round(), previous, reviewer: none.reviewer, budget_micro_usd: 0 });
  assert.deepEqual([none.calls.length, kept!.placement.kept, kept!.purity], [0, 5, undefined]);
});

test("a call that never answers (overloaded) does not stop the loop: its batch is not judged and its attempt stays charged at the reserve", async () => {
  const db = placementDatabase();
  const overloaded: ListeningReviewerV1 = async () => { throw Object.assign(new Error("overloaded_error"), { status: 529 }); };
  const record = await placeListeningOrphansV1({ database: db.database, cycle, round: round(), previous, reviewer: overloaded, budget_micro_usd: 5_000_000 });
  assert.deepEqual([record!.purity!.calls, record!.purity!.failed_calls, record!.purity!.cost_micro_usd], [1, 1, reserve]);
  assert.deepEqual([record!.placement.kept, record!.placement.topics.map(topic => topic.reason)], [0, ["not_judged", "not_judged"]]);
  const stored = JSON.parse(db.sent.find(item => isStored(item.sql))!.params[2] as string) as Record<string, unknown>;
  assert.deepEqual([stored.outcome_unknown, stored.error, stored.cost_micro_usd], [true, "listening_purity_call_failed", reserve]);
  assert.deepEqual(db.sent.filter(item => isCharge(item.sql)).map(item => item.params[1]), [reserve, 0], "charged before the call, and nothing given back");
  assert.equal(db.sent.some(item => item.sql.startsWith("INSERT INTO signal_listening_answer_overrides")), false);
  // The step is recorded as done, so the loop goes on to measure the round instead of asking again.
  assert.ok(db.sent.some(item => item.sql.startsWith("UPDATE signal_listening_rounds") && item.sql.includes("jsonb_build_object('placement'")));
});

test("placements are counted as written: a post the loop had already decided on for that topic keeps that decision", async () => {
  const db = placementDatabase({ already_decided: 1 }), { reviewer } = judge();
  const record = await placeListeningOrphansV1({ database: db.database, cycle, round: round(), previous, reviewer, budget_micro_usd: 5_000_000 });
  assert.deepEqual([record!.placement.kept, (record!.placement as { already_decided?: number }).already_decided], [2, 1]);
});

test("a batch out of attempts, or a budget below the reserve, is neither called nor charged", async () => {
  const db = placementDatabase(), { calls, reviewer } = judge();
  const record = await placeListeningOrphansV1({ database: db.database, cycle, round: round(), previous, reviewer, budget_micro_usd: reserve - 1 });
  assert.equal(calls.length, 0);
  assert.equal(db.sent.some(item => isBegin(item.sql) || isCharge(item.sql)), false);
  assert.equal(record!.placement.kept, 0);
  const spent = placementDatabase({ out_of_attempts: true }), again = judge();
  const unjudged = await placeListeningOrphansV1({ database: spent.database, cycle, round: round(), previous, reviewer: again.reviewer, budget_micro_usd: 5_000_000 });
  assert.equal(again.calls.length, 0);
  assert.equal(spent.sent.some(item => isCharge(item.sql)), false, "the attempt that was refused is not charged");
  assert.deepEqual(unjudged!.placement.topics.map(topic => topic.reason), ["not_judged", "not_judged"]);
});

test("a closing pass after an unchanged review is opened only if the balance left after paying that review still covers it", async () => {
  const configuration = signalListeningBaseConfigurationV1({ category: "sparkling water", lexicon_terms: ["seltzer"], candidate_language: "en", defined_topics: [] });
  const evidence = { round: 2, roots: 1000, category_roots: 500, orphan_roots: 200, orphan_rate: 0.4, twin_roots: 0, twin_root_rate: 0, topics: [], twins: [] };
  // A review that leaves the map as it is: same topics, no orphan group to place.
  const unchanged = { themes: [{ key: "water", name_original: "Water", name_en: "Water", name_es: "Agua" }],
    kept: catalog.map(topic => ({ key: topic.topic_key, domain: "category", theme_key: "water" })), changed: [], orphan_groups: [] };
  const usage = { input_tokens: 100_000, output_tokens: 53_334 }, cost = signalListeningReviewCostMicroUsdV1(usage);
  async function step(cap_micro_usd: number) {
    const sent: string[] = [];
    const cycleRow = { ...cycle, cap_micro_usd, spent_micro_usd: 0 };
    const regrouped = { ...round(), round_no: 2, step: "regrouped", evidence, orphan_groups: [] };
    const route = (sql: string): unknown[] => {
      if (sql.includes("FROM signal_listening_cycles WHERE id=$1") && !sql.startsWith("SELECT 1")) return [cycleRow];
      if (sql.includes("FROM signal_listening_rounds WHERE cycle_id=$1")) return [regrouped];
      if (sql.startsWith("SELECT configuration FROM")) return [{ configuration }];
      if (sql.startsWith("SELECT 1 FROM signal_listening_cycles")) return [{ ok: 1 }];
      if (sql.includes("RETURNING (review->>'attempts')::int attempts")) return [{ attempts: 1 }];
      return [];
    };
    const query = async (text: string) => { const sql = text.replace(/\s+/gu, " ").trim(); sent.push(sql); const rows = route(sql); return { rows, rowCount: rows.length || 1 }; };
    const reviewer: ListeningReviewerV1 = async () => ({ model: "claude-sonnet-4-6", usage, output: unchanged });
    const result = await stepSignalListeningCycleV1({ database: { query, connect: async () => ({ query, release: () => undefined }) } as never, cycle: cycleRow as never, reviewer });
    return { result, sent };
  }
  // Before the review there is room for the review and the pass; after paying it, not for the pass: the loop closes.
  const purity = policy.purity!.round_reserve_micro_usd;
  const short = await step(cost + 50_000 + purity - 1);
  assert.ok(cost + 50_000 + purity - 1 >= 1_500_000, "the review itself is affordable");
  assert.equal(short.result, "done");
  assert.ok(short.sent.some(sql => sql.startsWith("UPDATE signal_listening_rounds SET review=$2::jsonb") && sql.includes("step='reviewed'")), "the review is saved");
  assert.equal(short.sent.some(sql => sql.startsWith("INSERT INTO signal_listening_rounds")), false, "no settling round is opened");
});

// ---------- a new topic is judged before it is published, also when the round places nothing

const freshRound = (review: Record<string, unknown> | null = null) => ({ ...round(review), catalog: withFresh }) as unknown as SignalListeningRoundV1;
const withdrawn = (sent: Array<{ sql: string; params: unknown[] }>) => sent.find(item => item.sql.startsWith("DELETE FROM signal_listening_round_topics"))?.params[1];

test("a round that places nothing still judges the topics the last review created, and takes out the one under the floor before it is measured", async () => {
  const db = placementDatabase({ none: true, fresh: true }), { calls, reviewer } = judge();
  const record = await placeListeningOrphansV1({ database: db.database, cycle, round: freshRound(), previous, reviewer, budget_micro_usd: 5_000_000 });
  assert.deepEqual([record!.placement.chose_topic, record!.placement.chose_none, record!.placement.kept, record!.placement.topics], [0, 5, 0, []]);
  assert.equal(calls.length, 1, "the new topic is judged on its own members although nothing was placed");
  assert.deepEqual(JSON.parse(calls[0]!.payload).topics.map((topic: { key: string }) => topic.key), ["fresh"]);
  assert.deepEqual(record!.purity!.topics.map(topic => [topic.topic_key, topic.kind, topic.reason, topic.withdrawn ?? false, topic.sample]),
    [["fresh", "new", "new_below_floor", true, { judged: 3, yes: 0, partial: 0 }]]);
  assert.deepEqual([withdrawn(db.sent), record!.placement.withdrawn], [["fresh"], ["fresh"]]);
  // The catalog of the round is written without it: no read of the round, nor the published map, counts it.
  const saved = db.sent.find(item => item.sql.startsWith("UPDATE signal_listening_rounds SET catalog="))!;
  assert.deepEqual(JSON.parse(saved.params[1] as string).map((topic: { topic_key: string }) => topic.topic_key), ["price", "bitter"]);
});

test("a new topic nobody could judge is not published: without budget for its call, or in a round with no room to judge at all, it leaves", async () => {
  // The budget of the round does not cover one call: nothing is judged, the batches are dropped unread and the new topic leaves.
  const poor = placementDatabase({ fresh: true }), first = judge();
  const unread = await placeListeningOrphansV1({ database: poor.database, cycle, round: freshRound(), previous, reviewer: first.reviewer, budget_micro_usd: reserve - 1 });
  assert.equal(first.calls.length, 0);
  assert.deepEqual(unread!.purity!.topics.filter(topic => topic.withdrawn).map(topic => [topic.topic_key, topic.reason]), [["fresh", "new_not_judged"]]);
  assert.deepEqual([withdrawn(poor.sent), unread!.placement.not_judged], [["fresh"], { topics: 2, placed: 5 }]);
  // The pass of the round ran without placing, because the budget had no room for the purity sample: no orphan was asked,
  // nothing can be judged, and the topic the review created leaves without a call.
  const off = placementDatabase({ fresh: true }), second = judge();
  const closed = await placeListeningOrphansV1({ database: off.database, cycle, round: freshRound({ placement_off: "no_room_for_purity" }), previous, reviewer: second.reviewer, budget_micro_usd: 0 });
  assert.equal(second.calls.length, 0);
  assert.deepEqual(closed!.purity!.topics.map(topic => [topic.topic_key, topic.reason, topic.withdrawn ?? false]), [["fresh", "new_not_judged", true]]);
  assert.deepEqual([withdrawn(off.sent), closed!.placement.withdrawn, closed!.placement.kept], [["fresh"], ["fresh"], 0]);
  assert.equal(off.sent.some(item => isCharge(item.sql) || isBegin(item.sql)), false, "nothing is paid");
  // A round like that with no new topic does nothing, as before; so does a loop without the rule.
  assert.equal(await placeListeningOrphansV1({ database: placementDatabase().database, cycle, round: round({ placement_off: "no_room_for_purity" }), previous, reviewer: second.reviewer, budget_micro_usd: 0 }), null);
  const older = { ...cycle, policy: { ...policy, purity: { ...policy.purity!, withdraw_unjudged_new: undefined } } } as unknown as SignalListeningCycleV1;
  assert.equal(await placeListeningOrphansV1({ database: placementDatabase({ fresh: true }).database, cycle: older, round: freshRound({ placement_off: "no_room_for_purity" }), previous,
    reviewer: second.reviewer, budget_micro_usd: 0 }), null);
});

test("a topic that lost its batch for purity is not placed in or judged again in the loop, and the receipt names it", async () => {
  // Round 2 dropped the batch of bitter: none of its placed posts fit.
  const dropped = { topic_key: "bitter", kind: "placed", members: 50, placed: 2, sample: { judged: 2, yes: 0, partial: 0 }, control: { judged: 3, yes: 3, partial: 0 },
    sample_yes_rate: 0, control_yes_rate: 1, kept: false, reason: "below_floor" };
  const third = (review: Record<string, unknown> | null = null) => ({ ...round(review), id: "r3", round_no: 3 }) as unknown as SignalListeningRoundV1;
  const db = placementDatabase({ earlier: [{ round_no: 1, catalog, purity_topics: null }, { round_no: 2, catalog, purity_topics: [dropped] }] }), { calls, reviewer } = judge();
  const record = await placeListeningOrphansV1({ database: db.database, cycle, round: third(), previous: { ...previous, id: "r2", round_no: 2 } as never, reviewer, budget_micro_usd: 5_000_000 });
  assert.deepEqual(record!.placement.closed_by_purity, [{ topic_key: "bitter", rejected_in_round: 2 }]);
  // The posts that chose bitter are not placed: it was not among their options. Nothing of bitter reaches the judge.
  assert.deepEqual(record!.placement.topics, [{ topic_key: "price", placed: 3, kept: true, reason: "fits_like_control" }]);
  assert.deepEqual([record!.placement.chose_topic, record!.placement.kept, record!.placement.dropped, record!.purity!.topics.map(topic => topic.topic_key)], [3, 3, 0, ["price"]]);
  assert.equal(calls.length, 1);
  assert.equal((JSON.parse(calls[0]!.payload) as { posts: Array<{ topic: string }> }).posts.some(post => post.topic === "bitter"), false, "no post is paid for twice for the same answer");
  assert.deepEqual(db.sent.find(item => item.sql.startsWith("SELECT round_no,catalog,evidence#>"))!.params, ["c1", 3], "only the rounds before this one, of this loop");
  // The review after round 2 reworded bitter: it is asked with another definition now, so it takes placements and is judged again.
  const reworded = [catalog[0]!, { ...catalog[1]!, localization: { ...catalog[1]!.localization, en: { name: "bitter", definition: "As it read before." } } }];
  const open = placementDatabase({ earlier: [{ round_no: 2, catalog: reworded, purity_topics: [dropped] }] }), again = judge();
  const judged = await placeListeningOrphansV1({ database: open.database, cycle, round: third(), previous: { ...previous, id: "r2", round_no: 2 } as never, reviewer: again.reviewer, budget_micro_usd: 5_000_000 });
  assert.deepEqual([judged!.placement.closed_by_purity, judged!.placement.topics.map(topic => topic.topic_key)], [[], ["bitter", "price"]]);
  // A loop stored before the rules places in every topic, reads no earlier round, and its receipt keeps the shape it had.
  const { close_rejected: _rule, under_floor: _floor, ...purity } = policy.purity!;
  const older = placementDatabase({ earlier: [{ round_no: 2, catalog, purity_topics: [dropped] }] });
  const before = await placeListeningOrphansV1({ database: older.database, cycle: { ...cycle, policy: { ...policy, purity } } as never, round: third(), previous: { ...previous, id: "r2", round_no: 2 } as never,
    reviewer: judge().reviewer, budget_micro_usd: 5_000_000 });
  assert.deepEqual([before!.placement.topics.map(topic => topic.topic_key), "closed_by_purity" in before!.placement], [["bitter", "price"], false]);
  assert.equal(older.sent.some(item => item.sql.startsWith("SELECT round_no,catalog,evidence#>")), false);
});

test("a review is neither shown nor asked about a group that was already tested, and the round says so and keeps who was in it", async () => {
  const configuration = signalListeningBaseConfigurationV1({ category: "sparkling water", lexicon_terms: ["seltzer"], candidate_language: "en", defined_topics: [] });
  const evidence = { round: 2, roots: 1000, category_roots: 500, orphan_roots: 200, orphan_rate: 0.4, twin_roots: 0, twin_root_rate: 0, topics: [], twins: [] };
  const listed = (group_key: string, size: number, tested?: { shared: number; share: number }) => ({ group_key, roots: size, cohesion: 0.7, examples: [`a post of ${group_key}`], centroid: [0],
    members: Array.from({ length: size }, (_, index) => `${group_key}-${index}`), example_roots: [`${group_key}-0`], ...(tested ? { tested } : {}) });
  // Two groups: the first holds the posts a check already found undescribable; the second is new.
  const groups = [listed("orphans_1", 300, { shared: 270, share: 0.9 }), listed("orphans_2", 200)];
  const answer = { themes: [{ key: "water", name_original: "Water", name_en: "Water", name_es: "Agua" }],
    kept: catalog.map(topic => ({ key: topic.topic_key, domain: "category", theme_key: "water" })), changed: [], orphan_groups: [{ key: "orphans_2", disposition: "noise", topic_key: null }] };
  const sent: Array<{ sql: string; params: unknown[] }> = [], payloads: string[] = [];
  const cycleRow = { ...cycle, cap_micro_usd: 3_000_000, spent_micro_usd: 0 };
  const regrouped = { ...round(), round_no: 2, step: "regrouped", evidence, orphan_groups: groups };
  const route = (sql: string): unknown[] => {
    if (sql.includes("FROM signal_listening_cycles WHERE id=$1") && !sql.startsWith("SELECT 1")) return [cycleRow];
    if (sql.includes("FROM signal_listening_rounds WHERE cycle_id=$1")) return [regrouped];
    if (sql.startsWith("SELECT configuration FROM")) return [{ configuration }];
    if (sql.startsWith("SELECT 1 FROM signal_listening_cycles")) return [{ ok: 1 }];
    if (sql.includes("RETURNING (review->>'attempts')::int attempts")) return [{ attempts: 1 }];
    return [];
  };
  const query = async (text: string, params: unknown[] = []) => { const sql = text.replace(/\s+/gu, " ").trim(); sent.push({ sql, params }); const rows = route(sql); return { rows, rowCount: rows.length || 1 }; };
  const reviewer: ListeningReviewerV1 = async request => { payloads.push(request.payload); return { model: "claude-sonnet-4-6", usage: { input_tokens: 50_000, output_tokens: 5_000 }, output: answer }; };
  await stepSignalListeningCycleV1({ database: { query, connect: async () => ({ query, release: () => undefined }) } as never, cycle: cycleRow as never, reviewer });
  // The review reads one group, and is asked a destination for that one alone.
  assert.equal(payloads.length, 1);
  const shown = JSON.parse(payloads[0]!) as { orphan_groups: Array<{ group_key?: string; key?: string }> };
  assert.deepEqual(shown.orphan_groups.map(group => group.group_key ?? group.key), ["orphans_2"]);
  assert.doesNotMatch(payloads[0]!, /a post of orphans_1/u, "not one example of the tested group is paid for again");
  // What the round stores: the tested group has no destination and says why; the review's coverage is over what it was shown.
  const saved = sent.find(item => item.sql.startsWith("UPDATE signal_listening_rounds SET review=$2::jsonb") && item.sql.includes("step='reviewed'"))!;
  const dispositions = (JSON.parse(saved.params[1] as string) as { dispositions: { groups: Array<Record<string, unknown>>; required: string[]; missing_required: string[] } }).dispositions;
  assert.deepEqual(dispositions.groups.map(group => [group.group_key, group.disposition, group.applied, group.reason ?? null]),
    [["orphans_2", "noise", true, null], ["orphans_1", null, false, "already_tested"]]);
  assert.deepEqual([dispositions.required, dispositions.missing_required], [["orphans_2"], []]);
  // Both groups were set aside, so the round keeps who was in each: the next round, and the next loop, compare with them.
  const trimmed = sent.find(item => item.sql.startsWith("UPDATE signal_listening_rounds SET orphan_groups=$2::jsonb"))!;
  assert.deepEqual((JSON.parse(trimmed.params[1] as string) as Array<{ group_key: string; members: string[]; tested?: unknown }>).map(group => [group.group_key, group.members.length, group.tested ?? null]),
    [["orphans_1", 300, { shared: 270, share: 0.9 }], ["orphans_2", 200, null]]);
});

test("a control that reads under the floor has its other half judged in the same round, and both halves say whether the topic is under it", async () => {
  // bitter has thirty members of its own; the judge finds that none of them fits it.
  const many = Array.from({ length: 30 }, (_, index) => `n${String(index + 1).padStart(2, "0")}`);
  const db = placementDatabase({ members_of: { bitter: many } }), calls: Array<{ payload: string }> = [];
  const reviewer: ListeningReviewerV1 = async request => { calls.push(request);
    const { posts } = JSON.parse(request.payload) as { posts: Array<{ id: string; topic: string; text: string }> };
    return { model: "claude-sonnet-4-6", usage: { input_tokens: 10_000, output_tokens: 1_000 }, output: { verdicts: posts.map(post => ({ id: post.id, fit: post.topic === "bitter" ? "no" : "yes" })) } }; };
  const record = await placeListeningOrphansV1({ database: db.database, cycle, round: round(), previous, reviewer, budget_micro_usd: 5_000_000 });
  assert.equal(calls.length, 2, "one more call, for the other half of the control of the topic that read low");
  const second = JSON.parse(calls[1]!.payload) as { topics: Array<{ key: string }>; posts: Array<{ topic: string; text: string }> };
  assert.deepEqual([second.topics.map(topic => topic.key), second.posts.length, second.posts.every(post => post.text.startsWith("member n"))], [["bitter"], 15, true]);
  // The posts of the second half are not the ones already read.
  const firstRead = new Set((JSON.parse(calls[0]!.payload) as { posts: Array<{ text: string }> }).posts.map(post => post.text));
  assert.equal(second.posts.some(post => firstRead.has(post.text)), false);
  const bitter = record!.purity!.topics.find(topic => topic.topic_key === "bitter")!, price = record!.purity!.topics.find(topic => topic.topic_key === "price")!;
  assert.deepEqual([bitter.control, bitter.control_more, bitter.under_floor?.judged, bitter.under_floor?.yes], [{ judged: 15, yes: 0, partial: 0 }, { judged: 15, yes: 0, partial: 0 }, 30, 0]);
  assert.ok(bitter.under_floor!.p_value < 0.0001);
  assert.deepEqual([price.control_more ?? null, price.under_floor ?? null], [null, null], "a control that reads well is not extended");
  // Both calls are paid like any other: reserved, stored, settled. And counted.
  const charges = db.sent.filter(item => isCharge(item.sql)).map(item => item.params[1]), cost = signalListeningReviewCostMicroUsdV1({ input_tokens: 10_000, output_tokens: 1_000 });
  assert.deepEqual([charges, record!.purity!.calls, record!.purity!.cost_micro_usd], [[reserve, cost - reserve, reserve, cost - reserve], 2, 2 * cost]);
  // Each stored answer carries what it judged: the post, the topic and the side behind every id.
  const stored = db.sent.filter(item => isStored(item.sql)).map(item => JSON.parse(item.params[2] as string) as { items: Array<{ id: string; root_id: string; topic_key: string; side: string }> });
  assert.deepEqual(stored.map(answer => [answer.items.length, [...new Set(answer.items.map(item => item.side))].sort()]), [[3 + 3 + 2 + 15, ["control", "sample"]], [15, ["control_more"]]]);
  assert.ok(stored[0]!.items.every(item => /^p\d+$/u.test(item.id) && item.root_id && item.topic_key));
  // Without room for the extra call the first reading stands, and nothing is said about the floor.
  const short = placementDatabase({ members_of: { bitter: many } }), again: unknown[] = [];
  const tight = await placeListeningOrphansV1({ database: short.database, cycle, round: round(), previous, budget_micro_usd: reserve + 10,
    reviewer: async request => { again.push(request); return reviewer(request); } });
  assert.equal(again.length, 1);
  assert.deepEqual([tight!.purity!.topics.find(topic => topic.topic_key === "bitter")!.control_more ?? null, tight!.purity!.topics.find(topic => topic.topic_key === "bitter")!.under_floor ?? null], [null, null]);
});

test("a control read very differently from the round before, on the same posts and wording, is marked and decides nothing", async () => {
  const many = Array.from({ length: 15 }, (_, index) => `m${String(index + 1).padStart(2, "0")}`);
  // The round before read the fifteen members of price and found that all of them fit.
  const before = { ...previous, review: { purity_answers: { purity_before: { cost_micro_usd: 1, output: { verdicts: many.map((_, index) => ({ id: `p${index + 1}`, fit: "yes" })) },
    items: many.map((name, index) => ({ id: `p${index + 1}`, topic_key: "price", root_id: root(name), side: "control" })) } } } } as unknown as SignalListeningRoundV1;
  // Now the judge accepts nine of the same fifteen.
  const reviewer: ListeningReviewerV1 = async request => { const { posts } = JSON.parse(request.payload) as { posts: Array<{ id: string; topic: string; text: string }> };
    return { model: "claude-sonnet-4-6", usage: { input_tokens: 10_000, output_tokens: 1_000 },
      output: { verdicts: posts.map(post => ({ id: post.id, fit: post.topic === "price" && /member m(1[0-5])$/u.test(post.text) ? "partial" : "yes" })) } }; };
  const db = placementDatabase({ members_of: { price: many } });
  const record = await placeListeningOrphansV1({ database: db.database, cycle, round: round(), previous: before, reviewer, budget_micro_usd: 5_000_000 });
  const price = record!.purity!.topics.find(topic => topic.topic_key === "price")!;
  assert.deepEqual(price.unstable_reading, { against_round: 1, shared: 15, yes_before: 15, yes_now: 9 });
  assert.deepEqual([price.kept, price.control_yes_rate, price.under_floor ?? null], [true, 0.6, null], "the batch is decided as always; fifteen posts do not put a topic under the floor");
  assert.equal(record!.purity!.topics.find(topic => topic.topic_key === "bitter")!.unstable_reading, undefined);
  // A topic asked with another wording than before is not compared: the reading changed because the question did.
  const reworded = { ...before, catalog: [{ ...catalog[0]!, localization: { ...catalog[0]!.localization, en: { name: "price", definition: "As it read before." } } }, catalog[1]!] } as unknown as SignalListeningRoundV1;
  const other = await placeListeningOrphansV1({ database: placementDatabase({ members_of: { price: many } }).database, cycle, round: round(), previous: reworded, reviewer, budget_micro_usd: 5_000_000 });
  assert.equal(other!.purity!.topics.find(topic => topic.topic_key === "price")!.unstable_reading, undefined);
});

test("a topic an earlier round found under the floor has both halves of its control read again, also when the first half reads well", async () => {
  const many = Array.from({ length: 30 }, (_, index) => `m${String(index + 1).padStart(2, "0")}`);
  // Round 2 found price clearly under the floor, on thirty posts. Now, in round 3, the judge finds that all its members fit.
  const marked = { topic_key: "price", kind: "placed", members: 100, placed: 3, sample: { judged: 3, yes: 3, partial: 0 }, control: { judged: 15, yes: 5, partial: 0 },
    control_more: { judged: 15, yes: 5, partial: 0 }, sample_yes_rate: 1, control_yes_rate: 1 / 3, kept: true, reason: "fits_like_control", under_floor: { judged: 30, yes: 10, p_value: 0.0001 } };
  const third = { ...round(), id: "r3", round_no: 3 } as unknown as SignalListeningRoundV1, before = { ...previous, id: "r2", round_no: 2 } as unknown as SignalListeningRoundV1;
  const db = placementDatabase({ members_of: { price: many }, earlier: [{ round_no: 2, catalog, purity_topics: [marked] }] }), { calls, reviewer } = judge();
  const record = await placeListeningOrphansV1({ database: db.database, cycle, round: third, previous: before, reviewer, budget_micro_usd: 5_000_000 });
  assert.equal(calls.length, 2, "the second half is read although the first read 15 of 15");
  const price = record!.purity!.topics.find(topic => topic.topic_key === "price")!;
  assert.deepEqual([price.control, price.control_more, price.under_floor ?? null], [{ judged: 15, yes: 15, partial: 0 }, { judged: 15, yes: 15, partial: 0 }, null]);
  // Thirty posts that fit: with this round on record the topic is no longer under the floor.
  assert.deepEqual(signalListeningUnderFloorTopicsV1({ catalog, language: "en", min_judged: policy.purity!.under_floor!.min_judged,
    rounds: [{ round_no: 2, catalog, purity_topics: [marked as never] }, { round_no: 3, catalog, purity_topics: record!.purity!.topics }] }), []);
  // A topic without the mark whose first half reads well is read once, as always.
  const plain = placementDatabase({ members_of: { price: many } }), once = judge();
  await placeListeningOrphansV1({ database: plain.database, cycle, round: third, previous: before, reviewer: once.reviewer, budget_micro_usd: 5_000_000 });
  assert.equal(once.calls.length, 1);
});

/** A worker that claims one loop and then meets `error` on the first read of its step. */
async function drainOnce(error: Error) {
  const sent: string[] = [], finished: unknown[][] = [];
  const database = { query: async (sql: string, params: unknown[] = []) => {
    const text = sql.replace(/\s+/gu, " ").trim(); sent.push(text);
    if (text.startsWith("UPDATE signal_listening_cycles SET status=$3")) finished.push(params);
    if (text.startsWith("SELECT to_regclass")) return { rows: [{ ready: true }], rowCount: 1 };
    if (text.startsWith("UPDATE signal_listening_cycles SET status='running'")) return { rows: [{ id: "c1", lease_token: "t1", policy: SIGNAL_LISTENING_CYCLE_POLICY_V1 }], rowCount: 1 };
    if (text.startsWith("SELECT") && text.includes("FROM signal_listening_cycles WHERE id=$1")) throw error;
    return { rows: [], rowCount: 1 };
  } };
  const warned: string[] = [], warn = console.warn;
  console.warn = (line: string) => { warned.push(line); };
  try {
    const drainer = startSignalListeningCycleDrainerV1({ database: database as never, env: { NOISIA_SIGNAL_LISTENING_ENABLED: "true" }, interval_ms: 3_600_000,
      reviewer: (async () => { throw new Error("not called"); }) as never });
    await drainer.close();
  } finally { console.warn = warn; }
  return { warned, code: finished.at(-1)?.[4] ?? null, released: sent.filter(sql => sql.startsWith("UPDATE signal_listening_cycles SET lease_token=NULL,lease_until=NULL,updated_at=now()")).length,
    finished: finished.length };
}

test("a loop that finds no free database connection is let go and taken again later; any other error still ends it", async () => {
  assert.equal(signalListeningCycleWaitsForConnectionV1(new Error("timeout exceeded when trying to connect")), true);
  assert.equal(signalListeningCycleWaitsForConnectionV1(new Error("listening_cycle_lease_lost")), false);
  assert.equal(signalListeningCycleWaitsForConnectionV1("timeout exceeded when trying to connect"), false);
  const waiting = await drainOnce(new Error("timeout exceeded when trying to connect"));
  assert.deepEqual({ released: waiting.released, finished: waiting.finished }, { released: 1, finished: 0 });
  assert.deepEqual(waiting.warned, ["[listening-cycle] c1 waits: no database connection"]);
  const broken = await drainOnce(new Error("Connection terminated unexpectedly"));
  assert.deepEqual({ released: broken.released, finished: broken.finished }, { released: 0, finished: 1 });
  assert.deepEqual(broken.warned, ["[listening-cycle] c1 failed: listening_cycle_database_unavailable (Error: Connection terminated unexpectedly)"]);
  assert.equal(broken.code, "listening_cycle_database_unavailable");
});

test("a loop that ends on an error of the database is kept with a code that says so", () => {
  const from = (message: string, code?: string) => signalListeningCycleErrorCodeV1(Object.assign(new Error(message), code ? { code } : {}));
  // What the loop raised itself keeps its own code.
  assert.equal(from("listening_cycle_lease_lost"), "listening_cycle_lease_lost");
  assert.equal(from("canceling statement due to statement timeout", "57014"), "listening_cycle_statement_timeout");
  for (const [message, code] of [["terminating connection due to administrator command", "57P01"], ["sorry, too many clients already", "53300"],
    ["connection failure", "08006"], ["read ECONNRESET", "ECONNRESET"], ["Connection terminated unexpectedly"], ["Connection terminated due to connection timeout"],
    ["Client has encountered a connection error and is not queryable"], ["MaxClientsInSessionMode: max clients reached - in Session mode max clients are limited to pool_size", "XX000"],
    ["timeout exceeded when trying to connect"]] as Array<[string, string?]>) {
    assert.equal(from(message, code), "listening_cycle_database_unavailable", message);
  }
  // Anything else, a failed constraint included, is still the general code.
  assert.equal(from("duplicate key value violates unique constraint", "23505"), "listening_cycle_failed");
  assert.equal(from("Cannot read properties of undefined"), "listening_cycle_failed");
  assert.equal(signalListeningCycleErrorCodeV1("listening_cycle_lease_lost"), "listening_cycle_failed");
});

const refused = (status: number, type: string, message: string) => Anthropic.APIError.generate(status, { type: "error", error: { type, message } }, undefined, new Headers());

test("a loop the model's provider refused is kept with the status it answered, and the log says what the provider said", async () => {
  for (const [status, type] of [[400, "invalid_request_error"], [401, "authentication_error"], [403, "permission_error"], [429, "rate_limit_error"], [529, "overloaded_error"]] as Array<[number, string]>) {
    assert.equal(signalListeningCycleErrorCodeV1(refused(status, type, "no")), `listening_review_http_${status}`);
  }
  // A request that never reached the provider has no status to name.
  assert.equal(signalListeningCycleErrorCodeV1(new Anthropic.APIConnectionError({ message: "Connection error." })), "listening_review_unreachable");
  // What the review raised itself keeps its own code.
  assert.equal(signalListeningCycleErrorCodeV1(new ListeningReviewErrorV1("listening_review_truncated")), "listening_review_truncated");
  const ended = await drainOnce(refused(401, "authentication_error", "invalid x-api-key"));
  assert.deepEqual({ released: ended.released, finished: ended.finished, code: ended.code }, { released: 0, finished: 1, code: "listening_review_http_401" });
  assert.equal(ended.warned.length, 1);
  assert.match(ended.warned[0]!, /^\[listening-cycle\] c1 failed: listening_review_http_401 \(AuthenticationError: 401 .*authentication_error.*invalid x-api-key/u);
});

test("the log names the cause of an error without repeating text the loop was working on", () => {
  assert.equal(signalListeningCycleErrorDetailV1(Object.assign(new Error("canceling statement due to statement timeout"), { code: "57014" })),
    "Error 57014: canceling statement due to statement timeout");
  assert.equal(signalListeningCycleErrorDetailV1(Object.assign(new Error("read ECONNRESET"), { code: "ECONNRESET" })), "Error ECONNRESET: read ECONNRESET");
  assert.equal(signalListeningCycleErrorDetailV1(new Error("timeout exceeded when trying to connect")), "Error: timeout exceeded when trying to connect");
  assert.equal(signalListeningCycleErrorDetailV1(new Error("listening_cycle_lease_lost")), "Error");
  // An error of the code itself may quote what it was reading: only its kind and where it was raised are logged.
  const quoted = signalListeningCycleErrorDetailV1(new SyntaxError('Unexpected token in "a mention somebody wrote about the brand"'));
  assert.match(quoted, /^SyntaxError .*signal-listening-cycle-job\.test\.ts:\d+$/u);
  assert.equal(quoted.includes("somebody"), false);
  assert.equal(quoted.includes("/"), false, "no folder of the machine");
  // A long answer of the provider is cut, on one line.
  const long = signalListeningCycleErrorDetailV1(refused(400, "invalid_request_error", `prompt is too long\n${"x".repeat(900)}`));
  assert.ok(long.length <= 300 && !long.includes("\n") && long.startsWith("BadRequestError: 400 "));
  assert.equal(signalListeningCycleErrorDetailV1("text"), "string");
});
