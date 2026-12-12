import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import { signalCategoryFocusQuestionV1, signalCategoryLeavingDigestV1, SIGNAL_STUDY_PAGE_PATTERN_V1 } from "@noisia/query-engine";
import { countSignalMentionAttributesV1, readSignalMentionAttributesV1, resolveSignalMentionAttributeSourcesV1, signalMentionAttributeFilterSqlV1,
  signalMentionAttributeParamsV1, signalMentionAttributesSqlV1, signalMentionFocusBaseInputsDigestV1, SIGNAL_MENTION_FOCUS_BASE_ANSWERS_SQL_V1, SIGNAL_MENTION_FOCUS_BASE_KEPT_SQL_V1,
  SIGNAL_MENTION_FOCUS_BASE_KEPT_V1, SIGNAL_MENTION_FOCUS_BASE_LEAVING_SQL_V1, SIGNAL_MENTION_FOCUS_BASE_MATCHED_SQL_V1, type SignalMentionAttributeSourcesV1 } from "./signal-mention-attributes";
import { SIGNAL_MENTION_COUNTRY_SOURCE_SQL_V1, SIGNAL_MENTION_PROVIDER_COUNTRY_SQL_V1, signalMentionBrandCountrySqlV1, signalMentionCountrySqlV1,
  signalMentionPageCountrySqlV1 } from "./signal-mention-country";

const workspace = "00000000-0000-4000-8000-000000000002", map = "00000000-0000-4000-8000-000000000003", study = "00000000-0000-4000-8000-000000000009";
const one = "00000000-0000-4000-8000-0000000000a1", two = "00000000-0000-4000-8000-0000000000a2";
const sources: SignalMentionAttributeSourcesV1 = { workspace_id: workspace, map_id: map, market: { key: "market", question_id: 41, countries: { mexico: "MX", chile: "CL" } },
  pages: { "x.com/somebody": "MX" }, pages_study_id: study, focus_question_id: 52, focus_leaving: [], focus_lines: null };
type Call = { sql: string; params: unknown[] };
const client = (answer: (sql: string) => unknown[] | Error | undefined) => {
  const calls: Call[] = [];
  const query = async (sql: string, params: unknown[] = []) => {
    calls.push({ sql, params }); const rows = answer(sql);
    if (rows instanceof Error) throw rows;
    return { rows: rows ?? [] };
  };
  return { calls, database: { query } as never };
};

test("the country of a mention has one rule: the brand's question, then the provider, then the page", () => {
  assert.equal(signalMentionCountrySqlV1({ brand: "place.brand", provider: "place.provider", page: "place.page_country" }), "COALESCE(place.brand,place.provider,place.page_country)");
  // A step the caller does not have is left out, and the others keep their order.
  assert.equal(signalMentionCountrySqlV1({ brand: null, provider: "place.provider", page: "place.page_country" }), "COALESCE(place.provider,place.page_country)");
  assert.equal(signalMentionCountrySqlV1({ brand: "place.brand", provider: "place.provider" }), "COALESCE(place.brand,place.provider)");
  assert.equal(SIGNAL_MENTION_PROVIDER_COUNTRY_SQL_V1, "NULLIF(upper(btrim(mention.country)),'')");
  assert.equal(SIGNAL_MENTION_COUNTRY_SOURCE_SQL_V1, "CASE WHEN place.brand IS NOT NULL THEN 'brand' WHEN place.provider IS NOT NULL THEN 'provider' WHEN place.page_country IS NOT NULL THEN 'page' END");
  // The brand's answer counts only for the text the mention has on this map.
  const brand = signalMentionBrandCountrySqlV1({ workspace: "$1", map: "$2", question: "$7", countries: "$8" });
  assert.match(brand, /^\(\$8::jsonb->>\(SELECT answer\.choice FROM signal_listening_answers answer/u);
  assert.match(brand, /answer\.question_id=\$7 AND answer\.root_id=mention\.id AND answer\.workspace_id=\$1 AND answer\.input_sha=decode\(substr\(own\.input_digest,8\),'hex'\)\)\)$/u);
  assert.match(signalMentionPageCountrySqlV1({ pattern: "$5", pages: "$6" }), /^\$6::jsonb->>regexp_replace\(lower\(array_to_string\(regexp_match\(mention\.url,\$5,'i'\)/u);
});

test("a study places its mentions with the same pieces: there is no second rule", () => {
  const source = readFileSync(new URL("./signal-study.ts", import.meta.url), "utf8");
  assert.match(source, /const countrySql = \(brand: unknown\) => signalMentionCountrySqlV1\(\{ brand: brand \? "place\.brand" : null, provider: "place\.provider", page: "place\.page_country" \}\);/u);
  assert.match(source, /signalMentionBrandCountrySqlV1\(\{ workspace: "\$1", map: "\$2"/u);
  assert.equal((source.match(/SIGNAL_MENTION_PROVIDER_COUNTRY_SQL_V1\} provider[, ]/gu) ?? []).length, 3, "its two placings and its count of what the provider places read the provider's country from the shared piece");
  assert.equal(/COALESCE\(place\.(brand|provider)/u.test(source), false, "and the order is written nowhere in the study");
  assert.equal(/NULLIF\(upper\(btrim\(mention\.country\)\),''\) provider/u.test(source), false);
});

test("one row per mention of the map, with its country, the step that gave it, and whether it is about the category", () => {
  const sql = signalMentionAttributesSqlV1();
  assert.match(sql, /^SELECT item\.root_id,COALESCE\(place\.brand,place\.provider,place\.page_country\) country,/u);
  // «In passing» and «another sense» are said only of a mention that leaves by a line of the brand; the rest is undetermined.
  assert.match(sql, /CASE WHEN focus\.choice='about' THEN 'about' WHEN focus\.choice IS NOT NULL AND leaving\.root_id IS NOT NULL THEN focus\.choice ELSE 'undetermined' END category_focus,\s+CASE WHEN focus\.choice='about' OR leaving\.root_id IS NOT NULL THEN focus\.probability END category_focus_probability/u);
  // A mention shown as undetermined carries no probability: the table refuses one (migration 0307), and a refresh that
  // kept it failed whole on the first brand with a label under its line.
  const table = readFileSync(new URL("./migrations/0307_signal_mass_labeling_root_attributes.sql", import.meta.url), "utf8");
  assert.match(table, /CHECK\(category_focus<>'undetermined' OR category_focus_probability IS NULL\)/u);
  assert.match(sql, /LEFT JOIN \(SELECT DISTINCT listed\.root_id FROM unnest\(\$8::uuid\[\]\) listed\(root_id\)\) leaving ON leaving\.root_id=item\.root_id/u);
  assert.match(sql, /answer\.question_id=\$3::bigint AND answer\.root_id=mention\.id AND answer\.workspace_id=\$1::uuid/u, "the brand's market question");
  assert.match(sql, /\$6::jsonb->>regexp_replace\(lower\(array_to_string\(regexp_match\(mention\.url,\$5::text,'i'\)/u, "the pages");
  assert.match(sql, /WHERE answer\.question_id=ANY\(\$7::bigint\[\]\) AND answer\.root_id=item\.root_id AND answer\.workspace_id=item\.workspace_id\s+AND answer\.choice IN\('about','passing','other_sense'\) ORDER BY array_position\(\$7::bigint\[\],answer\.question_id\) LIMIT 1\) focus ON true/u);
  assert.match(sql, /WHERE item\.workspace_id=\$1::uuid AND item\.map_id=\$2::uuid$/u);
  // Joined to a statement that already has parameters, its own follow theirs.
  assert.match(signalMentionAttributesSqlV1(9), /WHERE item\.workspace_id=\$9::uuid AND item\.map_id=\$10::uuid$/u);
  assert.match(signalMentionAttributesSqlV1(9), /answer\.question_id=ANY\(\$15::bigint\[\]\) AND answer\.root_id=item\.root_id/u);
  // Of the two questions about the category, the first of the list is read where a mention has both answers.
  assert.match(signalMentionAttributesSqlV1(9), /answer\.choice IN\('about','passing','other_sense'\) ORDER BY array_position\(\$15::bigint\[\],answer\.question_id\) LIMIT 1\) focus ON true/u);
  assert.match(signalMentionAttributesSqlV1(9), /unnest\(\$16::uuid\[\]\) listed/u);
  assert.deepEqual(signalMentionAttributeParamsV1(sources), [workspace, map, 41, JSON.stringify({ mexico: "MX", chile: "CL" }), SIGNAL_STUDY_PAGE_PATTERN_V1, JSON.stringify({ "x.com/somebody": "MX" }), [-1, 52], []]);
  // The question of comments read with their publication goes first: where a mention has that answer, it is its label.
  assert.deepEqual(signalMentionAttributeParamsV1({ ...sources, focus_thread_question_id: 53 })[6], [53, 52]);
  assert.deepEqual(signalMentionAttributeParamsV1({ ...sources, focus_thread_question_id: null })[6], [-1, 52]);
  assert.deepEqual(signalMentionAttributeParamsV1({ ...sources, focus_leaving: [one] }).at(-1), [one]);
  // A brand with no market question, no study that placed pages and no pass about the category: no question matches,
  // so the provider's country is all there is and every mention is undetermined.
  assert.deepEqual(signalMentionAttributeParamsV1({ workspace_id: workspace, map_id: map, market: null, pages: {}, pages_study_id: null, focus_question_id: null, focus_leaving: [], focus_lines: null }),
    [workspace, map, -1, "{}", SIGNAL_STUDY_PAGE_PATTERN_V1, "{}", [-1, -1], []]);
});

test("a screen filters by country and by label with one condition, and a null filter keeps everything", () => {
  const condition = signalMentionAttributeFilterSqlV1({ root: "period_roots.root_id", attributes: "mention_attributes", countries: "$20", category_focus: "$21" });
  assert.match(condition, /^period_roots\.root_id IN \(SELECT root_id FROM mention_attributes WHERE \(\$20::text\[\] IS NULL OR COALESCE\(country,''\)=ANY\(\$20::text\[\]\)\)/u);
  assert.match(condition, /AND \(\$21::text\[\] IS NULL OR category_focus=ANY\(\$21::text\[\]\)\)\)$/u);
});

test("the attributes of some mentions are read with the same statement", async () => {
  const rows = [{ root_id: one, country: "MX", country_source: "brand", category_focus: "about", category_focus_probability: 0.93 },
    { root_id: two, country: null, country_source: null, category_focus: "undetermined", category_focus_probability: null }];
  const db = client(() => rows);
  assert.deepEqual(await readSignalMentionAttributesV1(db.database, sources, [one, two]), rows);
  assert.ok(db.calls[0]!.sql.includes(signalMentionAttributesSqlV1()));
  assert.match(db.calls[0]!.sql, /WHERE root_id=ANY\(\$9::uuid\[\]\) ORDER BY root_id$/u);
  assert.deepEqual(db.calls[0]!.params, [...signalMentionAttributeParamsV1(sources), [one, two]]);
  const none = client(() => assert.fail("nothing to read"));
  assert.deepEqual(await readSignalMentionAttributesV1(none.database, sources, []), []);
});

test("what the controls offer: mentions by country, by the step that placed them and by label, and whether the label was ever asked", async () => {
  const db = client(() => [
    { country: "MX", country_source: "brand", category_focus: "about", mentions: 40 }, { country: "MX", country_source: "provider", category_focus: "passing", mentions: 10 },
    { country: "CL", country_source: "page", category_focus: "other_sense", mentions: 5 }, { country: null, country_source: null, category_focus: "undetermined", mentions: 45 }]);
  assert.deepEqual(await countSignalMentionAttributesV1(db.database, sources), { mentions: 100,
    countries: [{ country: "MX", mentions: 50 }, { country: null, mentions: 45 }, { country: "CL", mentions: 5 }],
    country_sources: { brand: 40, provider: 10, page: 5, none: 45 }, category_focus: { about: 40, passing: 10, other_sense: 5, undetermined: 45 },
    market_question: "market", pages_study_id: study, focus_asked: true });
  assert.match(db.calls[0]!.sql, /^SELECT country,country_source,category_focus,count\(\*\)::int mentions FROM \(/u);
  // Before the pass about the category has run for the brand, every mention is undetermined, and it says so.
  const before = client(() => [{ country: "MX", country_source: "provider", category_focus: "undetermined", mentions: 7 }]);
  const counted = await countSignalMentionAttributesV1(before.database, { ...sources, market: null, focus_question_id: null });
  assert.deepEqual([counted.focus_asked, counted.category_focus.undetermined, counted.market_question], [false, 7, null]);
});

test("a brand with no listening set up still has the provider's country and the pages of its last study", async () => {
  // The listening cannot be composed (no category yet): neither question exists. The pages a study kept are still read.
  const db = client(sql => sql.includes("FROM signal_studies") ? [{ id: study, pages: { "x.com/somebody": "MX" } }] : new Error("listening_category_required"));
  assert.deepEqual(await resolveSignalMentionAttributeSourcesV1(db.database, { workspace_id: workspace, map_id: map }),
    { workspace_id: workspace, map_id: map, market: null, pages: { "x.com/somebody": "MX" }, pages_study_id: study, focus_question_id: null, focus_leaving: [], focus_lines: null });
  const pages = db.calls.find(call => call.sql.includes("FROM signal_studies"))!;
  assert.match(pages.sql, /WHERE workspace_id=\$1 AND jsonb_typeof\(state->'market_pages'\)='object' ORDER BY created_at DESC,id DESC LIMIT 1/u);
  // And with no study either, nothing is placed by page.
  const bare = client(sql => sql.includes("FROM signal_studies") ? [] : new Error("listening_category_required"));
  assert.deepEqual(await resolveSignalMentionAttributeSourcesV1(bare.database, { workspace_id: workspace, map_id: map }),
    { workspace_id: workspace, map_id: map, market: null, pages: {}, pages_study_id: null, focus_question_id: null, focus_leaving: [], focus_lines: null });
});

test("a mention is shown as in passing only when it leaves the base a loop and a study count on: one rule, read from one place", async () => {
  const configuration = { model: "jev-1.13.0", category: "Soda", lexicon_terms: ["soda"], questions: [] };
  const focus = signalCategoryFocusQuestionV1(configuration.model, configuration.category).question_digest;
  const compose = (async () => ({ configuration, policy_revision: 3 })) as never;
  const asked = () => client(sql => sql.includes("FROM signal_listening_questions") ? [{ id: "52", question_digest: focus }] : []);
  const universe = { exclusion: { tweet: 0.9 }, exclusion_skipped: { comment: { reason: "incomplete_coverage", missing: 2 } }, activation_digest: "sha256:a", leaving_digest: "sha256:l" };
  const bases: unknown[][] = [];
  const base = (async (...given: unknown[]) => { bases.push(given.slice(1)); return { contract_version: "signal-category-base-v1", leaving_roots: [one], universe }; }) as never;
  // The brand turned a line on: what leaves is what the shared base says, for this map, this lexicon and this listening.
  const on = await resolveSignalMentionAttributeSourcesV1(asked().database, { workspace_id: workspace, map_id: map }, { compose, activation: (async () => ({ exclusion: {} })) as never, base });
  assert.deepEqual([on.focus_question_id, on.focus_leaving, on.focus_lines], [52, [one], universe]);
  assert.deepEqual(bases, [[{ workspace_id: workspace, map_id: map, lexicon_revision: 3 }, configuration]]);
  // No line turned on: nothing leaves, and the mentions of the category are not read to find that out.
  const off = await resolveSignalMentionAttributeSourcesV1(asked().database, { workspace_id: workspace, map_id: map }, { compose, activation: (async () => null) as never, base });
  assert.deepEqual([off.focus_question_id, off.focus_leaving, off.focus_lines, bases.length], [52, [], null, 1]);
  // The category was never asked about: there is no label to show, and the lines are not even looked for.
  const never = await resolveSignalMentionAttributeSourcesV1(client(() => []).database, { workspace_id: workspace, map_id: map },
    { compose, activation: (async () => assert.fail("no label to apply a line to")) as never, base });
  assert.deepEqual([never.focus_question_id, never.focus_leaving, never.focus_lines, bases.length], [null, [], null, 1]);
});

test("the base of the category is taken as it was kept when nothing it is resolved from has changed, and resolved again otherwise", async () => {
  const configuration = { model: "jev-1.13.0", category: "Soda", lexicon_terms: ["soda"], questions: [] };
  const focus = signalCategoryFocusQuestionV1(configuration.model, configuration.category).question_digest;
  const compose = (async () => ({ configuration, policy_revision: 3 })) as never, activation = (async () => ({ exclusion: {}, activation_digest: "sha256:a" })) as never;
  const lines = { exclusion: { tweet: 0.9 }, exclusion_skipped: {}, activation_digest: "sha256:a", leaving_digest: signalCategoryLeavingDigestV1([one, two]) };
  const resolved = { exclusion: { tweet: 0.9 }, exclusion_skipped: {}, activation_digest: "sha256:a", leaving_digest: signalCategoryLeavingDigestV1([one]) };
  let bases = 0;
  const base = (async () => { bases++; return { contract_version: "signal-category-base-v1", leaving_roots: [one], universe: resolved }; }) as never;
  type World = { answers?: [number, string | null]; matched?: number; whole?: boolean; kept?: unknown; recent?: boolean; leaving?: string[] };
  const world = (w: World) => client(sql => sql.includes("FROM signal_listening_questions") ? [{ id: "52", question_digest: focus }]
    : sql === SIGNAL_MENTION_FOCUS_BASE_ANSWERS_SQL_V1 ? [{ answers: (w.answers ?? [100, "2026-12-12 10:00:00+00"])[0], last: (w.answers ?? [100, "2026-12-12 10:00:00+00"])[1] }]
    : sql === SIGNAL_MENTION_FOCUS_BASE_MATCHED_SQL_V1 ? [{ matched: w.matched ?? 120 }]
    : sql.startsWith("SELECT 1 FROM signal_listening_runs run") ? (w.whole === false ? [] : [{}])
    : sql === SIGNAL_MENTION_FOCUS_BASE_KEPT_SQL_V1 ? (w.kept === undefined ? [] : [{ focus_base: w.kept, recent: w.recent ?? true }])
    : sql === SIGNAL_MENTION_FOCUS_BASE_LEAVING_SQL_V1 ? (w.leaving ?? [one, two]).map(root_id => ({ root_id })) : []);
  const read = (w: World) => { const db = world(w); return resolveSignalMentionAttributeSourcesV1(db.database, { workspace_id: workspace, map_id: map }, { compose, activation, base }).then(sources => ({ sources, db })); };
  // Nothing kept yet: the base is resolved, and what it was resolved from is said, so it can be kept.
  const first = await read({});
  assert.deepEqual([first.sources.focus_leaving, first.sources.focus_lines, first.sources.focus_base?.reused, bases], [[one], resolved, false, 1]);
  const digest = first.sources.focus_base!.inputs_digest;
  assert.match(digest, /^sha256:[0-9a-f]{64}$/u);
  const kept = { contract_version: "signal-mention-focus-base-v1", inputs_digest: digest, resolved_at: "2026-12-12T10:00:00+00:00", lines };
  // Kept for exactly these inputs, and not long ago: the base is not resolved. Its lines are the kept ones, and the
  // mentions that leave are the ones the kept attributes show as not about the category.
  const again = await read({ kept });
  assert.deepEqual([again.sources.focus_leaving, again.sources.focus_lines, again.sources.focus_base, bases], [[one, two], lines, { inputs_digest: digest, reused: true }, 1]);
  assert.deepEqual(again.db.calls.find(call => call.sql === SIGNAL_MENTION_FOCUS_BASE_LEAVING_SQL_V1)!.params, [map]);
  // Resolved again when: an answer was written, the lexicon put other mentions in the category, a pass over the whole
  // category finished, the kept base is of other inputs, it is old, or the mentions that leave are not the kept list.
  for (const [why, w] of [["an answer more", { kept, answers: [101, "2026-12-12 10:00:00+00"] }], ["an answer written again", { kept, answers: [100, "2026-12-12 11:00:00+00"] }],
    ["other matches", { kept, matched: 121 }], ["no pass over the whole category", { kept, whole: false }], ["other inputs", { kept: { ...kept, inputs_digest: "sha256:other" } }],
    ["kept long ago", { kept, recent: false }], ["another list of mentions", { kept, leaving: [one] }], ["another contract", { kept: { ...kept, contract_version: "v0" } }]] as Array<[string, World]>) {
    const before = bases, other = await read(w);
    assert.deepEqual([other.sources.focus_base?.reused, bases - before, other.sources.focus_lines], [false, 1, resolved], why);
  }
  // What it is resolved from, read without reading the mentions: every part moves the digest.
  const inputs = { workspace_id: workspace, map_id: map, lexicon_revision: 3, question_id: 52, activation_digest: "sha256:a", configuration };
  const of = (w: World, more: Partial<typeof inputs> = {}) => signalMentionFocusBaseInputsDigestV1(world(w).database, { ...inputs, ...more });
  assert.equal(await of({}), digest);
  for (const other of [await of({ answers: [99, "2026-12-12 10:00:00+00"] }), await of({ matched: 1 }), await of({ whole: false }), await of({}, { activation_digest: "sha256:b" }),
    await of({}, { lexicon_revision: 4 }), await of({}, { question_id: 53 }), await of({}, { map_id: workspace }), await of({}, { configuration: { ...configuration, lexicon_terms: ["soda", "pop"] } })]) {
    assert.notEqual(other, digest);
  }
  assert.equal(await of({}, { configuration: { ...configuration, lexicon_terms: ["soda", "soda"], category: " Soda " } }), digest, "the same lexicon and category, written otherwise");
  // The kept base is read through the row, so the read is the same before the column exists; one resolved longer ago
  // than this is not taken: the text of the mentions has no cheap mark of having changed.
  assert.ok(SIGNAL_MENTION_FOCUS_BASE_KEPT_SQL_V1.includes("to_jsonb(state)->'focus_base' focus_base"));
  assert.ok(SIGNAL_MENTION_FOCUS_BASE_KEPT_SQL_V1.includes(`>=now()-interval '${SIGNAL_MENTION_FOCUS_BASE_KEPT_V1}'`));
  assert.equal(SIGNAL_MENTION_FOCUS_BASE_KEPT_V1, "6 hours");
  // A brand that turned no line on reads none of this.
  const off = world({ kept });
  const none = await resolveSignalMentionAttributeSourcesV1(off.database, { workspace_id: workspace, map_id: map }, { compose, activation: (async () => null) as never, base });
  assert.deepEqual([none.focus_base, none.focus_lines], [undefined, null]);
  assert.equal(off.calls.some(call => call.sql === SIGNAL_MENTION_FOCUS_BASE_KEPT_SQL_V1 || call.sql === SIGNAL_MENTION_FOCUS_BASE_ANSWERS_SQL_V1), false);
});
