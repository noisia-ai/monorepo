import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { signalListeningBaseConfigurationV1, SIGNAL_STUDY_TB_TEMPLATE_V3_5, SIGNAL_STUDY_TB_TEMPLATE_V3_6 } from "@noisia/query-engine";
import { countSignalStudyCutV1, matchSignalStudyCategoryTopicsV1, matchSignalStudyScopeLexiconV1, recountSignalStudyV1, setAsideSignalStudyMotivesV1,
  type SignalStudyCutV1, type SignalStudyV1 } from "./signal-study";

type Call = { sql: string; params: unknown[] };
const configuration = signalListeningBaseConfigurationV1({ category: "sparkling water", lexicon_terms: ["seltzer"], candidate_language: "en", defined_topics: [] });
/** A database that answers by the shape of the statement and keeps every statement it was sent. */
function fake(answer: (call: Call) => unknown[] | undefined = () => undefined) {
  const calls: Call[] = [];
  const query = async (sql: string, params: unknown[] = []) => {
    calls.push({ sql, params });
    const given = answer({ sql, params });
    if (given) return { rows: given, rowCount: given.length };
    if (sql.includes("FROM signal_listening_configurations")) return { rows: [{ configuration }] };
    if (sql.includes("FROM signal_listening_questions")) return { rows: (params[1] as string[]).map((digest, index) => ({ id: String(11 + index), question_digest: digest })) };
    if (sql.includes("max(ordinal)")) return { rows: [{ last: 9000 }] };
    if (sql.includes("count(*)::int matched")) return { rows: [{ matched: 42 }] };
    return { rows: [{ roots: 5 }], rowCount: 0 };
  };
  return { calls, database: { query, connect: async () => ({ query, release: () => undefined }) } as never };
}
const study = (cut: SignalStudyCutV1, methodology = SIGNAL_STUDY_TB_TEMPLATE_V3_5): SignalStudyV1 => ({
  id: "00000000-0000-4000-8000-000000000001", workspace_id: "00000000-0000-4000-8000-000000000002", base_map_id: "00000000-0000-4000-8000-000000000003",
  configuration_id: "00000000-0000-4000-8000-000000000004", lexicon_revision: 7, name: "x", methodology: methodology as never, cut,
  subject: { kind: "category", name: "sparkling water", category: "sparkling water", own_brand: "Brand One", competitors: [], alternatives: [] },
  status: "running", step: "created", cap_micro_usd: 1, spent_micro_usd: 0, state: {}, output: null, error_code: null, receipt: {}, lease_token: null,
  created_at: "", started_at: null, completed_at: null });
const brandCut: SignalStudyCutV1 = { voice: "individual", promotion_max: 0.7, exclude_hashtag_only: true, require_category_lexicon: true, start_at: "2026-01-01T00:00:00Z", end_at: null };
const ownCut: SignalStudyCutV1 = { voice: "individual", promotion_max: 0.7, exclude_hashtag_only: true, require_category_lexicon: true, start_at: null, end_at: null,
  lexicon_terms: ["seltzer", "bubbles"] };
const counted = (calls: Call[]) => calls.find(call => call.sql.startsWith("SELECT count(*)::int roots FROM ("))!;

test("a study made before r16b-v3.6 counts its cut with the statement and parameters it ran with, byte for byte", async () => {
  // Digests of the statement and parameters on develop before this change, for the brand's lexicon and for a study's own.
  for (const [cut, digest] of [[brandCut, "5af221721c01162eb6bec4b72d82bdcc6ac255d9537b982738e1e099c542640c"],
    [ownCut, "b2e64b2eaefefbbf2123e3303ab78fb5aebb90dbc53b5be293322318243e8fb9"]] as const) {
    const { calls, database } = fake();
    await countSignalStudyCutV1(database, study(cut));
    assert.equal(createHash("sha256").update(JSON.stringify(counted(calls))).digest("hex"), digest);
  }
});

test("a scoped cut reads what its study kept, counts the unknown voice with its own ceiling, and private people with the cut's", async () => {
  const { calls, database } = fake();
  await countSignalStudyCutV1(database, study({ ...SIGNAL_STUDY_TB_TEMPLATE_V3_6.rules.cut, start_at: null, end_at: null }, SIGNAL_STUDY_TB_TEMPLATE_V3_6));
  const call = counted(calls);
  assert.match(call.sql, /signal_study_lexicon_matches lexical ON lexical\.study_id=\$7::uuid/u);
  assert.match(call.sql, /\(voice\.choice=\$5 OR \$10::jsonb \? voice\.choice\)/u);
  assert.match(call.sql, /promotion\.probability<=COALESCE\(\(\$10::jsonb->>voice\.choice\)::real,\$6\)/u);
  assert.equal(call.params[4], "individual");
  assert.equal(call.params[5], 0.85);
  assert.equal(call.params[6], "00000000-0000-4000-8000-000000000001");
  assert.equal(call.params[9], JSON.stringify({ unknown: 0.7 }));
  assert.equal(call.params.length, 10);
});

test("the brand's lexicon is kept with a scoped study in pages, at the study's lexicon revision", async () => {
  const { calls, database } = fake();
  assert.equal(await matchSignalStudyScopeLexiconV1(database, study({ ...SIGNAL_STUDY_TB_TEMPLATE_V3_6.rules.cut, start_at: null, end_at: null }, SIGNAL_STUDY_TB_TEMPLATE_V3_6), undefined, 4000), 42);
  const inserts = calls.filter(call => call.sql.includes("INSERT INTO signal_study_lexicon_matches"));
  assert.equal(inserts.length, 3);
  for (const insert of inserts) {
    assert.match(insert.sql, /signal_mass_labeling_category_matches lexical ON .*lexical\.policy_revision=\$4::int .*lexical\.matched/su);
    assert.equal(insert.params[3], 7);
  }
  assert.deepEqual(inserts.map(insert => [insert.params[4], insert.params[5]]), [[0, 4000], [4000, 8000], [8000, 12000]]);
});

const scoped = () => study({ ...SIGNAL_STUDY_TB_TEMPLATE_V3_6.rules.cut, start_at: null, end_at: null }, SIGNAL_STUDY_TB_TEMPLATE_V3_6);
const reviewed = (base_map_id: string) => (call: Call) => {
  if (call.sql.includes("FROM signal_listening_cycles")) return [{ id: "00000000-0000-4000-8000-0000000000bb", base_map_id, completed_at: "2026-12-01",
    policy: { approval: 0.85 } }];
  if (call.sql.includes("FROM signal_listening_rounds")) return [{ id: "00000000-0000-4000-8000-0000000000aa", round_no: 3, themes: [], closing: null,
    catalog: [{ topic_key: "taste", domain: "category" }, { topic_key: "football", domain: "outside" }, { topic_key: "price", domain: "category" }] }];
  if (call.sql.includes("operation='merge_topics'")) return [{ source: "price", target: "football" }];
  return undefined;
};

test("without a finished listening loop on the study's map no topic is added, and the scope says so", async () => {
  for (const answer of [(call: Call) => call.sql.includes("FROM signal_listening_cycles") ? [] : undefined, reviewed("00000000-0000-4000-8000-0000000000ff")]) {
    const { calls, database } = fake(answer);
    assert.deepEqual(await matchSignalStudyCategoryTopicsV1(database, scoped()), { matched: 42, source: null });
    assert.equal(calls.some(call => call.sql.includes("INSERT")), false);
  }
});

test("the topics of the category add their members as people see them, with their corrections and merges", async () => {
  const { calls, database } = fake(reviewed("00000000-0000-4000-8000-000000000003"));
  assert.deepEqual(await matchSignalStudyCategoryTopicsV1(database, scoped()), { matched: 42,
    source: { cycle_id: "00000000-0000-4000-8000-0000000000bb", round_id: "00000000-0000-4000-8000-0000000000aa", topics: 2 } });
  const at = calls.findIndex(call => call.sql.includes("INSERT INTO signal_study_lexicon_matches")), insert = calls[at]!;
  assert.ok(calls.slice(0, at).some(call => call.sql === "SET LOCAL enable_nestloop=off"));
  // Corrections and merges people made are read by the same statement the Topics page reads.
  assert.match(insert.sql, /signal_listening_human_edits/u);
  assert.match(insert.sql, /SELECT DISTINCT \$7::uuid,effective\.root_id FROM effective WHERE effective\.topic_key=ANY\(\$8::text\[\]\)/u);
  assert.deepEqual(insert.params, ["00000000-0000-4000-8000-000000000002", "00000000-0000-4000-8000-000000000003", "00000000-0000-4000-8000-0000000000aa", 0.85,
    ["price"], ["football"], "00000000-0000-4000-8000-000000000001", ["price", "taste"]]);
});

test("a finished study is counted again with its own template when none is given, as before r16b-v3.6", async () => {
  const source: SignalStudyV1 = { ...study(brandCut), status: "completed", step: "published", state: { groups: [] } };
  const answers = (call: Call) => call.sql.includes("brand_same_organization") ? [{ workspace_status: "active", brand_status: "active", organization_status: "active",
    brand_same_organization: true, actor_status: "active", user_type: "noisia_internal", primary_role: "noisia_admin", same_organization: true, brand_access_level: null }]
    : call.sql.includes("receipt->>'idempotency_key'") ? [] : call.sql.includes("status='completed'") ? [source] : undefined;
  const args = { workspace_id: source.workspace_id, actor_user_id: "00000000-0000-4000-8000-000000000009", source_study_id: source.id, name: "again",
    cap_micro_usd: 2_000_000, idempotency_key: "recount-of-a-v3-5-study" };
  const { calls, database } = fake(answers);
  assert.equal((await recountSignalStudyV1({ database, ...args })).replayed, false);
  const insert = calls.find(call => call.sql.startsWith("INSERT INTO signal_studies"))!;
  assert.deepEqual(JSON.parse(insert.params[6] as string), SIGNAL_STUDY_TB_TEMPLATE_V3_5, "the study's own template");
  assert.ok(calls.some(call => call.sql.startsWith("INSERT INTO signal_study_motives")));
  // Today's template only when it is passed; its questions differ from the ones this study asked, so it is refused.
  await assert.rejects(recountSignalStudyV1({ database: fake(answers).database, ...args, template: SIGNAL_STUDY_TB_TEMPLATE_V3_6 }),
    (error: { code?: string }) => error.code === "study_recount_questions_differ");
});

test("motives set aside leave the study in the same transaction that moves it on, and only under its lease", async () => {
  const held = { id: "00000000-0000-4000-8000-000000000001", lease_token: "00000000-0000-4000-8000-0000000000cc" };
  const { calls, database } = fake(call => call.sql.startsWith("UPDATE signal_studies") ? [{}] : undefined);
  await setAsideSignalStudyMotivesV1(database, held, ["rare", "flavour"], "checked", { literal_use: { min: 0.7 } });
  const statements = calls.map(call => call.sql.split(/\s+/u).slice(0, 2).join(" "));
  assert.deepEqual(statements, ["BEGIN", "SET LOCAL", "UPDATE signal_studies", "DELETE FROM", "COMMIT"]);
  assert.deepEqual(calls[2]!.params.slice(0, 3), [held.id, held.lease_token, "checked"]);
  assert.deepEqual(calls[3]!.params, [held.id, ["rare", "flavour"]]);
  const none = fake(call => call.sql.startsWith("UPDATE signal_studies") ? [{}] : undefined);
  await setAsideSignalStudyMotivesV1(none.database, held, [], "motives_asked", {});
  assert.equal(none.calls.some(call => call.sql.startsWith("DELETE")), false, "nothing to remove, nothing removed");
  const lost = fake(call => call.sql.startsWith("UPDATE signal_studies") ? [] : undefined);
  await assert.rejects(setAsideSignalStudyMotivesV1(lost.database, held, ["rare"], "checked", {}), /study_lease_lost/u);
  assert.equal(lost.calls.some(call => call.sql.startsWith("DELETE")), false);
});
