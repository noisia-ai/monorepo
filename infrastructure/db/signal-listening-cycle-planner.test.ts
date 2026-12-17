import test from "node:test";
import assert from "node:assert/strict";
import { SIGNAL_LISTENING_CYCLE_POLICY_V1, signalCategoryBaseV1, signalListeningBaseConfigurationV1, signalListeningPlacementQuestionV1, signalListeningTopicWordingV1 } from "@noisia/query-engine";
import {
  applySignalListeningPlacementsV1, beginSignalListeningPurityCallV1, fixSignalListeningCycleBaseV1, listSignalListeningOrphanRootsV1, measureSignalListeningRoundV1, recordSignalListeningPurityAnswerV1,
  requestSignalListeningRoundRunV1, scanSignalListeningPlacementsV1,
  SIGNAL_LISTENING_VALID_JOIN_SETTING_V1, type SignalListeningCycleV1,
} from "./signal-listening-cycle";

const cycle = { id: "c1", workspace_id: "w1", base_map_id: "m1", lexicon_revision: 1, policy: SIGNAL_LISTENING_CYCLE_POLICY_V1 } as unknown as SignalListeningCycleV1;
/** The base of a loop of a brand with no line on: the whole category, nothing left. */
const whole = signalCategoryBaseV1({ lines: { lines: {}, skipped: {}, activation_digest: null }, mentions: [] });

/** A database that records what it is sent, in order, and answers each read of `valid` with the given rows. */
function recorder(answer: (sql: string) => unknown[] = () => []) {
  const sent: string[] = [];
  let released = 0;
  const query = async (sql: string) => { sent.push(sql.replace(/\s+/gu, " ").trim()); return { rows: /^WITH valid/u.test(sql.trim()) ? answer(sql) : [], rowCount: 1 }; };
  return { sent, released: () => released, database: { query, connect: async () => ({ query, release: () => { released += 1; } }) } as never };
}
const reads = (sent: string[]) => sent.flatMap((sql, index) => sql.startsWith("WITH valid") ? [index] : []);

test("a measured round is kept through the connection it was read with: the pool is not asked for a second one", async () => {
  const sent: string[] = [];
  let held = 0, asked = 0;
  const answer = (sql: string) => sql.includes("placed_in_category") ? [{ base_roots: 2, orphan_roots: 1, without_category_topic_roots: 1, noise_orphans: 0 }]
    : sql.includes("category_roots") ? [{ roots: 4, category_roots: 2, orphan_roots: 1, orphan_roots_probable: 1 }] : [];
  const client = { query: async (sql: string) => { sent.push(sql.replace(/\s+/gu, " ").trim()); return { rows: /^WITH valid/u.test(sql.trim()) ? answer(sql) : [], rowCount: 1 }; },
    release: () => { held -= 1; } };
  // A worker whose other connections are all busy: whatever is asked of the pool while one is held never gets one.
  const database = { connect: async () => { held += 1; return client; },
    query: async () => { asked += 1; throw new Error("timeout exceeded when trying to connect"); } } as never;
  const evidence = await measureSignalListeningRoundV1(database, cycle, { id: "r1", round_no: 1 }, whole);
  assert.equal(evidence.category_roots, 2);
  const commit = sent.indexOf("COMMIT"), kept = sent.findIndex(sql => sql.startsWith("UPDATE signal_listening_rounds SET evidence=$2::jsonb,step='measured'"));
  assert.ok(commit > 0 && kept > commit, "after the read-only transaction ends, on the same connection");
  assert.equal(asked, 0);
  assert.equal(held, 0, "and the connection goes back to the pool");
});

test("a round is measured with nested loops discouraged, so the joins of the answers do not depend on a row estimate", async () => {
  const db = recorder(sql => sql.includes("placed_in_category") ? [{ base_roots: 2, orphan_roots: 1, without_category_topic_roots: 1, noise_orphans: 0 }] : sql.includes("category_roots") ? [{ roots: 4, category_roots: 2, orphan_roots: 1, orphan_roots_probable: 1 }] : []);
  const evidence = await measureSignalListeningRoundV1(db.database, cycle, { id: "r1", round_no: 1 }, whole);
  assert.equal(evidence.category_roots, 2);
  const setting = db.sent.indexOf(SIGNAL_LISTENING_VALID_JOIN_SETTING_V1), first = reads(db.sent)[0]!;
  assert.deepEqual(db.sent.slice(0, 2), ["BEGIN", "SET TRANSACTION READ ONLY"]);
  // The setting is local to the transaction every read of the round runs in, and comes before the first of them.
  assert.ok(setting > 1 && setting < first);
  assert.ok(reads(db.sent).length >= 4 && db.sent.indexOf("COMMIT") > reads(db.sent).at(-1)!);
  assert.equal(db.released(), 1);
});

test("the posts no topic accepted are listed in a transaction of their own with the same setting", async () => {
  const db = recorder(() => [{ root_id: "a" }, { root_id: "b" }]);
  assert.deepEqual(await listSignalListeningOrphanRootsV1(db.database, cycle, { id: "r1" }), ["a", "b"]);
  assert.deepEqual(db.sent.map(sql => sql.startsWith("WITH valid") ? "read" : sql), ["BEGIN", "SET TRANSACTION READ ONLY", SIGNAL_LISTENING_VALID_JOIN_SETTING_V1, "read", "COMMIT"]);
  assert.equal(db.released(), 1);
});

test("a read that fails rolls the transaction back and gives the connection back, so the setting never outlives it", async () => {
  const db = recorder(() => { throw new Error("canceling statement due to statement timeout"); });
  await assert.rejects(listSignalListeningOrphanRootsV1(db.database, cycle, { id: "r1" }), /statement timeout/u);
  assert.equal(db.sent.at(-1), "ROLLBACK");
  assert.equal(db.released(), 1);
});

// ---------- R19: the measures against the category, and placing the orphans

/** A database that answers each statement with what `route` gives for it, and records statements and parameters in order. */
function scripted(route: (sql: string, params: unknown[]) => unknown[]) {
  const sent: Array<{ sql: string; params: unknown[] }> = [];
  const query = async (sql: string, params: unknown[] = []) => {
    const flat = sql.replace(/\s+/gu, " ").trim(); sent.push({ sql: flat, params });
    const rows = route(flat, params); return { rows, rowCount: rows.length || 1 };
  };
  return { sent, database: { query, connect: async () => ({ query, release: () => undefined }) } as never };
}
const worded = (topic_key: string, domain: "category" | "adjacent" | "outside", extra: Record<string, unknown> = {}) => ({ topic_key,
  localization: { original_language: "en", original: { name: topic_key, definition: `About ${topic_key}.` }, en: { name: topic_key, definition: `About ${topic_key}.` },
    es: { name: topic_key, definition: `Sobre ${topic_key}.` } }, domain, theme_key: null, origin: "agent" as const, human_locked: false, source_topic_keys: [],
  orphan_group_keys: [], ...extra });

test("a round measured with its catalog reports coverage of the category, the posts without a category topic and the literal orphan rate", async () => {
  const db = scripted(sql => sql.includes("placed_in_category") ? [{ base_roots: 2, orphan_roots: 1, without_category_topic_roots: 1, noise_orphans: 0 }] : sql.includes("category_roots") && !sql.includes("in_figurative") ? [{ roots: 20, category_roots: 10, orphan_roots: 4, orphan_roots_probable: 3 }]
    : sql.includes("in_figurative") ? [{ category_topic_roots: 3, placed_roots: 5, figurative_roots: 2 }] : []);
  const catalog = [worded("price", "category"), worded("refills", "adjacent"), worded("nickname_use", "outside", { from_outside_disposition: true }), worded("games", "outside")];
  const evidence = await measureSignalListeningRoundV1(db.database, cycle, { id: "r1", round_no: 1, catalog: catalog as never }, whole);
  assert.deepEqual([evidence.orphan_rate, evidence.category_topic_coverage, evidence.without_category_topic_rate, evidence.literal_category_roots, evidence.literal_orphan_rate],
    [0.4, 0.3, 0.5, 8, 0.5], "the lexicon rate is kept as it was, the literal one leaves the figurative posts out of the category");
  const domains = db.sent.find(item => item.sql.includes("in_figurative"))!;
  // Only outside topics a review sent figurative use to are left out; other outside topics are not.
  assert.deepEqual(domains.params.slice(5), [["price"], ["refills"], ["nickname_use"]]);
  const setting = db.sent.findIndex(item => item.sql === SIGNAL_LISTENING_VALID_JOIN_SETTING_V1), commit = db.sent.findIndex(item => item.sql === "COMMIT");
  assert.ok(setting < db.sent.indexOf(domains) && db.sent.indexOf(domains) < commit, "inside the same read-only transaction, with nested loops discouraged");
  // Without the catalog a round is measured exactly as before.
  const plain = await measureSignalListeningRoundV1(scripted(sql => sql.includes("placed_in_category") ? [{ base_roots: 2, orphan_roots: 1, without_category_topic_roots: 1, noise_orphans: 0 }] : sql.includes("category_roots") ? [{ roots: 20, category_roots: 10, orphan_roots: 4, orphan_roots_probable: 3 }] : []).database,
    cycle, { id: "r1", round_no: 1 }, whole);
  assert.equal("literal_orphan_rate" in plain || "category_topic_coverage" in plain, false);
});

test("the orphans a round asked to place are read page by page and only a real choice on the same text is placed", async () => {
  const configuration = signalListeningBaseConfigurationV1({ category: "sparkling water", lexicon_terms: ["seltzer"], candidate_language: "en", defined_topics: [] });
  const catalog = [worded("price", "category"), worded("bitter", "category"), worded("ritual", "adjacent")];
  const sha = (letter: string) => letter.repeat(64), root = (letter: string) => `00000000-0000-4000-8000-${letter.repeat(12)}`;
  const items = ["a", "b", "c", "d", "e", "f", "g"].map((letter, index) => ({ ordinal: index + 1, root_id: root(letter), input_digest: `sha256:${sha(letter)}` }));
  const question = signalListeningPlacementQuestionV1(configuration.model, ["bitter", "price"].map(key => ({ topic_key: key, ...signalListeningTopicWordingV1(catalog.find(item => item.topic_key === key)! as never, "en") })));
  const before = (letter: string, topic_key: string, probability: number, ok = false) => ({ round_id: "prev", root_id: root(letter), topic_key, input_sha: sha(letter), probability, ok });
  const now = (letter: string, topic_key: string, ok = false) => ({ round_id: "r2", root_id: root(letter), topic_key, input_sha: sha(letter), probability: ok ? 0.9 : 0.3, ok });
  let pages = 0;
  const db = scripted((sql, params) => {
    if (sql.startsWith("SELECT id FROM signal_listening_rounds")) return [{ id: "prev" }];
    if (sql.startsWith("SELECT configuration FROM")) return [{ configuration }];
    if (sql.startsWith("SELECT topic_key,question_id::text FROM signal_listening_round_topics")) return [{ topic_key: "price", question_id: "11" }, { topic_key: "bitter", question_id: "12" }, { topic_key: "ritual", question_id: "13" }];
    if (sql.includes("FROM signal_mass_labeling_items item WHERE")) return pages++ ? [] : items;
    if (sql.includes("signal_mass_labeling_category_matches")) return (params[2] as string[]).filter(id => id !== root("e")).map(root_id => ({ root_id }));
    if (sql.includes("FROM signal_listening_round_topics topic JOIN signal_listening_answers")) return (params[3] as string[])[0] === "prev" ? [
      before("a", "price", 0.6), before("a", "bitter", 0.4), before("b", "price", 0.7), before("b", "bitter", 0.2), before("c", "price", 0.55), before("c", "bitter", 0.5),
      before("d", "price", 0.8), before("d", "bitter", 0.1), before("f", "price", 0.95, true), before("g", "price", 0.3), before("g", "bitter", 0.2)]
      : [now("a", "price"), now("a", "bitter"), now("b", "price"), now("c", "price"), now("d", "ritual", true)];
    if (sql.startsWith("SELECT id::text,question_digest FROM signal_listening_questions")) return (params[1] as string[]).map(question_digest => ({ id: "500", question_digest }));
    if (sql.includes("choice,encode(input_sha,'hex') input_sha FROM signal_listening_answers")) return [
      { root_id: root("a"), question_id: "500", choice: "price", input_sha: sha("a") }, { root_id: root("b"), question_id: "500", choice: "none", input_sha: sha("b") },
      { root_id: root("c"), question_id: "500", choice: "bitter", input_sha: sha("c") }, { root_id: root("d"), question_id: "500", choice: "price", input_sha: sha("d") }];
    return [];
  });
  let beats = 0;
  const scan = await scanSignalListeningPlacementsV1(db.database, cycle, { id: "r2", round_no: 2, catalog: catalog as never, review: null }, async () => { beats++; });
  assert.ok(scan);
  assert.deepEqual(scan.placements, [{ root_id: root("a"), topic_key: "price", question_id: 11, decided_by_question_id: 500, input_sha: sha("a") }]);
  // b chose none; c chose a topic it has no answer of its own for in this round; d took a topic by its own answer; e is not the category;
  // f held a topic before; g never reached the line.
  assert.deepEqual([scan.eligible, scan.chose_topic, scan.chose_none, scan.unanswered, scan.already_member], [4, 1, 1, 1, 1]);
  assert.deepEqual(db.sent.find(item => item.sql.startsWith("SELECT id::text,question_digest"))!.params[1], [question.question_digest],
    "the read uses the same question the pass asked: same topics, same wording, one question");
  assert.equal(beats, 1);
  assert.equal(db.sent.some(item => /^(INSERT|UPDATE|DELETE)/u.test(item.sql)), false, "reading the choices writes nothing");
  // A cycle that does not place, or the first round of a loop, has nothing to read.
  const { placement: _placement, ...older } = cycle.policy;
  assert.equal(await scanSignalListeningPlacementsV1(db.database, { ...cycle, policy: older }, { id: "r2", round_no: 2, catalog: catalog as never, review: null }), null);
  assert.equal(await scanSignalListeningPlacementsV1(db.database, cycle, { id: "r1", round_no: 1, catalog: catalog as never, review: null }), null);
  // Nor does a round whose budget left no room to judge what it places: it asked no one.
  assert.equal(await scanSignalListeningPlacementsV1(db.database, cycle, { id: "r2", round_no: 2, catalog: catalog as never, review: { placement_off: "no_room_for_purity" } }), null);
  // What the previous round held is read without the decisions of this round's pairs: a post both topics of a pair held there
  // is not an orphan of it, whatever this round's pair decided.
  const standing = db.sent.filter(item => item.sql.includes("FROM signal_listening_round_topics topic JOIN signal_listening_answers"));
  assert.ok(standing.every(item => /decided\.decided_by_question_id<>ALL\(\$6::bigint\[\]\)/u.test(item.sql)));
  assert.deepEqual(standing.find(item => (item.params[3] as string[])[0] === "prev")!.params[5], []);
  pages = 0;
  await scanSignalListeningPlacementsV1(db.database, cycle, { id: "r2", round_no: 2, catalog: catalog as never,
    review: { pairs: [{ left: "price", right: "bitter", question_id: 700 }, { left: "price", right: "ritual", question_id: 701 }] } });
  assert.deepEqual(db.sent.filter(item => item.sql.includes("FROM signal_listening_round_topics topic JOIN signal_listening_answers") && (item.params[3] as string[])[0] === "prev")
    .at(-1)!.params[5], [700, 701]);
});

test("placements that stay are written, a dropped batch is taken back, and the record closes the step, in one transaction", async () => {
  const placed = (root_id: string, topic_key: string) => ({ root_id, topic_key, question_id: topic_key === "price" ? 11 : 12, decided_by_question_id: 500, input_sha: "ab".repeat(32) });
  const db = scripted(sql => sql.startsWith("SELECT 1 FROM signal_listening_cycles") ? [{ "?column?": 1 }] : []);
  const applied = await applySignalListeningPlacementsV1(db.database, { id: "c1", workspace_id: "w1", lease_token: "t1" }, { id: "r2" },
    { kept: [placed("a", "price")], dropped: [placed("b", "bitter")], record: { placement: { kept: 1, dropped: 1 } } });
  assert.deepEqual([applied.record.placement.kept, applied.record.placement.already_decided, applied.catalog], [1, 0, null]);
  const steps = db.sent.map(item => item.sql.split(" ").slice(0, 2).join(" "));
  assert.deepEqual(steps, ["BEGIN", "SET LOCAL", "SELECT 1", "INSERT INTO", "DELETE FROM", "UPDATE signal_listening_rounds", "COMMIT"]);
  assert.match(db.sent[3]!.sql, /true,placed\.decided_by/u, "a placement says the post belongs to the chosen topic");
  assert.match(db.sent[3]!.sql, /ON CONFLICT\(cycle_id,question_id,root_id\) DO NOTHING/u, "a decision already made for the post is not overwritten");
  assert.match(db.sent[4]!.sql, /decided\.decided_by_question_id=dropped\.decided_by/u, "only the decisions of the placement are taken back");
  assert.deepEqual(db.sent[4]!.params, ["c1", [12], ["b"], [500]]);
  // Without the lease nothing is written.
  const lost = scripted(() => []);
  await assert.rejects(applySignalListeningPlacementsV1(lost.database, { id: "c1", workspace_id: "w1", lease_token: "t1" }, { id: "r2" }, { kept: [], dropped: [], record: { placement: {} } }),
    /listening_cycle_lease_lost/u);
  assert.equal(lost.sent.some(item => /^(INSERT|DELETE|UPDATE)/u.test(item.sql)), false);
});

test("a purity answer is stored and charged once, before it is used", async () => {
  let stored = 1;
  const db = scripted(sql => sql.startsWith("SELECT 1 FROM signal_listening_cycles") ? [{ ok: 1 }] : []);
  const original = db.database as { query: (sql: string, params?: unknown[]) => Promise<{ rows: unknown[]; rowCount: number }> };
  const query = original.query;
  original.query = async (sql, params) => { const result = await query(sql, params); return sql.includes("purity_answers") ? { ...result, rowCount: stored } : result; };
  const charge = async () => { await recordSignalListeningPurityAnswerV1({ query: original.query, connect: async () => ({ query: original.query, release: () => undefined }) } as never,
    { id: "c1", lease_token: "t1" }, { id: "r2" }, "purity_abc", { output: { verdicts: [] }, cost_micro_usd: 1200 }, 1200); };
  await charge();
  stored = 0; await charge();
  const charges = db.sent.filter(item => item.sql.includes("UPDATE signal_listening_cycles SET spent_micro_usd"));
  assert.equal(charges.length, 1, "a repeated record finds the answer stored and does not charge it again");
  assert.deepEqual(charges[0]!.params, ["c1", 1200, "purity:r2:purity_abc", null, null, 1200]);
  assert.match(db.sent.find(item => item.sql.includes("purity_answers"))!.sql, /NOT COALESCE\(review->'purity_answers','\{\}'::jsonb\) \? \$2::text/u);
});

// ---------- R19 review of H4

test("only the placements written are counted, and a new topic that failed its purity leaves the round unless a person edited it", async () => {
  const placed = (root_id: string) => ({ root_id, topic_key: "price", question_id: 11, decided_by_question_id: 500, input_sha: "ab".repeat(32) });
  const catalog = [worded("price", "category"), worded("general_talk", "category"), worded("renamed", "category"), worded("locked_one", "category", { human_locked: true })];
  const db = scripted(sql => sql.startsWith("SELECT 1 FROM signal_listening_cycles") ? [{ ok: 1 }]
    : sql.startsWith("INSERT INTO signal_listening_answer_overrides") ? [{}, {}]
    : sql.startsWith("SELECT catalog FROM signal_listening_rounds") ? [{ catalog }]
    : sql.startsWith("SELECT display_names") ? [{ display_names: {} }]
    : sql.includes("FROM signal_listening_human_edits") ? [{ topic_key: "renamed" }] : []);
  const applied = await applySignalListeningPlacementsV1(db.database, { id: "c1", workspace_id: "w1", lease_token: "t1" }, { id: "r3" },
    { kept: [placed("a"), placed("b"), placed("c")], dropped: [], withdraw: ["general_talk", "renamed", "locked_one", "general_talk"], record: { placement: { kept: 3 } } });
  // Three were kept, two were written: the third was already decided by the loop for that topic.
  assert.deepEqual([applied.record.placement.kept, applied.record.placement.already_decided], [2, 1]);
  assert.deepEqual([applied.record.placement.withdrawn, applied.record.placement.withdrawal_refused], [["general_talk"], ["locked_one", "renamed"]]);
  assert.deepEqual(applied.catalog!.map(topic => topic.topic_key), ["price", "renamed", "locked_one"]);
  const removed = db.sent.find(item => item.sql.startsWith("DELETE FROM signal_listening_round_topics"))!;
  assert.deepEqual(removed.params, ["r3", ["general_talk"]]);
  const steps = db.sent.map(item => item.sql.split(" ").slice(0, 3).join(" "));
  assert.ok(steps.indexOf("UPDATE signal_listening_rounds SET") < steps.lastIndexOf("COMMIT"));
  assert.equal(JSON.parse(db.sent.filter(item => item.sql.includes("jsonb_build_object('placement'")).at(-1)!.params[1] as string).placement.kept, 2);
});

test("a purity call charges its reserve when it begins and settles it to its cost; past its attempts it is not made", async () => {
  let attempts: number | null = 1;
  const db = scripted(sql => sql.startsWith("SELECT 1 FROM signal_listening_cycles") ? [{ ok: 1 }]
    : sql.includes("purity_attempts") && sql.startsWith("UPDATE") ? attempts === null ? [] : [{ attempts }] : []);
  const begin = () => beginSignalListeningPurityCallV1(db.database, { id: "c1", lease_token: "t1" }, { id: "r2" }, "purity_abc", { max_attempts: 2, reserve_micro_usd: 250_000 });
  assert.equal(await begin(), 1);
  const update = db.sent.find(item => item.sql.includes("purity_attempts"))!;
  assert.match(update.sql, /COALESCE\(\(review->'purity_attempts'->>\$2::text\)::int,0\)<\$3::int AND NOT COALESCE\(review->'purity_answers','\{\}'::jsonb\) \? \$2::text/u);
  assert.deepEqual(db.sent.filter(item => item.sql.includes("UPDATE signal_listening_cycles SET spent_micro_usd")).map(item => item.params), [["c1", 250_000]]);
  attempts = null;
  assert.equal(await begin(), null, "out of attempts, or already answered");
  assert.equal(db.sent.filter(item => item.sql.includes("UPDATE signal_listening_cycles SET spent_micro_usd")).length, 1, "and nothing more is charged");
  // The answer settles the reserve to what the call cost.
  await recordSignalListeningPurityAnswerV1(db.database, { id: "c1", lease_token: "t1" }, { id: "r2" }, "purity_abc", { cost_micro_usd: 1200 }, 1200, 250_000);
  assert.deepEqual(db.sent.filter(item => item.sql.includes("UPDATE signal_listening_cycles SET spent_micro_usd")).at(-1)!.params, ["c1", 1200 - 250_000, "purity:r2:purity_abc", null, 250_000, 1200]);
});

test("a round whose budget has no room to judge what it places asks no orphan to choose a topic", async () => {
  const db = scripted(sql => sql.startsWith("SELECT run_id") ? [{ run_id: null }] : []);
  await requestSignalListeningRoundRunV1(db.database, cycle, { id: "r2" }, 900_000, { place: false });
  const insert = db.sent.find(item => item.sql.startsWith("INSERT INTO signal_listening_runs"))!;
  assert.equal(JSON.parse(insert.params[2] as string).place, false);
  const mark = db.sent.find(item => item.sql.startsWith("UPDATE signal_listening_rounds SET run_id"))!;
  assert.match(mark.sql, /placement_off/u);
  assert.equal(mark.params[2], true);
  const plain = scripted(sql => sql.startsWith("SELECT run_id") ? [{ run_id: null }] : []);
  await requestSignalListeningRoundRunV1(plain.database, cycle, { id: "r2" }, 900_000);
  assert.equal("place" in JSON.parse(plain.sent.find(item => item.sql.startsWith("INSERT INTO signal_listening_runs"))!.params[2] as string), false);
  assert.equal(plain.sent.find(item => item.sql.startsWith("UPDATE signal_listening_rounds SET run_id"))!.params[2], false);
});

test("a topic an earlier round dropped for purity is left out of what a post is asked to choose among, by the pass and by the read alike", async () => {
  const configuration = signalListeningBaseConfigurationV1({ category: "sparkling water", lexicon_terms: ["seltzer"], candidate_language: "en", defined_topics: [] });
  const catalog = [worded("price", "category"), worded("bitter", "category"), worded("ritual", "adjacent")];
  const sha = (letter: string) => letter.repeat(64), root = (letter: string) => `00000000-0000-4000-8000-${letter.repeat(12)}`;
  const items = ["a", "c", "h"].map((letter, index) => ({ ordinal: index + 1, root_id: root(letter), input_digest: `sha256:${sha(letter)}` }));
  const question = (keys: string[]) => signalListeningPlacementQuestionV1(configuration.model, keys.map(key => ({ topic_key: key, ...signalListeningTopicWordingV1(catalog.find(item => item.topic_key === key)! as never, "en") })));
  const before = (letter: string, topic_key: string, probability: number) => ({ round_id: "prev", root_id: root(letter), topic_key, input_sha: sha(letter), probability, ok: false });
  const now = (letter: string, topic_key: string) => ({ round_id: "r3", root_id: root(letter), topic_key, input_sha: sha(letter), probability: 0.3, ok: false });
  const dropped = { topic_key: "price", kind: "placed", members: 100, placed: 40, sample: { judged: 15, yes: 6, partial: 0 }, control: { judged: 15, yes: 15, partial: 0 },
    sample_yes_rate: 0.4, control_yes_rate: 1, kept: false, reason: "below_floor" };
  const scripts = (earlier: unknown[]) => { let pages = 0; return scripted((sql, params) => {
    if (sql.startsWith("SELECT id FROM signal_listening_rounds")) return [{ id: "prev" }];
    if (sql.startsWith("SELECT configuration FROM")) return [{ configuration }];
    if (sql.startsWith("SELECT round_no,catalog,evidence#>'{purity,topics}' purity_topics FROM signal_listening_rounds")) return earlier;
    if (sql.startsWith("SELECT topic_key,question_id::text FROM signal_listening_round_topics")) return [{ topic_key: "price", question_id: "11" }, { topic_key: "bitter", question_id: "12" }, { topic_key: "ritual", question_id: "13" }];
    if (sql.includes("FROM signal_mass_labeling_items item WHERE")) return pages++ ? [] : items;
    if (sql.includes("signal_mass_labeling_category_matches")) return (params[2] as string[]).map(root_id => ({ root_id }));
    // a: price is its only likely topic. c: price first, bitter at the line. h: bitter first, price second.
    if (sql.includes("FROM signal_listening_round_topics topic JOIN signal_listening_answers")) return (params[3] as string[])[0] === "prev"
      ? [before("a", "price", 0.8), before("a", "bitter", 0.4), before("c", "price", 0.7), before("c", "bitter", 0.5), before("h", "bitter", 0.6), before("h", "price", 0.55)]
      : ["a", "c", "h"].flatMap(letter => [now(letter, "price"), now(letter, "bitter")]);
    if (sql.startsWith("SELECT id::text,question_digest FROM signal_listening_questions")) return (params[1] as string[]).map((question_digest, index) => ({ id: String(500 + index), question_digest }));
    if (sql.includes("choice,encode(input_sha,'hex') input_sha FROM signal_listening_answers")) return (params[2] as number[]).flatMap(id => ["a", "c", "h"].map(letter => ({ root_id: root(letter), question_id: String(id), choice: "bitter", input_sha: sha(letter) })));
    return [];
  }); };
  const third = { id: "r3", round_no: 3, catalog: catalog as never, review: null };
  const db = scripts([{ round_no: 2, catalog, purity_topics: [dropped] }]);
  const scan = await scanSignalListeningPlacementsV1(db.database, cycle, third);
  assert.deepEqual(scan!.closed_by_purity, [{ topic_key: "price", rejected_in_round: 2 }]);
  // a is not asked: its best open topic is under the line. c and h are asked about bitter alone.
  assert.deepEqual([scan!.eligible, scan!.chose_topic, scan!.placements.map(placed => [placed.root_id, placed.topic_key])], [2, 2, [[root("c"), "bitter"], [root("h"), "bitter"]]]);
  assert.deepEqual(db.sent.find(item => item.sql.startsWith("SELECT id::text,question_digest"))!.params[1], [question(["bitter"]).question_digest], "price is in no question");
  assert.deepEqual(db.sent.find(item => item.sql.startsWith("SELECT round_no,catalog,evidence#>"))!.params, ["c1", 3]);
  // Without a rejection every post is asked among its likely topics, as before, and the receipt lists none closed.
  const open = scripts([{ round_no: 2, catalog, purity_topics: [{ ...dropped, kept: true, reason: "not_clearly_below" }] }]);
  const all = await scanSignalListeningPlacementsV1(open.database, cycle, third);
  assert.deepEqual([all!.closed_by_purity, all!.eligible], [[], 3]);
  assert.deepEqual(open.sent.find(item => item.sql.startsWith("SELECT id::text,question_digest"))!.params[1], [question(["bitter", "price"]).question_digest]);
  // A loop stored before the rule reads no earlier round and says nothing of closed topics.
  const { close_rejected: _rule, ...purity } = cycle.policy.purity!;
  const older = scripts([{ round_no: 2, catalog, purity_topics: [dropped] }]);
  const plain = await scanSignalListeningPlacementsV1(older.database, { ...cycle, policy: { ...cycle.policy, purity } }, third);
  assert.deepEqual([plain!.closed_by_purity, plain!.eligible, older.sent.some(item => item.sql.startsWith("SELECT round_no,catalog,evidence#>"))], [null, 3, false]);
});

test("the posts a redefinition under the floor let go are counted apart from the other redefinitions", async () => {
  const catalog = [worded("price", "category"), worded("nutrition", "category")];
  const script = () => scripted(sql => sql.includes("placed_in_category") ? [{ base_roots: 2, orphan_roots: 1, without_category_topic_roots: 1, noise_orphans: 0 }] : sql.includes("category_roots") && !sql.includes("in_figurative") && !sql.includes("held_at_start") ? [{ roots: 20, category_roots: 10, orphan_roots: 6, orphan_roots_probable: 5 }]
    : sql.includes("in_figurative") ? [{ category_topic_roots: 3, placed_roots: 4, figurative_roots: 0 }]
    // Round 2's review reworded nutrition because its own members did not fit it; round 1 decided nothing.
    : sql.includes("under_floor_redefined") ? [{ id: "r1", round_no: 1, created_at: "2026-12-05 10:00:00+00", keys: ["price", "nutrition"], groups: null, members: null, under_floor_redefined: null },
      { id: "r2", round_no: 2, created_at: "2026-12-05 10:10:00+00", keys: ["price", "nutrition"], groups: null, members: null, under_floor_redefined: ["nutrition"] },
      { id: "r3", round_no: 3, created_at: "2026-12-05 10:20:00+00", keys: ["price", "nutrition"], groups: null, members: null, under_floor_redefined: null }]
    : sql.includes("held_at_start") ? [{ by_placement: 1, by_new_topics: 0, from_orphans: 1, lost: 9, noise_orphans: 0, uncreated_orphans: 0 }]
    : sql.includes("answer_fell") ? [{ pair_decision: 1, redefinition: 2, topic_gone: 0, under_floor: 6 }] : []);
  const db = script();
  const evidence = await measureSignalListeningRoundV1(db.database, cycle, { id: "r3", round_no: 3, catalog: catalog as never }, whole);
  assert.deepEqual(evidence.gained!.lost_by, { pair_decision: 1, redefinition: 2, topic_gone: 0, under_floor: 6 });
  const causes = db.sent.find(item => item.sql.includes("answer_fell"))!;
  assert.deepEqual(causes.params.at(-1), ["nutrition"], "the topics a review of this loop reworded under the floor");
  assert.match(causes.sql, /NOT valid\.own AND started\.topic_key=ANY\(\$8::text\[\]\)/u, "a post whose answer fell with the new wording of one of them");
  assert.match(causes.sql, /NOT decided_out AND answer_fell AND NOT under_floor\)\)::int redefinition/u, "and it is not counted with the other redefinitions");
  // A loop stored before the rule keeps the three causes it always gave, with every reworded topic in `redefinition`.
  const { under_floor_min_kept: _low, ...check } = cycle.policy.definition_check!;
  const older = await measureSignalListeningRoundV1(script().database, { ...cycle, policy: { ...cycle.policy, definition_check: check } } as never, { id: "r3", round_no: 3, catalog: catalog as never }, whole);
  assert.deepEqual(older.gained!.lost_by, { pair_decision: 1, redefinition: 8, topic_gone: 0 });
});

test("a round is also counted on the base of the loop, beside the whole category, and says which base decides", async () => {
  // Ten mentions of the category; two long articles the classifier is sure only name it in passing left the base.
  const base = signalCategoryBaseV1({ lines: { lines: { "article:long": 0.9 }, skipped: {}, activation_digest: "sha256:activation" }, mentions: [
    { root_id: "x1", content_type: "article", label: "passing", chosen_probability: 0.99, reading: { long: true, current: true } },
    { root_id: "x2", content_type: "article", label: "other_sense", chosen_probability: 0.95, reading: { long: true, current: true } },
    { root_id: "a1", content_type: "comment", label: "about", chosen_probability: 0.9 }] });
  const db = scripted(sql => sql.includes("placed_in_category") ? [{ base_roots: 8, orphan_roots: 2, without_category_topic_roots: 3, noise_orphans: 0 }]
    : sql.includes("category_roots") && !sql.includes("in_figurative") ? [{ roots: 20, category_roots: 10, orphan_roots: 4, orphan_roots_probable: 3 }]
    : sql.includes("in_figurative") ? [{ category_topic_roots: 3, placed_roots: 5, figurative_roots: 2 }] : []);
  const catalog = [worded("price", "category"), worded("refills", "adjacent"), worded("games", "outside")];
  const evidence = await measureSignalListeningRoundV1(db.database, cycle, { id: "r1", round_no: 1, catalog: catalog as never }, base);
  // The figures of the whole category are the ones a round always gave.
  assert.deepEqual([evidence.category_roots, evidence.orphan_roots, evidence.orphan_rate, evidence.without_category_topic_rate], [10, 4, 0.4, 0.5]);
  // Beside them, the same count on the base, with the universe that says what left and why.
  assert.deepEqual(evidence.on_base, { universe: base.universe, base_roots: 8, orphan_roots: 2, orphan_rate: 0.25, without_category_topic_roots: 3, without_category_topic_rate: 0.375 });
  assert.deepEqual([evidence.stop_base, evidence.on_base!.universe.exclusion, evidence.on_base!.universe.activation_digest], ["category_not_passing", { "article:long": 0.9 }, "sha256:activation"]);
  const counted = db.sent.find(item => item.sql.includes("placed_in_category"))!;
  // The mentions that left are taken out of the category before anything is counted; a topic of the category or next to it is a category topic.
  assert.match(counted.sql, /FROM category LEFT JOIN valid USING\(root_id\) WHERE NOT category\.root_id=ANY\(\$6::uuid\[\]\) GROUP BY 1/u);
  assert.deepEqual(counted.params.slice(5), [["x1", "x2"], ["price", "refills"], []]);
  const commit = db.sent.findIndex(item => item.sql === "COMMIT");
  assert.ok(db.sent.indexOf(counted) < commit, "inside the same read-only transaction as the rest of the round");
  // With no line on, the base is the whole category: the round says so, and its count on the base is the same one.
  const off = await measureSignalListeningRoundV1(scripted(sql => sql.includes("placed_in_category") ? [{ base_roots: 10, orphan_roots: 4, without_category_topic_roots: 5, noise_orphans: 0 }]
    : sql.includes("category_roots") ? [{ roots: 20, category_roots: 10, orphan_roots: 4, orphan_roots_probable: 3 }] : []).database, cycle, { id: "r1", round_no: 1 }, whole);
  assert.deepEqual([off.stop_base, off.on_base!.base_roots, off.on_base!.orphan_rate, off.on_base!.universe.base], ["category", 10, 0.4, "category"]);
});

test("the base of a loop is fixed the first time it is asked for and is the same from then on", async () => {
  const configuration = signalListeningBaseConfigurationV1({ category: "sparkling water", lexicon_terms: ["seltzer"], candidate_language: "en", defined_topics: [] });
  const route = (stored: unknown) => (sql: string, params: unknown[]) => sql.startsWith("SELECT configuration FROM") ? [{ configuration }]
    : sql.startsWith("SELECT metadata->'category_focus' activation") ? [{ activation: null }]
    : sql.startsWith("SELECT DISTINCT ON (item.root_id)") ? [{ root_id: "a", content_type: "comment", choice: "about", chosen_probability: 0.9, answered: null }, { root_id: "b", content_type: "article", choice: null, chosen_probability: null, answered: null }]
    : sql.startsWith("UPDATE signal_listening_cycles SET receipt=receipt||jsonb_build_object('base'") ? stored === undefined ? [{ base: JSON.parse(params[1] as string) }] : []
    : sql.startsWith("SELECT receipt->'base' base FROM signal_listening_cycles") ? [{ base: stored }] : [];
  const running = () => ({ ...cycle, configuration_id: "cfg-1", receipt: { idempotency_key: "k" } }) as SignalListeningCycleV1;
  const first = scripted(route(undefined)), loop = running();
  const base = await fixSignalListeningCycleBaseV1(first.database, loop);
  assert.deepEqual([base.contract_version, base.universe.base, base.universe.category_roots, base.universe.about_roots, base.universe.unknown_roots, base.leaving_roots], ["signal-category-base-v1", "category", 2, 1, 1, []]);
  // It is resolved on the loop's own map, configuration and lexicon, and written only if the loop has none yet.
  assert.deepEqual(first.sent.find(item => item.sql.startsWith("SELECT DISTINCT ON (item.root_id)"))!.params.slice(0, 3), ["w1", "m1", 1]);
  const written = first.sent.find(item => item.sql.startsWith("UPDATE signal_listening_cycles SET receipt=receipt||jsonb_build_object('base'"))!;
  assert.match(written.sql, /WHERE id=\$1 AND NOT receipt \? 'base' RETURNING receipt->'base' base/u);
  assert.deepEqual([written.params[0], JSON.parse(written.params[1] as string)], ["c1", base]);
  // From then on the loop carries it: asked again, nothing is read and nothing is resolved.
  assert.deepEqual((loop.receipt as { base: unknown }).base, base);
  const again = scripted(() => []);
  assert.deepEqual(await fixSignalListeningCycleBaseV1(again.database, loop), base);
  assert.equal(again.sent.length, 0);
  // If another step of the loop fixed it meanwhile, that one stays.
  const kept = { contract_version: "signal-category-base-v1", universe: { ...base.universe, category_roots: 99 }, leaving_roots: ["z"] };
  assert.deepEqual(await fixSignalListeningCycleBaseV1(scripted(route(kept)).database, running()), kept);
  // A loop that carries a list that is not the one its universe was counted with is not counted on it.
  await assert.rejects(fixSignalListeningCycleBaseV1(again.database, { ...loop, receipt: { base: { ...base, leaving_roots: ["z"] } } } as never), /listening_cycle_base_invalid/u);
});
