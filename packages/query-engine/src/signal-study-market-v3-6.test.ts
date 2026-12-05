import test from "node:test";
import assert from "node:assert/strict";
import {
  compileSignalStudyAxesV1, signalStudyCutMarketOfRequestV1, signalStudyCutMarketV1, signalStudyMarketMismatchV1, signalStudyMarketStopsV1, signalStudyPageOfV1, signalStudyPageSqlV1, SIGNAL_STUDY_MARKET_CHOICES_V1,
  SIGNAL_STUDY_TB_TEMPLATE_V3_5,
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
  // Its instructions are its own and name no subject: the same market is the same question in every study of the workspace.
  const brand: SignalStudySubjectV1 = { kind: "own_brand", name: "Brand Two", category: "energy drinks", own_brand: "Brand Two", competitors: ["Brand Three"], alternatives: [] };
  const other = compileSignalStudyAxesV1(template, brand, market);
  assert.equal(other.market!.question_digest, withMarket.market!.question_digest);
  assert.notEqual(other.direction.question_digest, withMarket.direction.question_digest, "the three questions still carry their subject");
  assert.doesNotMatch(JSON.stringify(withMarket.market!.wire), /sparkling water|Brand One/u);
});

test("another country is where the writer lives, writes from or buys, said explicitly, not a country named or compared", () => {
  const axis = template.axes.find(item => item.role === "market")!, definition = (key: string) => axis.options.find(item => item.key === key)!.definition;
  assert.match(axis.text, /person who wrote/u);
  assert.match(axis.instructions!, /live, write from or buy/u);
  assert.match(definition("elsewhere"), /explicitly/u);
  assert.match(definition("elsewhere"), /comparing with it/u);
  assert.match(definition("elsewhere"), /available there and not here is not enough/u);
  // Someone in the market who says a product came out abroad and not here stays in the market.
  assert.match(definition("in_market"), /came out abroad and not here, is in \{\{country\}\}/u);
  assert.match(definition("no_signal"), /both ways/u);
  assert.equal(template.rules.cut.market!.elsewhere_min, 0.7, "only a sure answer leaves a post out");
});

test("a market most of whose provider-placed posts are elsewhere is not the study's, once there are enough of them to tell", () => {
  const rule = template.rules.cut.market!;
  assert.equal(signalStudyMarketMismatchV1(rule, { placed: 100, elsewhere: 51 }), true);
  assert.equal(signalStudyMarketMismatchV1(rule, { placed: 100, elsewhere: 50 }), false, "half is not more than half");
  assert.equal(signalStudyMarketMismatchV1(rule, { placed: 19, elsewhere: 19 }), false, "too few to tell");
  assert.equal(signalStudyMarketMismatchV1(rule, { placed: 0, elsewhere: 0 }), false);
});

test("a study stops for a market that is not its own when the brand gave the countries, and goes on when the request named them", () => {
  const rule = template.rules.cut.market!, elsewhere = { placed: 100, elsewhere: 82 }, home = { placed: 100, elsewhere: 20 };
  const brand = signalStudyCutMarketOfRequestV1(rule, null, market), request = signalStudyCutMarketOfRequestV1(rule, market, null);
  assert.equal(brand.source, "brand");
  assert.equal(request.source, "request");
  assert.deepEqual([brand.countries, request.countries], [["NZ"], ["NZ"]]);
  // The countries of the brand are doubted: most of the posts the provider places are elsewhere.
  assert.equal(signalStudyMarketStopsV1(signalStudyCutMarketV1({ market: brand })!, elsewhere), true);
  // The countries the request named were chosen by who asked: the study goes on, though the market still does not match.
  assert.equal(signalStudyMarketStopsV1(signalStudyCutMarketV1({ market: request })!, elsewhere), false);
  assert.equal(signalStudyMarketMismatchV1(signalStudyCutMarketV1({ market: request })!, elsewhere), true);
  // A cut kept before the source was written down is the brand's: it stops.
  const { source: _source, ...kept } = brand;
  assert.equal(signalStudyMarketStopsV1(signalStudyCutMarketV1({ market: kept })!, elsewhere), true);
  // Anything else written there is not the request.
  assert.equal(signalStudyMarketStopsV1({ ...signalStudyCutMarketV1({ market: kept })!, source: "other" as never }, elsewhere), true);
  for (const kind of [brand, request, kept]) assert.equal(signalStudyMarketStopsV1(signalStudyCutMarketV1({ market: kind })!, home), false);
  // A request that names the countries of the brand, with no brand countries read, keeps the rule of the template untouched.
  assert.deepEqual(signalStudyCutMarketOfRequestV1(rule, null, null), { ...rule, countries: [], names: [], source: "brand" });
  // Who named the countries does not change the question: its answers are shared.
  assert.equal(compileSignalStudyAxesV1(template, category, request).market!.question_digest, compileSignalStudyAxesV1(template, category, market).market!.question_digest);
  // The line of the template is not moved by this.
  assert.equal(rule.mismatch_max_share, 0.5);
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
  // The market question keeps instructions of its own, and none of its words names the subject.
  const market = (change: Record<string, unknown>) => ({ ...plain, axes: plain.axes.map(axis => axis.role === "market" ? { ...axis, ...change } : axis) });
  assert.throws(() => validateSignalStudyTemplateV1(market({ instructions: undefined })), /study_template_invalid/u);
  assert.throws(() => validateSignalStudyTemplateV1(market({ instructions: "Where is the writer of {{subject}}?" })), /study_template_invalid/u);
  assert.throws(() => validateSignalStudyTemplateV1(market({ text: "Where is the writer about {{category}}: in {{country}}?" })), /study_template_invalid/u);
  // A page split one to one between two countries takes neither: its share must be more than half.
  const share = (page_min_share: number) => ({ ...plain, rules: { ...plain.rules, cut: { ...plain.rules.cut, market: { ...(plain.rules.cut.market as object), page_min_share } } } });
  assert.throws(() => validateSignalStudyTemplateV1(share(0.5)), /study_template_invalid/u);
  assert.equal(validateSignalStudyTemplateV1(share(0.51)).rules.cut.market!.page_min_share, 0.51);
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
  const rule = { page_min_known: 2, page_min_share: 0.8, elsewhere_min: 0.7, mismatch_max_share: 0.5, mismatch_min_known: 20 };
  assert.equal(signalStudyCutMarketV1({}), null);
  assert.equal(signalStudyCutMarketV1({ market: { page_min_known: 2, page_min_share: 0.8, ...market } }), null, "a rule without its lines is not a market");
  assert.equal(signalStudyCutMarketV1({ market: rule }), null);
  assert.equal(signalStudyCutMarketV1({ market: { ...rule, countries: [], names: [] } }), null);
  assert.equal(signalStudyCutMarketV1({ market: { ...rule, countries: ["NZ"], names: [] } }), null);
  assert.deepEqual(signalStudyCutMarketV1({ market: { ...rule, ...market } }), { ...rule, ...market });
});

test("the page of a post is its network and account, and links every page shares name none", () => {
  const cases: Array<[string | null, string | null]> = [
    ["https://www.facebook.com/SomePage/posts/123", "facebook.com/somepage"], ["https://m.facebook.com/somepage/videos/1", "facebook.com/somepage"],
    ["https://www.tiktok.com/@Someone/video/1", "tiktok.com/@someone"], ["https://x.com/someone/status/1", "x.com/someone"],
    ["https://twitter.com/someone", "x.com/someone"], ["https://mobile.twitter.com/x", null], ["https://www.youtube.com/@channel/videos", "youtube.com/@channel"],
    ["https://www.instagram.com/someone/", "instagram.com/someone"], ["HTTPS://WWW.FACEBOOK.COM/SomePage", "facebook.com/somepage"],
    ["https://www.facebook.com/permalink.php?story_fbid=1&id=2", null], ["https://www.facebook.com/groups/123/posts/4", null],
    ["https://www.youtube.com/watch?v=abc", null], ["https://www.youtube.com/shorts/abc", null], ["https://www.instagram.com/p/abc/", null],
    ["https://www.facebook.com/photo.php?fbid=1", null], ["https://www.facebook.com/profile.php?id=1", null], ["https://www.instagram.com/reel/abc", null],
    ["https://news.example.com/someone", null], ["https://www.facebook.com/", null], [null, null],
    // A page whose name starts like a shared path is still a page.
    ["https://www.facebook.com/photography.lovers", "facebook.com/photography.lovers"], ["https://x.com/iamsomeone", "x.com/iamsomeone"],
  ];
  for (const [url, page] of cases) assert.equal(signalStudyPageOfV1(url), page, String(url));
  // The same account under both names of the network is one page, in SQL as in JavaScript.
  assert.equal(signalStudyPageOfV1("https://www.twitter.com/Someone/status/1"), signalStudyPageOfV1("https://x.com/someone"));
  assert.equal(signalStudyPageSqlV1("mention.url", "$12"), "regexp_replace(lower(array_to_string(regexp_match(mention.url,$12,'i'),'/')),'^twitter\\.com/','x.com/')");
});
