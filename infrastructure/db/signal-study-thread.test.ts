import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import { signalListeningBaseConfigurationV1, SIGNAL_STUDY_TB_TEMPLATE_V3_9, SIGNAL_STUDY_TB_TEMPLATE_V3_10 } from "@noisia/query-engine";
import { createSignalStudySourceV1, matchSignalStudyParentV1, SIGNAL_STUDY_PARENT_MATCH_SQL_V1, SIGNAL_STUDY_PARENT_TEXT_SQL_V1, type SignalStudyCutV1, type SignalStudyV1 } from "./signal-study";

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
/** The cut of a template without its market and its base: neither is what these tests are about. */
const cutOf = (template: typeof SIGNAL_STUDY_TB_TEMPLATE_V3_10, extra: Partial<SignalStudyCutV1> = {}): SignalStudyCutV1 => {
  const { market: _market, base: _base, ...rules } = template.rules.cut;
  return { ...rules, start_at: null, end_at: null, ...extra } as SignalStudyCutV1;
};
const study = (template = SIGNAL_STUDY_TB_TEMPLATE_V3_10, extra: Partial<SignalStudyCutV1> = {}): SignalStudyV1 => ({
  id: "00000000-0000-4000-8000-000000000001", workspace_id: "00000000-0000-4000-8000-000000000002", base_map_id: "00000000-0000-4000-8000-000000000003",
  configuration_id: "00000000-0000-4000-8000-000000000004", lexicon_revision: 7, name: "x", methodology: template as never, cut: cutOf(template, extra),
  subject: { kind: "category", name: "sparkling water", category: "sparkling water", own_brand: "Brand One", competitors: [], alternatives: [] },
  status: "running", step: "created", cap_micro_usd: 1, spent_micro_usd: 0, state: {}, output: null, error_code: null, receipt: {}, lease_token: null,
  created_at: "", started_at: null, completed_at: null });

test("the publication a comment replies to is read from the provider's row, and only for a comment", () => {
  // Every name the importer keeps for a comment, the same ones the monitoring reads as one.
  assert.equal(SIGNAL_STUDY_PARENT_TEXT_SQL_V1,
    "CASE WHEN mention.content_type IN('comment','comments','comentario','comentarios') THEN NULLIF(btrim(mention.raw_metadata#>>'{row,context}'),'') END");
  const monitoring = readFileSync(new URL("./signal-workspace-monitoring-sql.ts", import.meta.url), "utf8");
  assert.ok(monitoring.includes("content_type IN('comment','comments','comentario','comentarios')"), "the two lists are the same list");
});

test("the comments under a publication that names the category are kept with the study, the lexicon read once for each publication", async () => {
  const { calls, database } = fake();
  let beats = 0;
  assert.equal(await matchSignalStudyParentV1(database, study(), async () => { beats++; }), 42, "how many posts the study holds, not how many it added");
  const inserts = calls.filter(call => call.sql.includes("INSERT INTO signal_study_lexicon_matches"));
  assert.equal(inserts.length, 1, "one statement over the map");
  assert.equal(beats, 2, "the lease is renewed before it and after it");
  const sql = inserts[0]!.sql.replace(/\s+/gu, " ");
  assert.equal(inserts[0]!.sql, SIGNAL_STUDY_PARENT_MATCH_SQL_V1);
  // Every mention of the map with the publication it replies to, read where the provider's row keeps it.
  assert.ok(sql.includes(`WITH comment AS MATERIALIZED ( SELECT item.root_id,${SIGNAL_STUDY_PARENT_TEXT_SQL_V1} parent FROM signal_mass_labeling_items item `
    + "JOIN mentions mention ON mention.workspace_id=item.workspace_id AND mention.id=item.root_id WHERE item.workspace_id=$2 AND item.map_id=$3)"));
  // The lexicon is read against each different publication once, the way it is read against a post.
  assert.ok(sql.includes("named AS MATERIALIZED (SELECT publication.parent FROM (SELECT DISTINCT parent FROM comment WHERE parent IS NOT NULL) publication "
    + "WHERE signal_mass_labeling_category_matches_v1(publication.parent,$4::text[]))"));
  // Every comment under a publication that names the category is added, and a post already kept stays once.
  assert.ok(sql.endsWith("INSERT INTO signal_study_lexicon_matches(study_id,root_id) SELECT $1,comment.root_id FROM comment JOIN named ON named.parent=comment.parent ON CONFLICT DO NOTHING"));
  assert.deepEqual(inserts[0]!.params, ["00000000-0000-4000-8000-000000000001", "00000000-0000-4000-8000-000000000002", "00000000-0000-4000-8000-000000000003", ["seltzer"]]);
});

test("a study with its own lexicon reads that one against the publication, not the brand's", async () => {
  const { calls, database } = fake();
  await matchSignalStudyParentV1(database, study(SIGNAL_STUDY_TB_TEMPLATE_V3_10, { lexicon_terms: ["bubbles", "fizz"] }));
  const inserts = calls.filter(call => call.sql.includes("INSERT INTO signal_study_lexicon_matches"));
  assert.deepEqual(inserts.map(insert => insert.params[3]), [["bubbles", "fizz"]]);
  assert.equal(calls.some(call => call.sql.includes("FROM signal_listening_configurations")), false, "the brand's configuration is not read");
});

test("a study made before r16b-v3.10 adds no comment for its publication", async () => {
  const { calls, database } = fake();
  assert.equal(await matchSignalStudyParentV1(database, study(SIGNAL_STUDY_TB_TEMPLATE_V3_9)), 42);
  assert.equal(calls.some(call => call.sql.includes("INSERT INTO signal_study_lexicon_matches")), false);
});

const source = (kept: SignalStudyV1, planner: string, rows: unknown[]) => {
  // The read of the posts comes first: the one of the motives names the motives of the study inside it.
  const made = fake(call => call.sql.includes("FROM signal_studies WHERE id=$1") ? [kept]
    : call.sql.startsWith("SELECT item.root_id,item.input_digest,item.text") ? (call.params.at(planner === "study_motives_v1" ? -9 : -2) === null ? rows : [])
    : call.sql.includes("FROM signal_study_motives") ? [{ study_id: kept.id, motive_key: "price", wording: { en: { name: "Price", definition: "It costs too much." }, original: { name: "Price", definition: "It costs too much." } },
      layer: "personal", permission: "movable", layer_record: {}, group_keys: [], question_id: 31 }]
    : call.sql.includes("SELECT root_id,question_id::text") ? [] : undefined);
  return { ...made, created: createSignalStudySourceV1(made.database, { id: "00000000-0000-4000-8000-0000000000ff", workspace_id: kept.workspace_id,
    plan: { planner, study_id: kept.id, input_usd_per_mtok: 0.05, pass: 1 } as never }) };
};
const read = (calls: Call[]) => calls.find(call => call.sql.startsWith("SELECT item.root_id,item.input_digest,item.text"))!;
const digest = `sha256:${"0".repeat(64)}`;

test("in a study that counts the thread, the three questions are asked with the publication in front of the comment", async () => {
  const made = source(study(), "study_axes_v1", [
    { root_id: "00000000-0000-4000-8000-0000000000a1", input_digest: digest, text: "They should leave.", parent: "The city approved a new bottling plant." },
    { root_id: "00000000-0000-4000-8000-0000000000a2", input_digest: digest, text: "Seltzer is too expensive.", parent: null }]);
  const items = await (await made.created).next(100);
  assert.ok(read(made.calls).sql.startsWith(`SELECT item.root_id,item.input_digest,item.text,${SIGNAL_STUDY_PARENT_TEXT_SQL_V1} parent FROM (`));
  assert.match(read(made.calls).sql, /item\.root_id=included\.root_id JOIN mentions mention ON mention\.workspace_id=item\.workspace_id AND mention\.id=item\.root_id\s+WHERE/u);
  assert.deepEqual(items.map(item => (item.request as { state: string }).state), [
    "Publication the comment replies to:\nThe city approved a new bottling plant.\n\nComment:\nThey should leave.", "Seltzer is too expensive."]);
  // The answer is kept for the post, under the digest of its own text: what changes is the question, not the post.
  assert.deepEqual(items.map(item => item.input_digest), [digest, digest]);
  assert.equal(items[0]!.questions.length, 3);
});

test("the motives of a study that counts the thread are asked with the publication too", async () => {
  const made = source(study(), "study_motives_v1", [
    { root_id: "00000000-0000-4000-8000-0000000000a1", input_digest: digest, text: "They should leave.", parent: "The city approved a new bottling plant.", candidates: ["price"] }]);
  const items = await (await made.created).next(100);
  assert.ok(read(made.calls).sql.startsWith(`SELECT item.root_id,item.input_digest,item.text,${SIGNAL_STUDY_PARENT_TEXT_SQL_V1} parent,`));
  assert.match(read(made.calls).sql, /item\.root_id=included\.root_id JOIN mentions mention ON mention\.workspace_id=item\.workspace_id AND mention\.id=item\.root_id\s+JOIN signal_listening_answers direction/u);
  assert.equal((items[0]!.request as { state: string }).state, "Publication the comment replies to:\nThe city approved a new bottling plant.\n\nComment:\nThey should leave.");
});

test("a study made before r16b-v3.10 asks on the text alone, with the statement it always ran", async () => {
  const made = source(study(SIGNAL_STUDY_TB_TEMPLATE_V3_9), "study_axes_v1", [{ root_id: "00000000-0000-4000-8000-0000000000a1", input_digest: digest, text: "They should leave." }]);
  const items = await (await made.created).next(100);
  assert.ok(read(made.calls).sql.startsWith("SELECT item.root_id,item.input_digest,item.text FROM ("));
  assert.doesNotMatch(read(made.calls).sql, /raw_metadata/u);
  assert.equal((items[0]!.request as { state: string }).state, "They should leave.");
});
