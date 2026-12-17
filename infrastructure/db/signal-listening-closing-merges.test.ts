import test from "node:test";
import assert from "node:assert/strict";
import { markSignalListeningTestedGroupsV1, signalCategoryBaseV1, signalListeningBaseConfigurationV1, SIGNAL_LISTENING_CYCLE_POLICY_V1 } from "@noisia/query-engine";
import { readSignalListeningUnderFloorV1 } from "./signal-listening-edits";
import { beginSignalListeningRewriteV1, createSignalListeningDefinitionSourceV1, readSignalListeningTestedGroupsV1, recordSignalListeningRewriteV1, refreshSignalListeningSetAsideV1, setAsideSignalListeningCycleV1,
  signalListeningCarriedClosingMergesV1 } from "./signal-listening-cycle";

const catalog = [{ topic_key: "bitter" }, { topic_key: "bitterness" }, { topic_key: "price" }];

test("a merge the last pass asked for travels with the map while both of its topics are still in it", () => {
  const review = { settling: true, closing_merges: [{ stays: "bitter", folded: "bitterness" }, { stays: "price", folded: "auction" }] };
  assert.deepEqual(signalListeningCarriedClosingMergesV1(review, catalog), [{ stays: "bitter", folded: "bitterness" }]);
  // Once a round folds the two itself, or drops one of them, there is nothing left to carry.
  assert.deepEqual(signalListeningCarriedClosingMergesV1(review, [{ topic_key: "bitter" }, { topic_key: "price" }]), []);
});

test("a review without merges, or with something else in their place, carries nothing", () => {
  for (const review of [null, undefined, {}, { closing_merges: "bitter" }, { closing_merges: [null, 3, { stays: "bitter" }, { stays: "bitter", folded: "bitter" }] }]) {
    assert.deepEqual(signalListeningCarriedClosingMergesV1(review, catalog), []);
  }
});

type Call = { sql: string; params: unknown[] };
const may = { workspace_status: "active", brand_status: "active", organization_status: "active", brand_same_organization: true, actor_status: "active",
  user_type: "noisia_internal", primary_role: "noisia_admin", same_organization: true, brand_access_level: null };
const aside = { workspace_id: "00000000-0000-4000-8000-000000000002", actor_user_id: "00000000-0000-4000-8000-000000000009", cycle_id: "00000000-0000-4000-8000-0000000000c1",
  reason: "its purity sample left half the batches unread" };
/** A database that answers by the shape of the statement and keeps every statement it was sent. */
function store(found: Record<string, unknown> | null, has: { active?: boolean; study?: boolean; edit?: boolean } = {}) {
  const calls: Call[] = [];
  const query = async (sql: string, params: unknown[] = []) => {
    calls.push({ sql, params });
    const rows = sql.includes("brand_same_organization") ? [may] : sql.includes("FROM signal_listening_cycles cycle WHERE id=$1") ? (found ? [found] : [])
      : sql.includes("FROM signal_studies") ? (has.study ? [{ ok: 1 }] : []) : sql.includes("status IN('queued','running')") ? (has.active ? [{ ok: 1 }] : [])
      : sql.includes("FROM signal_listening_human_edits") ? (has.edit ? [{ ok: 1 }] : []) : [];
    return { rows, rowCount: rows.length || 1 };
  };
  return { calls, database: { query, connect: async () => ({ query, release: () => undefined }) } as never };
}
const finished = { id: aside.cycle_id, status: "completed", stop_reason: "stagnation", completed_at: "2026-12-05 19:13:02+00", last: true };
const written = (calls: Call[]) => calls.find(call => call.sql.startsWith("UPDATE signal_listening_cycles SET status='canceled'"));
const refused = (code: string) => (error: { code?: string }) => error.code === code;

test("the last finished loop is set aside without deleting anything, and its receipt says who, when and why", async () => {
  const { calls, database } = store(finished);
  assert.deepEqual(await setAsideSignalListeningCycleV1({ database, ...aside }), { cycle_id: aside.cycle_id, set_aside: true, already: false });
  const update = written(calls)!;
  assert.match(update.sql, /receipt=receipt\|\|jsonb_build_object\('set_aside'/u, "added to the receipt, which keeps the rest");
  assert.match(update.sql, /'status_before','completed','stop_reason',stop_reason/u);
  assert.deepEqual(update.params, [aside.cycle_id, aside.actor_user_id, aside.reason]);
  assert.equal(calls.some(call => /^\s*DELETE/iu.test(call.sql)), false);
  // The map and the studies read the last loop that is completed: only the last one can be set aside, with nothing in flight.
  assert.match(calls.find(call => call.sql.includes("FROM signal_listening_cycles cycle WHERE id=$1"))!.sql, /later\.status='completed' AND later\.completed_at>cycle\.completed_at/u);
  // Asked twice, the second time changes nothing.
  const again = store({ ...finished, status: "canceled" });
  assert.deepEqual(await setAsideSignalListeningCycleV1({ database: again.database, ...aside }), { cycle_id: aside.cycle_id, set_aside: false, already: true });
  assert.equal(written(again.calls), undefined);
});

test("a loop is not set aside when it is not the last finished one, or once something was built on it", async () => {
  const no = async (found: Record<string, unknown> | null, has: Parameters<typeof store>[1], code: string, change: Partial<typeof aside> = {}) => {
    const { calls, database } = store(found, has);
    await assert.rejects(setAsideSignalListeningCycleV1({ database, ...aside, ...change }), refused(code), code);
    assert.equal(written(calls), undefined, code);
  };
  await no(null, {}, "listening_cycle_not_found");
  await no({ ...finished, last: false }, {}, "listening_cycle_not_the_last_finished");
  await no({ ...finished, status: "failed" }, {}, "listening_cycle_not_the_last_finished");
  await no({ ...finished, status: "running" }, {}, "listening_cycle_not_the_last_finished");
  await no(finished, { active: true }, "listening_run_active");
  await no(finished, { study: true }, "listening_cycle_in_use");
  // The same read finds a study in flight, which may be about to take the loop's topics.
  const asked = store(finished);
  await setAsideSignalListeningCycleV1({ database: asked.database, ...aside });
  assert.match(asked.calls.find(call => call.sql.includes("FROM signal_studies"))!.sql, /state#>>'\{category_topics,cycle_id\}'=\$2 OR status IN\('queued','running'\)/u);
  await no(finished, { edit: true }, "listening_cycle_edited");
  await no(finished, {}, "listening_request_invalid", { reason: "short" });
  await no(finished, {}, "listening_request_invalid", { cycle_id: "not-a-uuid" });
});

test("the pass that checks definitions asks each post of a sample only the definitions it is a sample of, and never one already answered", async () => {
  const configuration = signalListeningBaseConfigurationV1({ category: "sparkling water", lexicon_terms: ["seltzer"], candidate_language: "en", defined_topics: [] });
  const root = (name: string) => `00000000-0000-4000-8000-${name.padStart(12, "0")}`, sha = (name: string) => name.padEnd(64, "0");
  const asks = [{ topic_key: "after_work", wording: { name: "After work", definition: "A drink at the end of the day." }, roots: [root("1"), root("2")] },
    { topic_key: "refill", wording: { name: "Refill", definition: "Filling the bottle again." }, roots: [root("2"), root("3")] }];
  const run = (plan: Record<string, unknown>) => ({ id: "run", workspace_id: aside.workspace_id, plan: { planner: "topics_definition_v1", round_id: aside.cycle_id, pass: 1, input_usd_per_mtok: 0.05, asks, ...plan } }) as never;
  const sent: Call[] = [];
  let digests: string[] = [];
  const query = async (sql: string, params: unknown[] = []) => {
    sent.push({ sql, params });
    const rows = sql.includes("FROM signal_listening_rounds round JOIN signal_listening_cycles cycle") ? [{ base_map_id: "m1", configuration_id: "cfg", workspace_id: aside.workspace_id }]
      : sql.startsWith("SELECT configuration FROM") ? [{ configuration }]
      : sql.includes("FROM signal_listening_questions") ? (digests = params[1] as string[]).map((question_digest, index) => ({ id: String(21 + index), question_digest }))
      : sql.includes("FROM signal_mass_labeling_items") ? (params[2] as string[]).map(root_id => ({ root_id, input_digest: `sha256:${sha(root_id.slice(-1))}`, text: `text ${root_id.slice(-1)}` }))
      // The first post already has its answer to the first definition, on the text as it is; the second has one on an older text.
      : sql.includes("FROM signal_listening_answers") ? [{ root_id: root("1"), question_id: "21", input_sha: sha("1") }, { root_id: root("2"), question_id: "21", input_sha: sha("9") }] : [];
    return { rows, rowCount: rows.length || 1 };
  };
  const source = await createSignalListeningDefinitionSourceV1({ query, connect: async () => ({ query, release: () => undefined }) } as never, run({}));
  const items = await source.next(100);
  assert.deepEqual(items.map(item => [item.root_id.slice(-1), item.questions.map(question => question.label), item.request.state]),
    [["2", ["topic:after_work", "topic:refill"], "text 2"], ["3", ["topic:refill"], "text 3"]]);
  assert.equal(digests.length, 2);
  assert.deepEqual(Object.keys(items[0]!.request.questions), ["q0", "q1"]);
  assert.deepEqual(await source.next(100), [], "every post once");
  source.rewind();
  assert.equal((await source.next(100)).length, 2);
  await assert.rejects(createSignalListeningDefinitionSourceV1({ query } as never, run({ planner: "topics_round_v1" })), /listening_plan_invalid/u);
  await assert.rejects(createSignalListeningDefinitionSourceV1({ query } as never, run({ asks: "all" })), /listening_plan_invalid/u);
});

test("what the last review of a loop set aside is counted into the round it ends on, since no round follows to measure it", async () => {
  const cycle = { id: aside.cycle_id, workspace_id: aside.workspace_id, base_map_id: "m1", lexicon_revision: 1, policy: SIGNAL_LISTENING_CYCLE_POLICY_V1, lease_token: "t1" } as never;
  const sent: Call[] = [];
  const query = async (sql: string, params: unknown[] = []) => {
    sent.push({ sql, params });
    const rows = sql.startsWith("SELECT 1 FROM signal_listening_cycles") ? [{ ok: 1 }]
      // An earlier round sent one group to noise; the round the loop ends on wrote two groups for topics that were not created.
      : sql.includes("review#>'{dispositions,groups}' groups") ? [
        { groups: [{ group_key: "orphans_1", disposition: "noise", applied: true }, { group_key: "orphans_2", disposition: "new", applied: true }], members: { orphans_1: ["n1", "n2", "n3"] } },
        { groups: [{ group_key: "orphans_1", disposition: "new", applied: false, reason: "undescribable" }, { group_key: "orphans_2", disposition: "outside", applied: false, reason: "too_small_to_validate" },
          { group_key: "orphans_3", disposition: "new", applied: false, reason: "target_unknown" }], members: { orphans_1: ["u1", "u2"], orphans_2: ["u3"], orphans_3: ["x1"] } }]
      : sql.includes("FROM held") ? [{ category_roots: 1000, orphan_roots: 600, noise_orphans: 2, uncreated_orphans: 3, base_roots: 800, base_orphans: 450, base_noise_orphans: 1 }] : [];
    return { rows, rowCount: rows.length || 1 };
  };
  const database = { query, connect: async () => ({ query, release: () => undefined }) } as never;
  // The base of the loop: two long articles left the category.
  const base = signalCategoryBaseV1({ lines: { lines: { "article:long": 0.9 }, skipped: {}, activation_digest: "sha256:activation" }, mentions: ["x1", "x2"].map(root_id =>
    ({ root_id, content_type: "article", label: "passing" as const, chosen_probability: 0.99, reading: { long: true, current: true } })) });
  const { on_base, ...patch } = (await refreshSignalListeningSetAsideV1(database, cycle, { id: "r2", round_no: 2 }, base))!;
  assert.deepEqual(patch, { set_aside: { noise: { groups: 1, roots: 3, still_orphans: 2 }, uncreated: { groups: 2, roots: 3, still_orphans: 3 } },
    orphan_roots_without_noise: 598, orphan_rate_without_noise: 0.598, set_aside_counted_after_review: true });
  // On the base, the same count: its orphans without the ones sent to noise, over the mentions of the base.
  assert.deepEqual(on_base, { orphan_roots_without_noise: 449, orphan_rate_without_noise: 449 / 800 });
  const counted = sent.find(call => call.sql.includes("FROM held"))!;
  assert.deepEqual(counted.params.slice(5), [["n1", "n2", "n3"], ["u1", "u2", "u3"], ["x1", "x2"]], "a group without a destination for another reason is not counted as uncreated");
  // Only those counts are added to the evidence of the round: the rest stays as it was measured, and nothing is asked.
  const update = sent.find(call => call.sql.startsWith("UPDATE signal_listening_rounds SET evidence=COALESCE(evidence,'{}'::jsonb)||"))!;
  assert.deepEqual([update.params[0], JSON.parse(update.params[1] as string), JSON.parse(update.params[2] as string)], ["r2", patch, on_base]);
  // The count on the base is merged into the one the round measured, not written over it; a round measured before there was one gets none.
  assert.match(update.sql, /CASE WHEN evidence \? 'on_base' THEN jsonb_build_object\('on_base',\(evidence->'on_base'\)\|\|\$3::jsonb\) ELSE '\{\}'::jsonb END/u);
  assert.equal(sent.some(call => /signal_listening_runs/u.test(call.sql)), false);
  // A loop stored before the rule keeps the evidence it measured.
  const { definition_check: _rule, ...older } = SIGNAL_LISTENING_CYCLE_POLICY_V1;
  assert.equal(await refreshSignalListeningSetAsideV1(database, { ...(cycle as object), policy: older } as never, { id: "r2", round_no: 2 }, base), null);
});

test("a rewrite charges its reserve with the mark of its attempt, and its storing settles the reserve to what it cost", async () => {
  const cycle = { id: "c1", lease_token: "t1" }, round = { id: "r1" };
  const fake = (attempts: number | null, storedRows = 1) => {
    const sent: Call[] = [];
    const query = async (sql: string, params: unknown[] = []) => {
      sent.push({ sql, params });
      if (sql.startsWith("SELECT 1 FROM signal_listening_cycles")) return { rows: [{ ok: 1 }], rowCount: 1 };
      if (sql.includes("'{definitions,rewrite_attempts}'")) return attempts === null ? { rows: [], rowCount: 0 } : { rows: [{ attempts }], rowCount: 1 };
      return { rows: [], rowCount: sql.startsWith("UPDATE signal_listening_rounds") ? storedRows : 1 };
    };
    return { sent, database: { query, connect: async () => ({ query, release: () => undefined }) } as never };
  };
  const charges = (sent: Call[]) => sent.filter(call => call.sql.includes("UPDATE signal_listening_cycles SET spent_micro_usd")).map(call => call.params[1]);
  // The attempt and the reserve go in one transaction, before any provider is called.
  const begun = fake(1);
  assert.equal(await beginSignalListeningRewriteV1(begun.database, cycle, round, { max_attempts: 2, reserve_micro_usd: 500_000 }), 1);
  assert.deepEqual(charges(begun.sent), [500_000]);
  const mark = begun.sent.find(call => call.sql.includes("'{definitions,rewrite_attempts}'"))!;
  assert.match(mark.sql, /step='regrouped' AND NOT COALESCE\(review->'definitions','\{\}'::jsonb\) \? 'rewrite'/u, "never after a rewrite is stored");
  assert.deepEqual(mark.params, ["r1", 2, "c1"]);
  // No attempt left, or a rewrite already stored: nothing is charged and no call may be made.
  const spent = fake(null);
  assert.equal(await beginSignalListeningRewriteV1(spent.database, cycle, round, { max_attempts: 2, reserve_micro_usd: 500_000 }), null);
  assert.deepEqual(charges(spent.sent), []);
  // Storing the answer gives back what the reserve held over its cost; storing it a second time changes nothing.
  const settled = fake(1);
  await recordSignalListeningRewriteV1(settled.database, cycle, round, { cost_micro_usd: 90_000, topics: ["a"] }, 500_000);
  assert.deepEqual(charges(settled.sent), [-410_000]);
  const twice = fake(1, 0);
  await recordSignalListeningRewriteV1(twice.database, cycle, round, { cost_micro_usd: 90_000, topics: ["a"] }, 500_000);
  assert.deepEqual(charges(twice.sent), []);
});

test("the groups a check found undescribable are read for the whole corpus: the earlier rounds of the loop and the other loops on the same map", async () => {
  const sent: Call[] = [];
  const database = { query: async (sql: string, params: unknown[] = []) => { sent.push({ sql: sql.replace(/\s+/gu, " ").trim(), params });
    return { rows: [{ members: ["r1", "r2"] }, { members: ["r3"] }], rowCount: 2 }; } } as never;
  assert.deepEqual(await readSignalListeningTestedGroupsV1(database, { workspace_id: "w1", base_map_id: "m1", configuration_id: "cfg1" }, { id: "round-now" }), [["r1", "r2"], ["r3"]]);
  const [read] = sent;
  assert.deepEqual(read!.params, ["w1", "m1", "round-now", "cfg1"]);
  // The loops on the same map, and on the other maps of its family: a load that extended the map did not change the
  // mentions it already held. A map of another family is another corpus, and another configuration another way of asking.
  assert.match(read!.sql, /cycle\.workspace_id=\$1 AND cycle\.base_map_id IN \(SELECT member\.id FROM signal_mass_labeling_maps member JOIN signal_mass_labeling_maps asked ON asked\.workspace_id=member\.workspace_id AND asked\.id=\$2 WHERE member\.workspace_id=\$1 AND COALESCE\(member\.family_map_id,member\.id\)=COALESCE\(asked\.family_map_id,asked\.id\)\) AND cycle\.configuration_id=\$4/u);
  assert.match(read!.sql, /round\.id<>\$3/u, "the round being grouped has decided nothing yet");
  assert.match(read!.sql, /decided->>'reason'='undescribable' AND decided->>'applied'='false'/u, "only a definition that was tested and failed; a group nobody could check is proposed again");
  assert.match(read!.sql, /listed->>'group_key'=decided->>'group_key' AND jsonb_typeof\(listed->'members'\)='array'/u);
  assert.doesNotMatch(read!.sql, /cycle\.status|cycle\.id=/u, "a loop that was set aside tested its definitions all the same");
});

test("a group tested under another configuration is proposed again; under the same one it is not", async () => {
  // What the rounds hold: one group of 100 posts found undescribable, by a loop that asked with configuration cfg1.
  const tested = { configuration_id: "cfg1", members: Array.from({ length: 100 }, (_, index) => `p${index}`) };
  const database = { query: async (_sql: string, params: unknown[] = []) => { const rows = params[3] === tested.configuration_id ? [{ members: tested.members }] : [];
    return { rows, rowCount: rows.length }; } } as never;
  // The same posts, grouped again by a later loop.
  const groups = [{ group_key: "orphans_1", roots: 100, members: [...tested.members.slice(0, 90), ...Array.from({ length: 10 }, (_, index) => `n${index}`)] }];
  const rule = SIGNAL_LISTENING_CYCLE_POLICY_V1.definition_check!.tested_groups!;
  const marked = async (configuration_id: string) => markSignalListeningTestedGroupsV1(groups,
    await readSignalListeningTestedGroupsV1(database, { workspace_id: "w1", base_map_id: "m1", configuration_id }, { id: "round-now" }), rule)[0]!.tested ?? null;
  assert.deepEqual(await marked("cfg1"), { shared: 90, share: 0.9 }, "the same way of asking: the group was tested, and is not proposed");
  // A configuration that gives the classifier something else to read (the post it answers, say) tested nothing yet.
  assert.equal(await marked("cfg2"), null);
});

test("the map the team reads marks a topic under the floor only by the last control read with the wording it has", async () => {
  const worded = (key: string, definition: string) => ({ topic_key: key, localization: { original_language: "es", original: { name: key, definition: `es ${definition}` },
    en: { name: key, definition }, es: { name: key, definition: `es ${definition}` } }, domain: "category", theme_key: null, origin: "agent", human_locked: false, source_topic_keys: [], orphan_group_keys: [] });
  const read = (key: string, under: boolean) => ({ topic_key: key, kind: "placed", members: 800, placed: 90, sample: { judged: 15, yes: 9, partial: 0 }, control: { judged: 15, yes: 5, partial: 0 },
    sample_yes_rate: 0.6, control_yes_rate: 1 / 3, kept: false, reason: "below_floor", ...(under ? { under_floor: { judged: 30, yes: 10, p_value: 0.0001 } } : {}) });
  const rounds = [{ round_no: 2, catalog: [worded("nutrition", "v1"), worded("figure", "v1")], purity_topics: [read("nutrition", true), read("figure", true)] },
    { round_no: 3, catalog: [worded("nutrition", "v1"), worded("figure", "v2")], purity_topics: null }];
  const sent: Call[] = [];
  const client = { query: async (sql: string, params: unknown[] = []) => { sent.push({ sql: sql.replace(/\s+/gu, " ").trim(), params }); return { rows: rounds, rowCount: rounds.length }; } } as never;
  // nutrition keeps the wording it was read with; figure was reworded by the review after that round.
  const map = { cycle_id: "c1", catalog: rounds[1]!.catalog as never, policy: SIGNAL_LISTENING_CYCLE_POLICY_V1 };
  const under = await readSignalListeningUnderFloorV1(client, map, { can_edit_topics: true });
  assert.deepEqual([...under].map(([key, topic]) => [key, topic.judged, topic.yes, topic.measured_in_round]), [["nutrition", 30, 10, 2]]);
  assert.deepEqual(sent[0]!.params, ["c1"]);
  assert.match(sent[0]!.sql, /AND EXISTS\(SELECT 1 FROM signal_listening_rounds marked .* read \? 'under_floor'\)/u, "the rounds are read only when one of them marked a topic");
  // A map none of whose rounds marked anything reads nothing more and marks nothing.
  const none = await readSignalListeningUnderFloorV1({ query: async () => ({ rows: [], rowCount: 0 }) } as never, map, { can_edit_topics: true });
  assert.equal(none.size, 0);
  // A reader who may not edit topics gets no mark, and nothing is read for them: the mark carries how many posts a judge
  // read and how many fit, which nobody outside the team sees.
  const asked: string[] = [];
  const viewer = await readSignalListeningUnderFloorV1({ query: async (sql: string) => { asked.push(sql); return { rows: rounds, rowCount: rounds.length }; } } as never, map, { can_edit_topics: false });
  assert.deepEqual([viewer.size, asked.length], [0, 0]);
  // A loop stored before the rule has no mark to read.
  const { under_floor: _rule, ...purity } = SIGNAL_LISTENING_CYCLE_POLICY_V1.purity!;
  const older = await readSignalListeningUnderFloorV1({ query: async (sql: string) => { asked.push(sql); return { rows: rounds, rowCount: rounds.length }; } } as never,
    { ...map, policy: { ...SIGNAL_LISTENING_CYCLE_POLICY_V1, purity } }, { can_edit_topics: true });
  assert.deepEqual([older.size, asked.length], [0, 0]);
});
