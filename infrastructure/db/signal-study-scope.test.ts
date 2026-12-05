import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { signalListeningBaseConfigurationV1, SIGNAL_STUDY_PAGE_PATTERN_V1, SIGNAL_STUDY_DEFAULT_TEMPLATE_V1, SIGNAL_STUDY_TB_TEMPLATE_V3_5, SIGNAL_STUDY_TB_TEMPLATE_V3_6,
  SIGNAL_STUDY_TB_TEMPLATE_V3_7 } from "@noisia/query-engine";
import { countSignalStudyCutV1, countSignalStudyMarketProviderV1, countSignalStudyMarketV1, matchSignalStudyCategoryTopicsV1, matchSignalStudyScopeLexiconV1, placeSignalStudyMarketPagesV1, recountSignalStudyV1,
  setAsideSignalStudyMotivesV1, type SignalStudyCutV1, type SignalStudyV1 } from "./signal-study";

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
  // The template's market without countries leaves nothing out for its country: the statement has no market in it.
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

const market = { page_min_known: 2, page_min_share: 0.8, elsewhere_min: 0.7, mismatch_max_share: 0.5, mismatch_min_known: 20, countries: ["NZ"], names: ["New Zealand"] };
const placedStudy = (): SignalStudyV1 => ({ ...scoped(), cut: { ...scoped().cut, market }, state: { market_pages: { "facebook.com/somepage": "PT", "x.com/someone": "NZ" } } });

test("a study with a market leaves out posts placed elsewhere by the provider, their page or their speaker, and says which ones to ask", async () => {
  const { calls, database } = fake();
  await countSignalStudyCutV1(database, placedStudy());
  const call = counted(calls);
  assert.match(call.sql, /SELECT consumer\.root_id,COALESCE\(place\.provider,place\.page_country\) IS NULL ask_market FROM/u);
  assert.match(call.sql, /NULLIF\(upper\(btrim\(mention\.country\)\),''\) provider/u);
  assert.match(call.sql, /\$13::jsonb->>regexp_replace\(lower\(array_to_string\(regexp_match\(mention\.url,\$12,'i'\),'\/'\)\),'\^twitter\\\.com\/','x\.com\/'\) page_country/u);
  assert.match(call.sql, /market\.question_id=\$14 AND market\.root_id=consumer\.root_id AND market\.workspace_id=\$1\s+AND market\.input_sha=decode\(substr\(placed\.input_digest,8\),'hex'\)/u);
  // Only an answer at or above the line that the speaker is elsewhere leaves a post out.
  assert.match(call.sql, /\(COALESCE\(place\.provider,place\.page_country\)=ANY\(\$11::text\[\]\) OR \(COALESCE\(place\.provider,place\.page_country\) IS NULL\s+AND \(market\.choice IS DISTINCT FROM 'elsewhere' OR market\.probability<\$15::real\)\)\)/u);
  // The question of the market is the third digest looked up: the fake gives it id 13.
  assert.deepEqual(call.params.slice(10), [["NZ"], SIGNAL_STUDY_PAGE_PATTERN_V1, JSON.stringify({ "facebook.com/somepage": "PT", "x.com/someone": "NZ" }), 13, 0.7]);
});

test("pages are placed once, from the posts that carry a country, and only those that also hold posts without one are kept", async () => {
  const { calls, database } = fake(call => call.sql.includes("WITH known AS MATERIALIZED") ? [
    { page: "facebook.com/somepage", country: "PT", known: 9 }, { page: "x.com/someone", country: "NZ", known: 2 }, { page: "tiktok.com/@mixed", country: null, known: 5 }] : undefined);
  assert.deepEqual(await placeSignalStudyMarketPagesV1(database, placedStudy()), { pages: { "facebook.com/somepage": "PT", "x.com/someone": "NZ" },
    placement: { known_pages: 3, placed_pages: 2, in_market_pages: 1 } });
  const call = calls.find(item => item.sql.includes("WITH known AS MATERIALIZED"))!;
  assert.deepEqual(call.params, ["00000000-0000-4000-8000-000000000002", SIGNAL_STUDY_PAGE_PATTERN_V1, 2, 0.8]);
  assert.match(call.sql, /wanted AS MATERIALIZED \(SELECT DISTINCT .* NULLIF\(btrim\(country\),''\) IS NULL/su);
  // twitter.com and x.com are one network: an account is one page under either name.
  assert.equal(call.sql.match(/regexp_replace\(lower\(array_to_string\(regexp_match\(url,\$2,'i'\),'\/'\)\),'\^twitter\\\.com\/','x\.com\/'\)/gu)?.length, 2);
  assert.equal(await placeSignalStudyMarketPagesV1(fake().database, scoped()), null, "without countries nothing is placed");
});

test("the receipt of the market counts every post of the cut before it, by where it was placed and why it stayed or left", async () => {
  const placed = (provider: string | null, page_country: string | null, choice: string | null, roots: number, sure: boolean | null = null) => ({ provider, page_country, choice, roots,
    sure, home: provider ?? page_country ? (provider ?? page_country) === "NZ" : null });
  const rows = [placed("NZ", null, null, 10), placed("PT", null, null, 4), placed(null, "NZ", null, 3), placed(null, "PT", null, 2), placed("AU", "NZ", null, 1),
    placed(null, null, "elsewhere", 5, true), placed(null, null, "elsewhere", 9, false), placed(null, null, "in_market", 6), placed(null, null, "no_signal", 7), placed(null, null, null, 8)];
  const { calls, database } = fake(call => call.sql.includes("SELECT place.provider,place.page_country,COALESCE") ? rows : undefined);
  const receipt = await countSignalStudyMarketV1(database, { ...placedStudy(), state: { ...placedStudy().state, market_placement: { placed_pages: 2 },
    market_provider: { placed: 17, elsewhere: 5 } } });
  assert.deepEqual(receipt, { countries: ["NZ"], names: ["New Zealand"], page_min_known: 2, page_min_share: 0.8, elsewhere_min: 0.7,
    stayed: { provider: 10, page: 3, in_market: 6, no_signal: 7, elsewhere_unsure: 9, not_asked: 8 },
    left: { provider: 5, page: 2, elsewhere: 5 }, left_countries: { PT: 6, AU: 1 }, pages: { placed_pages: 2 }, provider: { placed: 17, elsewhere: 5 },
    source: "brand", confirmed: false });
  // A study that went on because its request named the countries says so, with what the provider placed when it started.
  const named = { ...placedStudy(), cut: { ...placedStudy().cut, market: { ...market, source: "request" as const } },
    state: { ...placedStudy().state, market_provider: { placed: 40, elsewhere: 31 }, market_confirmed: true } };
  const confirmed = (await countSignalStudyMarketV1(fake(call => call.sql.includes("SELECT place.provider,place.page_country,COALESCE") ? rows : undefined).database, named))!;
  assert.deepEqual([confirmed.source, confirmed.confirmed, confirmed.provider], ["request", true, { placed: 40, elsewhere: 31 }]);
  const call = calls.find(item => item.sql.includes("SELECT place.provider,place.page_country,COALESCE"))!;
  assert.match(call.sql, /COALESCE\(place\.provider,place\.page_country\)=ANY\(\$11::text\[\]\) home/u);
  // Counted over the cut without its market: the cut's own statement has no market in it, and its parameters come first.
  assert.doesNotMatch(call.sql.split(") included")[0]!, /ask_market/u);
  assert.match(call.sql, /market\.probability>=\$15::real sure/u);
  assert.equal(call.params.length, 15);
  assert.equal(await countSignalStudyMarketV1(fake().database, scoped()), null);
});

test("the posts the provider places are counted over the cut before its market, to tell a market that is not the study's", async () => {
  const { calls, database } = fake(call => call.sql.startsWith("SELECT count(*)::int placed") ? [{ placed: 40, elsewhere: 31 }] : undefined);
  assert.deepEqual(await countSignalStudyMarketProviderV1(database, placedStudy()), { placed: 40, elsewhere: 31 });
  const call = calls.find(item => item.sql.startsWith("SELECT count(*)::int placed"))!;
  assert.match(call.sql, /count\(\*\) FILTER \(WHERE NOT provider=ANY\(\$11::text\[\]\)\)::int elsewhere/u);
  assert.match(call.sql, /WHERE provider IS NOT NULL/u);
  assert.doesNotMatch(call.sql, /ask_market|page_country/u, "only the provider's country counts here");
  assert.deepEqual(call.params.at(-1), ["NZ"]);
  assert.equal(await countSignalStudyMarketProviderV1(fake().database, scoped()), null, "without countries there is nothing to tell");
});

test("a study made with r16b-v3.6 before it counted a market is counted again with today's v3.6, without a market", async () => {
  const plain = JSON.parse(JSON.stringify(SIGNAL_STUDY_TB_TEMPLATE_V3_6)) as typeof SIGNAL_STUDY_TB_TEMPLATE_V3_6;
  const { market: _market, ...cutRules } = plain.rules.cut;
  const earlier = { ...plain, axes: plain.axes.filter(axis => axis.role !== "market"), rules: { ...plain.rules, cut: cutRules } };
  const source: SignalStudyV1 = { ...study({ ...brandCut, also_voices: { unknown: 0.7 }, or_category_topic: true }, earlier as never), status: "completed", step: "published", state: { groups: [] } };
  const answers = (call: Call) => call.sql.includes("brand_same_organization") ? [{ workspace_status: "active", brand_status: "active", organization_status: "active",
    brand_same_organization: true, actor_status: "active", user_type: "noisia_internal", primary_role: "noisia_admin", same_organization: true, brand_access_level: null }]
    : call.sql.includes("receipt->>'idempotency_key'") ? [] : call.sql.includes("status='completed'") ? [source] : undefined;
  const args = { workspace_id: source.workspace_id, actor_user_id: "00000000-0000-4000-8000-000000000009", source_study_id: source.id, name: "again",
    cap_micro_usd: 2_000_000, idempotency_key: "recount-of-a-v3-6-study-without-market" };
  const { calls, database } = fake(answers);
  assert.equal((await recountSignalStudyV1({ database, ...args, template: SIGNAL_STUDY_TB_TEMPLATE_V3_6 })).replayed, false);
  const insert = calls.find(call => call.sql.startsWith("INSERT INTO signal_studies"))!;
  assert.equal(JSON.parse(insert.params[8] as string).market, undefined, "the count keeps the cut it ran with: no market");
  // A study that counted a market keeps comparing it: another rule of the market is another count.
  const withMarket: SignalStudyV1 = { ...source, methodology: SIGNAL_STUDY_TB_TEMPLATE_V3_6 as never, cut: { ...source.cut, market } };
  const other = JSON.parse(JSON.stringify(SIGNAL_STUDY_TB_TEMPLATE_V3_6));
  other.rules.cut.market.page_min_known = 3;
  const again = fake(call => call.sql.includes("status='completed'") ? [withMarket] : answers(call));
  await assert.rejects(recountSignalStudyV1({ database: again.database, ...args, template: other }),
    (error: { code?: string }) => error.code === "study_recount_questions_differ");
});

test("a study whose request names no template is made with the default one, r16b-v3.7", () => {
  assert.equal(SIGNAL_STUDY_DEFAULT_TEMPLATE_V1.version, "r16b-v3.7");
  // The request falls back to that constant and to no other template.
  const source = readFileSync(new URL("./signal-study.ts", import.meta.url), "utf8");
  assert.match(source, /validateSignalStudyTemplateV1\(args\.template \?\? SIGNAL_STUDY_DEFAULT_TEMPLATE_V1\)/u);
  assert.doesNotMatch(source, /args\.template \?\? SIGNAL_STUDY_TB_TEMPLATE_/u);
});

test("a study is counted again with a lower line of membership when nothing else differs, and its receipt says what moved", async () => {
  const source: SignalStudyV1 = { ...study({ ...brandCut, also_voices: { unknown: 0.7 }, or_category_topic: true, market }, SIGNAL_STUDY_TB_TEMPLATE_V3_6),
    status: "completed", step: "published", state: { groups: [], market_provider: { placed: 40, elsewhere: 31 }, market_confirmed: true,
      motive_support: { kept: ["price"], too_small: [{ motive_key: "habit", mentions: 12, threshold: 21 }], merged: [{ motive_key: "cost", into: "price" }] } } };
  const answers = (call: Call) => call.sql.includes("brand_same_organization") ? [{ workspace_status: "active", brand_status: "active", organization_status: "active",
    brand_same_organization: true, actor_status: "active", user_type: "noisia_internal", primary_role: "noisia_admin", same_organization: true, brand_access_level: null }]
    : call.sql.includes("receipt->>'idempotency_key'") ? [] : call.sql.includes("status='completed'") ? [source] : undefined;
  const args = { workspace_id: source.workspace_id, actor_user_id: "00000000-0000-4000-8000-000000000009", source_study_id: source.id, name: "again",
    cap_micro_usd: 2_000_000, idempotency_key: "recount-with-a-lower-line-of-membership" };
  // r16b-v3.7 is r16b-v3.6 with that line at 0.70: the count is made, with the new template and the answers already paid.
  const { calls, database } = fake(answers);
  assert.equal((await recountSignalStudyV1({ database, ...args, template: SIGNAL_STUDY_TB_TEMPLATE_V3_7 })).replayed, false);
  const insert = calls.find(call => call.sql.startsWith("INSERT INTO signal_studies"))!;
  assert.equal(JSON.parse(insert.params[6] as string).version, "r16b-v3.7");
  // A motive the source set aside for its size is not brought back, though the lower line might give it enough posts: the receipt names it.
  const moved = { template_of_source: "r16b-v3.6", template: "r16b-v3.7", motive_approval_min_of_source: 0.85, motive_approval_min: 0.7,
    set_aside_for_size_not_reconsidered: ["habit"] };
  assert.deepEqual(JSON.parse(insert.params.at(-1) as string), { idempotency_key: args.idempotency_key, recount_of: source.id, ...moved });
  const state = JSON.parse(insert.params[9] as string);
  assert.deepEqual([state.recount_of, state.recount, state.market_confirmed], [source.id, moved, true]);
  assert.ok(calls.some(call => call.sql.startsWith("INSERT INTO signal_study_motives")), "with the motives of the study it comes from");
  // A count with the study's own template says so too: nothing moved.
  const own = fake(answers);
  await recountSignalStudyV1({ database: own.database, ...args });
  assert.deepEqual(JSON.parse(own.calls.find(call => call.sql.startsWith("INSERT INTO signal_studies"))!.params.at(-1) as string),
    { idempotency_key: args.idempotency_key, recount_of: source.id, template_of_source: "r16b-v3.6", template: "r16b-v3.6", motive_approval_min_of_source: 0.85, motive_approval_min: 0.85 });
  const refused = (template: unknown, extra: Record<string, unknown> = {}) => assert.rejects(recountSignalStudyV1({ database: fake(answers).database, ...args, template, ...extra }),
    (error: { code?: string }) => error.code === "study_recount_questions_differ");
  const other = (change: Record<string, unknown>) => ({ ...SIGNAL_STUDY_TB_TEMPLATE_V3_7, rules: { ...SIGNAL_STUDY_TB_TEMPLATE_V3_7.rules, ...change } });
  // Another rule moved with it: refused.
  await refused(other({ motive_min_mentions: 10 }));
  await refused(other({ motive_merge_overlap: 0.8 }));
  // A line of direction moved with it, lower or higher, in the template or raised for this count: refused.
  await refused(other({ direction_min_probability: 0.6 }));
  await refused(other({ direction_min_probability_by: { barrier: 0.5, mixed: 0.85, trigger: 0.6 } }));
  await refused(other({ direction_min_probability_by: { barrier: 0.7, mixed: 0.85 } }));
  await refused(SIGNAL_STUDY_TB_TEMPLATE_V3_7, { direction_lines: { barrier: { line: 0.7, precision_at_template_line: 0.6, blind_package_sha256: "0".repeat(64) } } });
  // A higher line of membership: refused. Motives folded into another under the lower line would not come back.
  await refused({ ...SIGNAL_STUDY_TB_TEMPLATE_V3_6, rules: { ...SIGNAL_STUDY_TB_TEMPLATE_V3_6.rules, motive_approval_min: 0.9 } });
  // The same rules without that change are still counted, as before.
  assert.equal((await recountSignalStudyV1({ database: fake(answers).database, ...args, template: SIGNAL_STUDY_TB_TEMPLATE_V3_6 })).replayed, false);
  // The database gives a stored template back with its keys in its own order, shortest first: the rules are the same ones.
  const stored = (value: unknown): unknown => Array.isArray(value) ? value.map(stored) : value && typeof value === "object"
    ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.length - b.length || (a < b ? -1 : 1)).map(([key, item]) => [key, stored(item)])) : value;
  const read: SignalStudyV1 = { ...source, methodology: stored(source.methodology) as never };
  assert.notEqual(JSON.stringify(read.methodology.rules.cut), JSON.stringify(SIGNAL_STUDY_TB_TEMPLATE_V3_7.rules.cut), "the order of the keys does differ");
  const fromDatabase = (call: Call) => call.sql.includes("status='completed'") ? [read] : answers(call);
  assert.equal((await recountSignalStudyV1({ database: fake(fromDatabase).database, ...args, template: SIGNAL_STUDY_TB_TEMPLATE_V3_7 })).replayed, false);
  // And a rule that does differ is still refused when the keys come in that order.
  await assert.rejects(recountSignalStudyV1({ database: fake(fromDatabase).database, ...args, template: other({ motive_min_mentions: 10 }) }),
    (error: { code?: string }) => error.code === "study_recount_questions_differ");
});
