import test from "node:test";
import assert from "node:assert/strict";
import { compileSignalListeningConfigurationV1, signalListeningBaseConfigurationV1, validateSignalListeningConfigurationV1, SIGNAL_STUDY_TB_TEMPLATE_V3_6 } from "@noisia/query-engine";
import { readSignalStudyBrandAnswersV1, type SignalStudyCutV1, type SignalStudyV1 } from "./signal-study";

type Call = { sql: string; params: unknown[] };
const base = signalListeningBaseConfigurationV1({ category: "sparkling water", lexicon_terms: ["seltzer"], candidate_language: "en", defined_topics: [] });
const question = (key: string, options: string[], active = true) => ({ key, text: `Question ${key}?`, options: options.map(option => ({ key: option, definition: `It is ${option}.` })),
  scope: "all" as const, active, origin: "brand_os" as const, human_locked: false });
const withQuestions = validateSignalListeningConfigurationV1({ ...base, questions: [question("who_speaks", ["citizen", "outlet"]), question("where", ["home", "abroad"]),
  question("retired", ["yes", "no"], false)] });
const digests = compileSignalListeningConfigurationV1(withQuestions).choices.map(choice => choice.question_digest);
/** A database that answers by the shape of the statement and keeps every statement it was sent. */
function fake(configuration: unknown, known: string[], answers: unknown[] = []) {
  const calls: Call[] = [];
  const query = async (sql: string, params: unknown[] = []) => {
    calls.push({ sql, params });
    if (sql.includes("FROM signal_listening_configurations")) return { rows: [{ configuration }] };
    if (sql.includes("FROM signal_listening_questions")) return { rows: (params[1] as string[]).flatMap((digest, index) => known.includes(digest) ? [{ id: String(41 + index), question_digest: digest }] : []) };
    if (sql.startsWith("SELECT item.root_id,answer.question_id::float8 question_id,answer.choice")) return { rows: answers };
    return { rows: [{ roots: 5 }], rowCount: 0 };
  };
  return { calls, database: { query, connect: async () => ({ query, release: () => undefined }) } as never };
}
const study = (): SignalStudyV1 => ({
  id: "00000000-0000-4000-8000-000000000001", workspace_id: "00000000-0000-4000-8000-000000000002", base_map_id: "00000000-0000-4000-8000-000000000003",
  configuration_id: "00000000-0000-4000-8000-000000000004", lexicon_revision: 7, name: "x", methodology: SIGNAL_STUDY_TB_TEMPLATE_V3_6 as never,
  cut: { ...SIGNAL_STUDY_TB_TEMPLATE_V3_6.rules.cut, start_at: null, end_at: null } as SignalStudyCutV1,
  subject: { kind: "category", name: "sparkling water", category: "sparkling water", own_brand: "Brand One", competitors: [], alternatives: [] },
  status: "running", step: "checked", cap_micro_usd: 1, spent_micro_usd: 0, state: {}, output: null, error_code: null, receipt: {}, lease_token: null,
  created_at: "", started_at: null, completed_at: null });
const asked = [{ key: "where", options: ["abroad", "home"] }, { key: "who_speaks", options: ["citizen", "outlet"] }];
const read = (calls: Call[]) => calls.find(call => call.sql.startsWith("SELECT item.root_id,answer.question_id::float8 question_id,answer.choice"));

test("the brand's active questions are read for the posts of the cut from the answers the listening has, for the same text", async () => {
  const { calls, database } = fake(withQuestions, digests, [
    { root_id: "00000000-0000-4000-8000-0000000000a1", question_id: 41, choice: "home" }, { root_id: "00000000-0000-4000-8000-0000000000a1", question_id: 42, choice: "citizen" },
    { root_id: "00000000-0000-4000-8000-0000000000a2", question_id: 42, choice: "outlet" }]);
  const result = await readSignalStudyBrandAnswersV1(database, study());
  // The question the brand switched off is not one the study shows. Questions and options come in the order the
  // configuration keeps them, by key.
  assert.deepEqual(result.questions, asked);
  assert.deepEqual(result.rows, [
    { root_id: "00000000-0000-4000-8000-0000000000a1", question_key: "where", choice: "home" }, { root_id: "00000000-0000-4000-8000-0000000000a1", question_key: "who_speaks", choice: "citizen" },
    { root_id: "00000000-0000-4000-8000-0000000000a2", question_key: "who_speaks", choice: "outlet" }]);
  const call = read(calls)!;
  assert.match(call.sql, /FROM \(SELECT .*\) included JOIN signal_mass_labeling_items item ON item\.workspace_id=\$1 AND item\.map_id=\$2 AND item\.root_id=included\.root_id/su);
  assert.match(call.sql, /answer\.input_sha=decode\(substr\(item\.input_digest,8\),'hex'\)/u, "only an answer given for the text the post has today");
  assert.deepEqual(call.params.at(-1), [41, 42]);
  assert.equal(calls.some(call => /INSERT|UPDATE|DELETE/u.test(call.sql)), false, "nothing is written and nothing is asked");
});

test("for an export, the answers of every post of the study's map are read, not only those of its cut", async () => {
  const { calls, database } = fake(withQuestions, digests, []);
  await readSignalStudyBrandAnswersV1(database, study(), { whole_map: true });
  const call = read(calls)!;
  assert.ok(call.sql.includes("FROM (SELECT root_id FROM signal_mass_labeling_items WHERE workspace_id=$1 AND map_id=$2) included"));
  assert.deepEqual(call.params, ["00000000-0000-4000-8000-000000000002", "00000000-0000-4000-8000-000000000003", [41, 42]]);
});

test("a question the listening never asked gives no rows, and a brand without questions reads nothing", async () => {
  const never = fake(withQuestions, []);
  assert.deepEqual(await readSignalStudyBrandAnswersV1(never.database, study()), { questions: asked, rows: [] });
  assert.equal(read(never.calls), undefined);
  const none = fake(base, []);
  assert.deepEqual(await readSignalStudyBrandAnswersV1(none.database, study()), { questions: [], rows: [] });
  assert.equal(none.calls.some(call => call.sql.includes("FROM signal_listening_questions")), false);
});
