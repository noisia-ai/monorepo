import test from "node:test";
import assert from "node:assert/strict";
import { compileSignalListeningConfigurationV1, signalListeningBaseConfigurationV1, validateSignalListeningConfigurationV1, SIGNAL_STUDY_PAGE_PATTERN_V1,
  SIGNAL_STUDY_TB_TEMPLATE_V3_10, SIGNAL_STUDY_TB_TEMPLATE_V3_11 } from "@noisia/query-engine";
import { countSignalStudyCutV1, countSignalStudyMarketV1, readSignalStudyBrandMarketV1, readSignalStudyMarketLabelsV1, type SignalStudyCutV1, type SignalStudyV1 } from "./signal-study";

type Call = { sql: string; params: unknown[] };
const base = signalListeningBaseConfigurationV1({ category: "sparkling water", lexicon_terms: ["seltzer"], candidate_language: "en", defined_topics: [] });
const where = { key: "where_from", text: "Where is this mention from?", scope: "all" as const, active: true, origin: "brand_os" as const, human_locked: false, role: "market" as const,
  options: [{ key: "home", definition: "From New Zealand.", country: "NZ" }, { key: "next_door", definition: "From Australia.", country: "AU" }, { key: "other", definition: "From anywhere else." }] };
const withMarket = validateSignalListeningConfigurationV1({ ...base, questions: [where] });
const whereDigest = compileSignalListeningConfigurationV1(withMarket).choices[0]!.question_digest;
/** A database that answers by the shape of the statement and keeps every statement it was sent. The brand's market
 * question is the workspace's question 77 when `known`. */
function fake(configuration: unknown, known = true, answer: (call: Call) => unknown[] | undefined = () => undefined) {
  const calls: Call[] = [];
  const query = async (sql: string, params: unknown[] = []) => {
    calls.push({ sql, params });
    const given = answer({ sql, params });
    if (given) return { rows: given, rowCount: given.length };
    if (sql.includes("FROM signal_listening_configurations")) return { rows: [{ configuration }] };
    if (sql.includes("FROM signal_listening_questions")) return { rows: (params[1] as string[]).flatMap((digest, index) =>
      digest === whereDigest ? (known ? [{ id: "77", question_digest: digest }] : []) : [{ id: String(11 + index), question_digest: digest }]) };
    return { rows: [{ roots: 5 }], rowCount: 0 };
  };
  return { calls, database: { query, connect: async () => ({ query, release: () => undefined }) } as never };
}
const pages = { "tiktok.com/@kiwi": "NZ" };
/** A study with the brand's countries (`brand`: the country is a label) or the request's (`request`: the market cuts). */
const study = (template: typeof SIGNAL_STUDY_TB_TEMPLATE_V3_11, source: "brand" | "request", state: Record<string, unknown> = {}): SignalStudyV1 => {
  const { market, base: _base, ...rules } = template.rules.cut;
  return { id: "00000000-0000-4000-8000-000000000001", workspace_id: "00000000-0000-4000-8000-000000000002", base_map_id: "00000000-0000-4000-8000-000000000003",
    configuration_id: "00000000-0000-4000-8000-000000000004", lexicon_revision: 7, name: "x", methodology: template as never,
    cut: { ...rules, start_at: null, end_at: null, market: { ...market, countries: ["NZ"], names: ["New Zealand"], source } } as SignalStudyCutV1,
    subject: { kind: "category", name: "sparkling water", category: "sparkling water", own_brand: "Brand One", competitors: [], alternatives: [] },
    status: "running", step: "created", cap_micro_usd: 1, spent_micro_usd: 0, state: { market_pages: pages, ...state }, output: null, error_code: null, receipt: {}, lease_token: null,
    created_at: "", started_at: null, completed_at: null };
};
const counted = (calls: Call[]) => calls.find(call => call.sql.startsWith("SELECT count(*)::int roots FROM ("))!;
const brandColumn = /\(\$(\d+)::jsonb->>\(SELECT answer\.choice FROM signal_listening_answers answer\s+JOIN signal_mass_labeling_items own ON own\.workspace_id=\$1 AND own\.map_id=\$2 AND own\.root_id=mention\.id\s+WHERE answer\.question_id=\$(\d+) AND answer\.root_id=mention\.id AND answer\.workspace_id=\$1 AND answer\.input_sha=decode\(substr\(own\.input_digest,8\),'hex'\)\)\) brand,NULLIF\(upper\(btrim\(mention\.country\)\),''\) provider/u;

test("the brand's market question is read by a study of r16b-v3.11 when the brand has one and the listening asked it", async () => {
  const made = fake(withMarket);
  assert.deepEqual(await readSignalStudyBrandMarketV1(made.database, study(SIGNAL_STUDY_TB_TEMPLATE_V3_11, "brand")),
    { key: "where_from", question_id: 77, countries: { home: "NZ", next_door: "AU" } }, "an option without a country places nobody");
  // A brand without such a question, or one the listening never asked, leaves the study as it was.
  assert.equal(await readSignalStudyBrandMarketV1(fake(base).database, study(SIGNAL_STUDY_TB_TEMPLATE_V3_11, "brand")), null);
  assert.equal(await readSignalStudyBrandMarketV1(fake(withMarket, false).database, study(SIGNAL_STUDY_TB_TEMPLATE_V3_11, "brand")), null);
  // An earlier template does not read it and does not look for it.
  const earlier = fake(withMarket);
  assert.equal(await readSignalStudyBrandMarketV1(earlier.database, study(SIGNAL_STUDY_TB_TEMPLATE_V3_10 as never, "brand")), null);
  assert.equal(earlier.calls.length, 0);
});

test("where the country is a label, the brand's answer places a post before the provider and the page, and fewer posts are left to ask", async () => {
  const { calls, database } = fake(withMarket);
  await countSignalStudyCutV1(database, study(SIGNAL_STUDY_TB_TEMPLATE_V3_11, "brand"));
  const call = counted(calls);
  assert.match(call.sql, /SELECT consumer\.root_id,COALESCE\(place\.brand,place\.provider,place\.page_country\) IS NULL ask_market FROM/u);
  const column = brandColumn.exec(call.sql)!;
  assert.ok(column, "the answer is read for the text the post has today, and its option gives the country");
  // Its two parameters come after the ones the statement already had: nothing before them moves.
  const [countries, question] = [Number(column[1]), Number(column[2])];
  assert.deepEqual([question, countries], [call.params.length - 1, call.params.length]);
  assert.deepEqual(call.params.slice(-4), [SIGNAL_STUDY_PAGE_PATTERN_V1, JSON.stringify(pages), 77, JSON.stringify({ home: "NZ", next_door: "AU" })]);
});

test("where the request named the countries, the brand's answer decides who stays before the provider does", async () => {
  const local = { pages: ["tiktok.com/@local"], terms: ["seltzer"], known: { pages: 4, terms: 2 } };
  const { calls, database } = fake(withMarket);
  await countSignalStudyCutV1(database, study(SIGNAL_STUDY_TB_TEMPLATE_V3_11, "request", { market_local: local }));
  const call = counted(calls), place = "COALESCE\\(place\\.brand,place\\.provider,place\\.page_country\\)";
  assert.match(call.sql, new RegExp(`\\(${place}=ANY\\(\\$11::text\\[\\]\\) OR \\(${place} IS NULL`, "u"));
  const column = brandColumn.exec(call.sql)!;
  assert.deepEqual([Number(column[2]), Number(column[1])], [call.params.length - 1, call.params.length]);
  assert.deepEqual(call.params.slice(-4), [JSON.stringify({ "tiktok.com/@local": true }), ["seltzer"], 77, JSON.stringify({ home: "NZ", next_door: "AU" })]);
});

test("a brand without a market question, and a study made before r16b-v3.11, run the statement they always ran", async () => {
  for (const [configuration, template] of [[base, SIGNAL_STUDY_TB_TEMPLATE_V3_11], [withMarket, SIGNAL_STUDY_TB_TEMPLATE_V3_10]] as const) {
    const { calls, database } = fake(configuration);
    await countSignalStudyCutV1(database, study(template as never, "brand"));
    const call = counted(calls);
    assert.match(call.sql, /SELECT consumer\.root_id,COALESCE\(place\.provider,place\.page_country\) IS NULL ask_market FROM/u);
    assert.doesNotMatch(call.sql, /place\.brand|answer\.choice/u);
    assert.deepEqual(call.params.slice(-2), [SIGNAL_STUDY_PAGE_PATTERN_V1, JSON.stringify(pages)]);
  }
});

test("the receipt of the market says how many posts the brand's question placed, in the market and elsewhere", async () => {
  // Grouped rows of the cut before its market: the brand's question places 40 at home and 9 abroad; the provider 10 more
  // at home; a page 3; and 8 nobody places.
  const rows = [{ brand: "NZ", provider: null, page_country: null, home: true, choice: null, sure: null, roots: 30 }, { brand: "NZ", provider: "AU", page_country: null, home: true, choice: null, sure: null, roots: 10 },
    { brand: "AU", provider: "NZ", page_country: null, home: false, choice: null, sure: null, roots: 9 }, { brand: null, provider: "NZ", page_country: null, home: true, choice: null, sure: null, roots: 10 },
    { brand: null, provider: null, page_country: "NZ", home: true, choice: null, sure: null, roots: 3 }, { brand: null, provider: null, page_country: null, home: null, choice: "no_signal", sure: true, roots: 8 }];
  const { calls, database } = fake(withMarket, true, call => call.sql.startsWith("SELECT place.brand,place.provider,place.page_country") ? rows : undefined);
  const receipt = (await countSignalStudyMarketV1(database, study(SIGNAL_STUDY_TB_TEMPLATE_V3_11, "brand")))!;
  assert.deepEqual(receipt.brand_question, { key: "where_from", in_market: 40, elsewhere: 9 });
  // What the brand's question places is counted with what the provider places; the question disagreeing with the
  // provider wins, on either side.
  assert.deepEqual([receipt.stayed.provider, receipt.stayed.page, receipt.stayed.placed_elsewhere, receipt.stayed.no_signal], [50, 3, 9, 8]);
  assert.deepEqual(receipt.left_countries, { AU: 9 });
  const call = calls.find(item => item.sql.startsWith("SELECT place.brand,place.provider,place.page_country"))!;
  assert.match(call.sql, /COALESCE\(place\.brand,place\.provider,place\.page_country\)=ANY\(\$\d+::text\[\]\) home/u);
  assert.match(call.sql, /GROUP BY 1,2,3,4,5,6$/u);
  assert.deepEqual(call.params.slice(-2), [77, JSON.stringify({ home: "NZ", next_door: "AU" })]);
});

test("the label of each post carries the country the brand's question gave it", async () => {
  const { calls, database } = fake(withMarket, true, call => call.sql.startsWith("SELECT included.root_id,place.brand,place.provider") ? [] : undefined);
  await readSignalStudyMarketLabelsV1(database, study(SIGNAL_STUDY_TB_TEMPLATE_V3_11, "brand"));
  const call = calls.find(item => item.sql.startsWith("SELECT included.root_id,place.brand,place.provider"))!;
  assert.match(call.sql, /COALESCE\(place\.brand,place\.provider,place\.page_country\)=ANY\(\$\d+::text\[\]\) placed_in_market/u);
  assert.ok(brandColumn.test(call.sql));
  assert.deepEqual(call.params.slice(-2), [77, JSON.stringify({ home: "NZ", next_door: "AU" })]);
});
