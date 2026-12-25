import test from "node:test";
import assert from "node:assert/strict";
import { countryQuotes, quoteCountries, layerProofs, placement, quoteCandidate, selectQuotes, type Evidence, type Verbatim } from "./signal-study-evidence";

const source: Evidence = {
  root_id: "private-id", text: "I save time on the way home because the shop stays open long after dinner.",
  platform: "network", url: "https://example.test/post", published_at: "2026-12-02T00:00:00Z", author: "person",
  engagement: 12, language: "en", country: "MX", country_source: "provider", category_focus: "about", voice: "individual"
};
const candidate = (patch: Partial<Evidence>, direction = "trigger") => quoteCandidate("study", "time", { ...source, ...patch }, direction);

test("quotes need a safe literal, permitted voice and link, with optional metadata on old outputs", () => {
  const old: Verbatim = { quote: source.text!, url: source.url!, platform: null, published_at: null };
  assert.equal(old.root_ref, undefined);
  for (const patch of [{ text: "too short" }, { text: source.text + " 123456789" }, { text: null }, { url: null },
    { url: "javascript:void(0)" }, { voice: "media" }, { voice: "brand_official" }]) assert.equal(candidate(patch), null);
  const q = candidate({})!.verbatim;
  assert.deepEqual(q, { quote: source.text, url: source.url, published_at: source.published_at, platform: source.platform,
    author: "person", engagement: 12, language: "en", direction: "trigger", category_focus: "trata",
    country: "MX", country_source: "provider", root_ref: q.root_ref });
  assert.match(q.root_ref!, /^[a-f0-9]{64}$/);
  assert.equal(candidate({ category_focus: "passing" })!.verbatim.category_focus, "de_paso");
  assert.equal(candidate({ category_focus: "undetermined" })!.verbatim.category_focus, undefined);
  assert.equal(candidate({ country: "ZZ" })!.verbatim.country_source, "unknown");
});

test("country follows the frozen label and never guesses between markets", () => {
  const label = { root_id: "a", provider: null, page: null, placed_in_market: null, answer: "in_market", probability: 1, elsewhere_sure: false };
  const row = { ...source, country: null, country_source: null };
  assert.deepEqual(placement(source, { ...label, brand: "AR" }), { country: "AR", country_source: "label" });
  assert.deepEqual(placement(row, label, ["CL", "MX"], true), { country_source: "unknown" });
  assert.deepEqual(placement(row, { ...label, answer: "no_signal" }, ["CL"], true), { country: "CL", country_source: "local_sign" });
});

test("selection is stable across permutations, prefers engagement then time and keeps six per side", () => {
  const pool = Array.from({length: 24}, (_, i) => candidate({ root_id: String(i), text: source.text + " route " + i,
    engagement: i < 12 ? 100 : 2 }, i < 12 ? "trigger" : "barrier")!);
  const chosen = selectQuotes(pool);
  assert.equal(chosen.length, 12);
  assert.equal(chosen.filter(q => q.direction === "barrier").length, 6);
  assert.deepEqual(chosen, selectQuotes(pool.slice().reverse()));
  assert.equal(selectQuotes(pool.slice(0, 12)).length, 12);
  const same = candidate({ root_id: "other", text: source.text!.toUpperCase() + "!!", published_at: "2026-12-03" })!;
  assert.deepEqual(selectQuotes([candidate({})!, same]), [same.verbatim]);
  assert.deepEqual(selectQuotes([candidate({ engagement: 0 })!, same]), [same.verbatim]);
});

test("the proof must belong to the selected post and layer, even with identical text elsewhere", () => {
  const proof = "save time", motive = { motive_key: "time", layer: "personal", layer_record: { proofs: [proof], votes: 4 } };
  const item = { motive: "time", proof, layer: "personal", root_id: source.root_id };
  const meta = new Map([["another", source]]);
  assert.deepEqual(layerProofs("study", motive, [item], meta), []);
  meta.set(source.root_id, source);
  assert.deepEqual(layerProofs("study", motive, [{ ...item, layer: "social" }], meta), []);
  assert.deepEqual(layerProofs("study", motive, [item], meta), [{ proof, root_ref: candidate({})!.verbatim.root_ref,
    url: source.url, platform: source.platform, published_at: source.published_at }]);
});

test("all declared markets plus the five largest have independent three-quote pools", () => {
  const markets = quoteCountries(["CL", "MX"], ["CO", "US", "MX", "AR", "BR", "PE", "CL"].map((country, i) => ({ country, mentions: 10 - i })));
  assert.deepEqual(markets, ["CL", "MX", "CO", "US", "AR", "BR"]);
  const pool = Array.from({ length: 18 }, (_, i) => candidate({ root_id: String(i), country: i < 14 ? "MX" : "CL",
    engagement: 20 - i, text: source.text + " route " + i })!);
  assert.ok(selectQuotes(pool).every(q => q.country === "MX"));
  const result = Object.fromEntries(countryQuotes(pool, markets));
  assert.deepEqual(result.CL!.map(q => q.engagement), [6, 5, 4]);
  assert.ok(result.CL!.every(q => q.country === "CL"));
  assert.deepEqual(result.CO, []);
  assert.deepEqual(countryQuotes(pool.reverse(), markets), Object.entries(result));
});

test("the brief language and market come before engagement, including country quotes and marked fallback", () => {
  const samples = [
    ["en", "MX", 500], ["es", "CO", 400], ["es-MX", "MX", 4], ["es", "MX", 1]
  ] as const;
  const pool = samples.map(([language,country,engagement], i) =>
    candidate({ language, country, engagement, root_id: String(i), text: source.text + " Sample " + i })!);
  const preferences = { language: "es-MX" as const, countries: ["MX"] };
  const ranked = selectQuotes(pool, 4, preferences);
  assert.deepEqual(ranked.map(item => item.engagement), [4,1,400,500]);
  assert.equal(ranked[3]!.language_fallback, true);
  assert.equal(ranked[0]!.language_fallback, undefined);
  assert.deepEqual(selectQuotes(pool, 2, preferences).map(item => item.engagement), [4,1]);
  assert.deepEqual(countryQuotes(pool, ["MX"], preferences)[0]![1].map(item => item.engagement), [4,1,500]);
  assert.deepEqual(selectQuotes(pool, 2).map(item => item.engagement), [500,400]);
});

test("a minority direction cannot displace a full set of quotes in the brief language", () => {
  const spanish = Array.from({length:12}, (_,i) => candidate({language:"es",root_id:"es"+i,text:source.text+" ejemplo "+i})!);
  const pool = [...spanish, candidate({language:"en", engagement:999}, "barrier")!];
  const selected = selectQuotes(pool, 12, {language:"es-MX",countries:["MX"]});
  assert.equal(selected.length,12);
  assert.ok(selected.every(q => q.language==="es"));
});
