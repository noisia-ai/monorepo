import test from "node:test";
import assert from "node:assert/strict";
import type { SignalStudyCutV1, SignalStudyV1 } from "@noisia/db";
import { signalListeningBaseConfigurationV1, SIGNAL_STUDY_TB_TEMPLATE_V3_9, SIGNAL_STUDY_TB_TEMPLATE_V3_10, SIGNAL_STUDY_TB_TEMPLATE_V3_12 } from "@noisia/query-engine";
import { stepSignalStudyV1 } from "./signal-study-job";

type Call = { sql: string; params: unknown[] };
const configuration = signalListeningBaseConfigurationV1({ category: "sparkling water", lexicon_terms: ["seltzer"], candidate_language: "en", defined_topics: [] });
/** The cut of a template without its market and its base: neither is what these tests are about. */
const cutOf = (template: typeof SIGNAL_STUDY_TB_TEMPLATE_V3_10, extra: Partial<SignalStudyCutV1> = {}): SignalStudyCutV1 => {
  const { market: _market, base: _base, ...rules } = template.rules.cut;
  return { ...rules, start_at: null, end_at: null, ...extra } as SignalStudyCutV1;
};
const study = (cut: SignalStudyCutV1, state: Record<string, unknown>, template = SIGNAL_STUDY_TB_TEMPLATE_V3_10): SignalStudyV1 => ({
  id: "00000000-0000-4000-8000-000000000001", workspace_id: "00000000-0000-4000-8000-000000000002", base_map_id: "00000000-0000-4000-8000-000000000003",
  configuration_id: "00000000-0000-4000-8000-000000000004", lexicon_revision: 7, name: "x", methodology: template as never, cut,
  subject: { kind: "category", name: "sparkling water", category: "sparkling water", own_brand: "Brand One", competitors: [], alternatives: [] },
  status: "running", step: "created", cap_micro_usd: 12_000_000, spent_micro_usd: 0, state, output: null, error_code: null, receipt: {},
  lease_token: "00000000-0000-4000-8000-0000000000aa", created_at: "", started_at: null, completed_at: null });
/** A database that holds the study and says the study keeps `held` posts whenever it is asked. No loop has finished. */
function fake(kept: SignalStudyV1, held: number) {
  const calls: Call[] = [];
  const query = async (sql: string, params: unknown[] = []) => {
    calls.push({ sql, params });
    if (sql.includes("FROM signal_studies WHERE id=$1")) return { rows: [kept], rowCount: 1 };
    if (sql.includes("FROM signal_listening_configurations")) return { rows: [{ configuration }], rowCount: 1 };
    if (sql.includes("max(ordinal)")) return { rows: [{ last: 10 }], rowCount: 1 };
    if (sql.includes("count(*)::int matched")) return { rows: [{ matched: held }], rowCount: 1 };
    return { rows: [], rowCount: 1 };
  };
  return { calls, database: { query, connect: async () => ({ query, release: () => undefined }) } as never };
}
const step = async (kept: SignalStudyV1, held: number) => {
  const made = fake(kept, held);
  assert.equal(await stepSignalStudyV1({ database: made.database, study: kept, agent: {} as never }), "continue");
  const advanced = made.calls.filter(call => call.sql.startsWith("UPDATE signal_studies SET step=$3,state=state||$4::jsonb"));
  assert.equal(advanced.length, 1, "one part per step, kept when it ends");
  assert.equal(advanced[0]!.params[2], "created");
  const inserts = made.calls.filter(call => call.sql.includes("INSERT INTO signal_study_lexicon_matches")).map(call => call.sql);
  return { patch: JSON.parse(advanced[0]!.params[3] as string) as Record<string, unknown>, inserts };
};
const fromLexicon = /signal_mass_labeling_category_matches lexical/u, fromParent = /raw_metadata#>>'\{row,context\}'/u;

test("a study that counts the thread works its cut out in three parts and says what each added", async () => {
  const cut = cutOf(SIGNAL_STUDY_TB_TEMPLATE_V3_10);
  // First the posts the lexicon names. The cut is not whole yet: nothing says how many it holds.
  const first = await step(study(cut, {}), 100);
  assert.deepEqual(first.patch, { scope_lexicon: 100 });
  assert.ok(first.inserts.length === 1 && fromLexicon.test(first.inserts[0]!));
  // Then the comments under a publication that names the category: 60 more.
  const second = await step(study(cut, { scope_lexicon: 100 }), 160);
  assert.deepEqual(second.patch, { scope_parent: { added: 60 } });
  assert.ok(second.inserts.length === 1 && fromParent.test(second.inserts[0]!));
  // Then the topics of the category. No loop has finished on this map, so they add nothing, and the study says so. What
  // they would have added is counted over the two parts before, not over the lexicon alone.
  const third = await step(study(cut, { scope_lexicon: 100, scope_parent: { added: 60 } }), 160);
  assert.deepEqual(third.patch, { lexicon_matched: 160, category_topics: null });
  assert.equal(third.inserts.length, 0);
});

test("without the topics of the category the cut is whole once the comments of its publications are in", async () => {
  const { or_category_topic: _topics, ...cut } = cutOf(SIGNAL_STUDY_TB_TEMPLATE_V3_10, { lexicon_terms: ["bubbles"] });
  const first = await step(study(cut, {}), 100);
  assert.deepEqual(first.patch, { scope_lexicon: 100 }, "not whole yet: the comments are still to come");
  const second = await step(study(cut, { scope_lexicon: 100 }), 130);
  assert.deepEqual(second.patch, { scope_parent: { added: 30 }, lexicon_matched: 130 });
});

test("a study made before r16b-v3.10 goes from its lexicon to the topics of the category, as it did", async () => {
  const cut = cutOf(SIGNAL_STUDY_TB_TEMPLATE_V3_9 as never);
  const second = await step(study(cut, { scope_lexicon: 100 }, SIGNAL_STUDY_TB_TEMPLATE_V3_9 as never), 100);
  assert.deepEqual(second.patch, { lexicon_matched: 100, category_topics: null });
  assert.equal(second.inserts.length, 0);
});

test("a study that leaves out what is outside the brand's subject does it last, once, and says when no reviewed map could tell", async () => {
  const cut = cutOf(SIGNAL_STUDY_TB_TEMPLATE_V3_12 as never);
  // The three parts that add are done: the last one takes out. No loop has finished on this map, so nothing leaves.
  const last = await step(study(cut, { scope_lexicon: 100, scope_parent: { added: 60 }, lexicon_matched: 160, category_topics: null }, SIGNAL_STUDY_TB_TEMPLATE_V3_12 as never), 160);
  assert.deepEqual(last.patch, { scope_outside: null, lexicon_matched: 160 });
  assert.equal(last.inserts.length, 0);
  // It is not the first part: a study that has not worked out what it adds does that first.
  const first = await step(study(cut, {}, SIGNAL_STUDY_TB_TEMPLATE_V3_12 as never), 100);
  assert.deepEqual(first.patch, { scope_lexicon: 100 });
});
