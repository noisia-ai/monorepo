import test from "node:test";
import assert from "node:assert/strict";
import { signalListeningBaseConfigurationV1, SIGNAL_STUDY_TB_TEMPLATE_V3_13 } from "@noisia/query-engine";
import { quoteSignalStudyAxesV1, readSignalStudiesV1, type SignalStudyCutV1, type SignalStudyV1 } from "./signal-study";
import { SIGNAL_LISTENING_DEFAULT_PRICE_V1 } from "./signal-listening";

/**
 * A study says what its first pass will cost on its real cut, before it asks anything, and goes on without waiting for
 * anybody. Rehearsed on a real brand: for a pass of three questions over 54,864 mentions it said USD 6.77, and the pass
 * of the study that was run had cost USD 5.70 for 53,864.
 */
type Call = { sql: string; params: unknown[] };
const workspace_id = "00000000-0000-4000-8000-000000000002", actor_user_id = "00000000-0000-4000-8000-000000000009";
const configuration = signalListeningBaseConfigurationV1({ category: "wind farms", lexicon_terms: ["wind farm"], candidate_language: "en", defined_topics: [] });
const cut: SignalStudyCutV1 = { voice: "individual", promotion_max: 0.7, exclude_hashtag_only: true, require_category_lexicon: true, start_at: null, end_at: null };
const study = (change: Partial<SignalStudyCutV1> = {}): SignalStudyV1 => ({
  id: "00000000-0000-4000-8000-000000000001", workspace_id, base_map_id: "00000000-0000-4000-8000-000000000003",
  configuration_id: "00000000-0000-4000-8000-000000000004", lexicon_revision: 7, name: "x", methodology: SIGNAL_STUDY_TB_TEMPLATE_V3_13 as never, cut: { ...cut, ...change },
  subject: { kind: "category", name: "The building of wind farms", category: "wind farms", own_brand: "wind farms", competitors: [], alternatives: [] },
  status: "running", step: "created", cap_micro_usd: 20_000_000, spent_micro_usd: 0, state: {}, output: null, error_code: null, receipt: {}, lease_token: null,
  created_at: "", started_at: null, completed_at: null });
const allowed = [{ workspace_status: "active", brand_status: "active", organization_status: "active", brand_same_organization: true, actor_status: "active",
  user_type: "noisia_internal", primary_role: "noisia_admin", same_organization: true, brand_access_level: null }];
function fake(answer: (call: Call) => unknown[] | undefined) {
  const calls: Call[] = [];
  const query = async (sql: string, params: unknown[] = []) => {
    calls.push({ sql, params });
    const given = answer({ sql, params });
    if (given) return { rows: given, rowCount: given.length };
    if (sql.includes("brand_same_organization")) return { rows: allowed };
    if (sql.includes("FROM signal_listening_configurations")) return { rows: [{ configuration }] };
    if (sql.includes("FROM signal_listening_questions")) return { rows: (params[1] as string[]).map((digest, index) => ({ id: String(11 + index), question_digest: digest })) };
    return { rows: [], rowCount: 0 };
  };
  return { calls, database: { query, connect: async () => ({ query, release: () => undefined }) } as never };
}
const sized = (calls: Call[]) => calls.find(call => call.sql.startsWith("SELECT count(*)::int mentions"))!;

test("the quote counts the cut once, with what each mention lacks an answer for and the text that would be sent", async () => {
  const { calls, database } = fake(call => call.sql.startsWith("SELECT count(*)::int mentions") ? [{ mentions: 1000, to_ask: 400, questions: 900, chars: 128_000 }] : undefined);
  const quote = await quoteSignalStudyAxesV1(database, study());
  const read = sized(calls), n = read.params.length - 2;
  // Three questions for a study of consumers; an answer counts only for what the mention reads on the map today.
  assert.deepEqual(read.params.slice(-2), [[11, 12, 13], 3]);
  assert.ok(read.sql.includes(`count(*) FILTER (WHERE answered.n<$${n + 2})::int to_ask,COALESCE(sum($${n + 2}-answered.n),0)::int questions`));
  assert.ok(read.sql.includes(`COALESCE(sum(length(item.text)) FILTER (WHERE answered.n<$${n + 2}),0)::float8 chars`));
  assert.ok(read.sql.replace(/\s+/gu, " ").includes(`CROSS JOIN LATERAL (SELECT count(*)::int n FROM signal_listening_answers answer WHERE answer.workspace_id=$1 AND answer.root_id=item.root_id `
    + `AND answer.question_id=ANY($${n + 1}::bigint[]) AND answer.input_sha=decode(substr(item.input_digest,8),'hex')) answered`));
  assert.equal(read.sql.includes(" JOIN mentions mention ON mention.workspace_id=item.workspace_id AND mention.id=item.root_id") || read.sql.includes("LEAST(COALESCE(length("), false,
    "nothing of a publication is read when the study does not show one");
  const { estimated_micro_usd, quoted_at, ...rest } = quote;
  assert.deepEqual(rest, { contract_version: "signal-study-quote-v1", covers: "questions_pass", cut_mentions: 1000, questions_per_mention: 3, mentions_to_ask: 400, questions_to_ask: 900,
    answers_already_paid: 2100, ceiling_micro_usd: 20_000_000 });
  assert.ok(Number.isFinite(Date.parse(quoted_at)));
  // The listening's estimate: the text asked, thirty tokens a request, and the wording of each question still to ask.
  const least = Math.ceil((128_000 / 3.2 + 400 * 30) * SIGNAL_LISTENING_DEFAULT_PRICE_V1);
  assert.ok(estimated_micro_usd > least, "the wording of the questions is counted too");
  assert.ok(estimated_micro_usd < least * 20);
});

test("a study that shows the publication counts it, a study of position asks four questions, and one with everything answered costs nothing", async () => {
  const thread = fake(call => call.sql.startsWith("SELECT count(*)::int mentions") ? [{ mentions: 10, to_ask: 10, questions: 30, chars: 5_000 }] : undefined);
  await quoteSignalStudyAxesV1(thread.database, study({ or_parent_names_category: true }));
  assert.ok(sized(thread.calls).sql.includes("length(item.text)+LEAST(COALESCE(length(CASE WHEN mention.content_type IN('comment','comments','comentario','comentarios') "
    + "THEN NULLIF(btrim(mention.raw_metadata#>>'{row,context}'),'') END),0),600)"));
  assert.ok(sized(thread.calls).sql.includes(" JOIN mentions mention ON mention.workspace_id=item.workspace_id AND mention.id=item.root_id"));
  const position = fake(call => call.sql.startsWith("SELECT count(*)::int mentions") ? [{ mentions: 10, to_ask: 10, questions: 20, chars: 5_000 }] : undefined);
  const four = await quoteSignalStudyAxesV1(position.database, study({ stance: "position" }));
  // Support, opposition, what it is about and how it is used: ids in the order they are registered and asked.
  assert.deepEqual(sized(position.calls).params.slice(-2), [[11, 14, 12, 13], 4]);
  assert.deepEqual([four.questions_per_mention, four.answers_already_paid], [4, 20]);
  const done = fake(call => call.sql.startsWith("SELECT count(*)::int mentions") ? [{ mentions: 10, to_ask: 0, questions: 0, chars: 0 }] : undefined);
  assert.equal((await quoteSignalStudyAxesV1(done.database, study())).estimated_micro_usd, 0);
});

test("the worker persists a fresh quote before dispatch and skips fully answered axes", async () => {
  const { stepSignalStudyV1 } = await import(new URL("../../services/workers/src/workers/signal-study-job.ts", import.meta.url).href);
  for (const missing of [0, 1]) {
    const kept = study();
    const { calls, database } = fake(({ sql }) => {
      if (sql.includes("FROM signal_studies WHERE id=$1")) return [kept];
      if (sql.startsWith("SELECT count(*)::int mentions")) return [{ mentions: 1, to_ask: missing, questions: missing, chars: 0 }];
      if (sql.startsWith("UPDATE signal_studies SET step=")) return [{}];
      return undefined;
    });
    assert.equal(await stepSignalStudyV1({ database, study: kept, agent: () => assert.fail("unexpected dispatch") }), "continue");
    const writes = calls.filter(call => call.sql.startsWith("UPDATE signal_studies SET step="));
    assert.equal(writes.length, 1);
    assert.equal(writes[0]!.params[2], missing ? "created" : "axes_asked");
    assert.equal(JSON.parse(String(writes[0]!.params[3])).quote.questions_to_ask, missing);
    assert.ok(!calls.some(call => call.sql.includes("INSERT INTO signal_listening_runs")));
  }
});

test("the list of studies carries each one's quote and what the brand's last finished study cost, read as kept", async () => {
  const quote = { contract_version: "signal-study-quote-v1", cut_mentions: 1000, estimated_micro_usd: 123_456 };
  const { calls, database } = fake(call => call.sql.includes("FROM signal_studies WHERE workspace_id=$1 AND NOT receipt ? 'edition_of' AND ($2::uuid IS NULL OR id=$2)") ? [{ id: "a", status: "running", error_code: null, quote },
    { id: "b", status: "completed", error_code: null, quote: null }]
    : call.sql.includes("FROM signal_studies WHERE workspace_id=$1 AND status='completed' AND NOT receipt ? 'edition_of' ORDER BY completed_at DESC LIMIT 1")
      ? [{ study_id: "b", spent_micro_usd: 9_005_000, cut_mentions: 54_864, completed_at: "2026-12-11 23:21:00+00" }] : undefined);
  const read = await readSignalStudiesV1({ database, workspace_id, actor_user_id });
  assert.deepEqual(read.studies.map(item => [item.id, item.quote]), [["a", quote], ["b", null]]);
  assert.deepEqual(read.last_completed, { study_id: "b", spent_micro_usd: 9_005_000, cut_mentions: 54_864, completed_at: "2026-12-11 23:21:00+00" });
  const list = calls.find(call => call.sql.includes("($2::uuid IS NULL OR id=$2)"))!, last = calls.find(call => call.sql.includes("status='completed' AND NOT receipt ? 'edition_of' ORDER BY completed_at DESC LIMIT 1"))!;
  assert.ok(list.sql.includes("state->'quote' quote"));
  // Two columns of what the study kept: no cut is counted and no cost is worked out to show it.
  assert.ok(last.sql.includes("spent_micro_usd::float8 spent_micro_usd,(output#>>'{cut,mentions}')::int cut_mentions"));
  assert.deepEqual(last.params, [workspace_id]);
  // A brand with no finished study says so, and the form shows nothing of a study that does not exist.
  const none = fake(() => undefined);
  assert.equal((await readSignalStudiesV1({ database: none.database, workspace_id, actor_user_id })).last_completed, null);
});
