import test from "node:test";
import assert from "node:assert/strict";
import {
  compileSignalStudyAxesV1, signalStudyCutMarketV1, signalStudyPageOfV1, SIGNAL_STUDY_MARKET_CHOICES_V1, SIGNAL_STUDY_TB_TEMPLATE_V3_5,
  SIGNAL_STUDY_TB_TEMPLATE_V3_6 as template, validateSignalStudyCountriesV1, validateSignalStudyTemplateV1, type SignalStudySubjectV1,
} from "./signal-study-v1";

const category: SignalStudySubjectV1 = { kind: "category", name: "sparkling water", category: "sparkling water", own_brand: "Brand One", competitors: [], alternatives: [] };
const market = { countries: ["NZ"], names: ["New Zealand"] };

test("the market question is asked only when the study froze countries, and the three questions stay as they were", () => {
  const without = compileSignalStudyAxesV1(template, category), withMarket = compileSignalStudyAxesV1(template, category, market);
  assert.equal(without.market, undefined);
  assert.equal(compileSignalStudyAxesV1(template, category, { countries: [], names: [] }).market, undefined);
  for (const role of ["direction", "target", "use"] as const) assert.equal(withMarket[role].question_digest, without[role].question_digest, role);
  assert.equal(compileSignalStudyAxesV1(SIGNAL_STUDY_TB_TEMPLATE_V3_5, category, market).market, undefined, "an earlier template has no market question");
  const wire = withMarket.market!.wire as { instructions: { question: string }; criteria: Record<string, string> };
  assert.match(wire.instructions.question, /New Zealand/u);
  assert.deepEqual(Object.keys(wire.criteria).sort(), [...SIGNAL_STUDY_MARKET_CHOICES_V1].sort());
  assert.doesNotMatch(JSON.stringify(wire), /\{\{/u);
  // Two countries are one market; the question names both, and a different market is a different question.
  const two = compileSignalStudyAxesV1(template, category, { countries: ["NZ", "PT"], names: ["New Zealand", "Portugal"] }).market!;
  assert.match((two.wire as { instructions: { question: string } }).instructions.question, /New Zealand or Portugal/u);
  assert.notEqual(two.question_digest, withMarket.market!.question_digest);
});

test("another country is only a sign the speaker gives, not a country named in passing", () => {
  const options = template.axes.find(axis => axis.role === "market")!.options, definition = (key: string) => options.find(item => item.key === key)!.definition;
  assert.match(definition("elsewhere"), /not enough/u);
  assert.match(definition("no_signal"), /both ways/u);
});

test("a template asks where the speaker is exactly when its cut counts a market, with the three answers the cut reads", () => {
  const plain = JSON.parse(JSON.stringify(template)) as { axes: Array<{ role: string; options: Array<{ key: string }> }>; rules: { cut: Record<string, unknown> } };
  const noQuestion = { ...plain, axes: plain.axes.filter(axis => axis.role !== "market") };
  assert.throws(() => validateSignalStudyTemplateV1(noQuestion));
  const noMarket = { ...plain, rules: { ...plain.rules, cut: { ...plain.rules.cut, market: undefined } } };
  assert.throws(() => validateSignalStudyTemplateV1(JSON.parse(JSON.stringify(noMarket))));
  const otherOptions = { ...plain, axes: plain.axes.map(axis => axis.role === "market" ? { ...axis, options: axis.options.map(item => item.key === "elsewhere" ? { ...item, key: "abroad" } : item) } : axis) };
  assert.throws(() => validateSignalStudyTemplateV1(otherOptions));
  const twice = { ...plain, axes: [...plain.axes, plain.axes.find(axis => axis.role === "market")] };
  assert.throws(() => validateSignalStudyTemplateV1(twice));
  // Three roles and a market are not enough: direction, target and use are always asked.
  const noUse = { ...plain, axes: plain.axes.filter(axis => axis.role !== "use") };
  assert.throws(() => validateSignalStudyTemplateV1(noUse), /study_template_invalid/u);
  assert.throws(() => validateSignalStudyTemplateV1({ ...plain, rules: { ...plain.rules, cut: { ...plain.rules.cut, market: { page_min_known: 2, page_min_share: 0.3 } } } }));
});

test("the countries of a market are ISO codes the runtime can name, in upper case, without repeats", () => {
  assert.deepEqual(validateSignalStudyCountriesV1(["pt", "NZ", " nz "]), { countries: ["NZ", "PT"], names: ["New Zealand", "Portugal"] });
  assert.deepEqual(validateSignalStudyCountriesV1([]), { countries: [], names: [] });
  for (const wrong of [["ZZ"], ["XX"], ["NZL"], ["N1"], "NZ", [1], Array.from({ length: 33 }, () => "NZ")]) assert.throws(() => validateSignalStudyCountriesV1(wrong), JSON.stringify(wrong));
  // A brand may have up to 32 countries, and a study that names none inherits them all.
  const brand = ["AR", "AT", "AU", "BE", "BO", "BR", "CA", "CH", "CL", "CO", "CR", "DE", "DK", "EC", "ES", "FI", "FR", "GB", "GT", "HN", "IE", "IT",
    "MX", "NL", "NO", "NZ", "PA", "PE", "PT", "PY", "SE", "UY"];
  assert.equal(validateSignalStudyCountriesV1(brand).countries.length, 32);
});

test("a cut counts its market only with the template's rule and a country for each name", () => {
  const rule = { page_min_known: 2, page_min_share: 0.8 };
  assert.equal(signalStudyCutMarketV1({}), null);
  assert.equal(signalStudyCutMarketV1({ market: rule }), null);
  assert.equal(signalStudyCutMarketV1({ market: { ...rule, countries: [], names: [] } }), null);
  assert.equal(signalStudyCutMarketV1({ market: { ...rule, countries: ["NZ"], names: [] } }), null);
  assert.deepEqual(signalStudyCutMarketV1({ market: { ...rule, ...market } }), { ...rule, ...market });
});

test("the page of a post is its network and account, and links every page shares name none", () => {
  const cases: Array<[string | null, string | null]> = [
    ["https://www.facebook.com/SomePage/posts/123", "facebook.com/somepage"], ["https://m.facebook.com/somepage/videos/1", "facebook.com/somepage"],
    ["https://www.tiktok.com/@Someone/video/1", "tiktok.com/@someone"], ["https://x.com/someone/status/1", "x.com/someone"],
    ["https://twitter.com/someone", "twitter.com/someone"], ["https://www.youtube.com/@channel/videos", "youtube.com/@channel"],
    ["https://www.instagram.com/someone/", "instagram.com/someone"], ["HTTPS://WWW.FACEBOOK.COM/SomePage", "facebook.com/somepage"],
    ["https://www.facebook.com/permalink.php?story_fbid=1&id=2", null], ["https://www.facebook.com/groups/123/posts/4", null],
    ["https://www.youtube.com/watch?v=abc", null], ["https://www.youtube.com/shorts/abc", null], ["https://www.instagram.com/p/abc/", null],
    ["https://www.facebook.com/photo.php?fbid=1", null], ["https://www.facebook.com/profile.php?id=1", null], ["https://www.instagram.com/reel/abc", null],
    ["https://news.example.com/someone", null], ["https://www.facebook.com/", null], [null, null],
    // A page whose name starts like a shared path is still a page.
    ["https://www.facebook.com/photography.lovers", "facebook.com/photography.lovers"], ["https://x.com/iamsomeone", "x.com/iamsomeone"],
  ];
  for (const [url, page] of cases) assert.equal(signalStudyPageOfV1(url), page, String(url));
});
