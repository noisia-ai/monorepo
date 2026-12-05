import test from "node:test";
import assert from "node:assert/strict";
import seedV38 from "./data/study-templates/triggers-barriers.r16b-v3.8.json";
import {
  compileSignalStudyAxesV1, signalStudyBeforeAxesV1, signalStudyCutMarketOfRequestV1, signalStudyCutMarketV1, signalStudyLocalTermsV1, signalStudyMarketModeV1, signalStudyMarketStopsV1,
  SIGNAL_STUDY_DEFAULT_TEMPLATE_V1, SIGNAL_STUDY_TB_TEMPLATE_V3_6, SIGNAL_STUDY_TB_TEMPLATE_V3_7 as before, SIGNAL_STUDY_TB_TEMPLATE_V3_8 as template,
  validateSignalStudyTemplateV1, type SignalStudySubjectV1,
} from "./signal-study-v1";

const category: SignalStudySubjectV1 = { kind: "category", name: "sparkling water", category: "sparkling water", own_brand: "Brand One", competitors: [], alternatives: [] };
const market = { countries: ["NZ"], names: ["New Zealand"] };
const cutMarket = (rule: NonNullable<typeof template.rules.cut.market>, who: "request" | "brand") =>
  signalStudyCutMarketV1({ market: who === "request" ? signalStudyCutMarketOfRequestV1(rule, market, null) : signalStudyCutMarketOfRequestV1(rule, null, market) })!;

test("r16b-v3.8 is r16b-v3.7 with the country as a label: only the rule of the market moves, and the questions are the same", () => {
  const { version: _version, rules: rulesIs, ...restIs } = template, { version: _was, rules: rulesWas, ...restWas } = before;
  assert.equal(template.version, "r16b-v3.8");
  assert.deepEqual(restIs, restWas);
  const { cut: cutIs, ...otherIs } = rulesIs, { cut: cutWas, ...otherWas } = rulesWas;
  assert.deepEqual(otherIs, otherWas);
  const { market: marketIs, ...cutRestIs } = cutIs, { market: marketWas, ...cutRestWas } = cutWas;
  assert.deepEqual(cutRestIs, cutRestWas);
  assert.deepEqual(marketIs, { ...marketWas, filter: "when_chosen", term_min_known: 20, term_min_share: 0.5 });
  // The answers of r16b-v3.6 are shared: the three questions and the question of the market are the ones already asked.
  const now = compileSignalStudyAxesV1(template, category, market), earlier = compileSignalStudyAxesV1(SIGNAL_STUDY_TB_TEMPLATE_V3_6, category, market);
  for (const role of ["direction", "target", "use", "market"] as const) assert.equal(now[role]!.question_digest, earlier[role]!.question_digest, role);
  assert.equal(SIGNAL_STUDY_DEFAULT_TEMPLATE_V1, template, "new studies are made with it");
  assert.deepEqual(template, validateSignalStudyTemplateV1(seedV38));
});

test("the rule of local terms comes with the filter or not at all", () => {
  const withMarket = (change: Record<string, unknown>, drop: string[] = []) => {
    const copy = JSON.parse(JSON.stringify(seedV38));
    for (const key of drop) delete copy.rules.cut.market[key];
    Object.assign(copy.rules.cut.market, change);
    return copy;
  };
  assert.throws(() => validateSignalStudyTemplateV1(withMarket({}, ["filter"])), /study_template_invalid/u);
  assert.throws(() => validateSignalStudyTemplateV1(withMarket({}, ["term_min_share"])), /study_template_invalid/u);
  assert.throws(() => validateSignalStudyTemplateV1(withMarket({ filter: "always" })), /study_template_invalid/u);
  assert.throws(() => validateSignalStudyTemplateV1(withMarket({ term_min_share: 0 })), /study_template_invalid/u);
  assert.equal(validateSignalStudyTemplateV1(withMarket({}, ["filter", "term_min_known", "term_min_share"])).rules.cut.market!.filter, undefined);
});

test("the brand's countries only label, the request's countries cut, and a study made before reads its market as it did", () => {
  const rule = template.rules.cut.market!, old = before.rules.cut.market!;
  assert.equal(signalStudyMarketModeV1(cutMarket(rule, "brand")), "label");
  assert.equal(signalStudyMarketModeV1(cutMarket(rule, "request")), "chosen");
  assert.equal(signalStudyMarketModeV1(cutMarket(old, "brand")), "placed");
  assert.equal(signalStudyMarketModeV1(cutMarket(old, "request")), "placed");
  // A cut kept before the source was written is the brand's.
  const { source: _source, ...unsigned } = cutMarket(rule, "brand");
  assert.equal(signalStudyMarketModeV1(unsigned), "label");
  // The rule travels with the cut the study keeps.
  assert.deepEqual([cutMarket(rule, "request").filter, cutMarket(rule, "request").term_min_known, cutMarket(rule, "request").term_min_share], ["when_chosen", 20, 0.5]);
});

test("nothing stops a study for its market from r16b-v3.8, whoever named the countries", () => {
  const rule = template.rules.cut.market!, old = before.rules.cut.market!, elsewhere = { placed: 100, elsewhere: 82 };
  assert.equal(signalStudyMarketStopsV1(cutMarket(rule, "brand"), elsewhere), false, "the country leaves no post out, so there is nothing to protect");
  assert.equal(signalStudyMarketStopsV1(cutMarket(rule, "request"), elsewhere), false);
  // A study made before still stops for the brand's countries, as it did.
  assert.equal(signalStudyMarketStopsV1(cutMarket(old, "brand"), elsewhere), true);
  assert.equal(signalStudyMarketStopsV1(cutMarket(old, "request"), elsewhere), false);
});

test("only a market the request chose is asked before the three questions, and worked out in between", () => {
  const rule = template.rules.cut.market!, label = cutMarket(rule, "brand"), chosen = cutMarket(rule, "request");
  // The country as a label: the answer decides nothing about who is asked, so there is no pass before the three questions.
  assert.equal(signalStudyBeforeAxesV1(label, { market_pass: false, local_placed: false }), "ask_axes");
  assert.equal(signalStudyBeforeAxesV1(label, { market_pass: true, local_placed: false }), "ask_axes");
  // Countries the request named: the pass of the market, then what it found, and only then the three questions.
  assert.equal(signalStudyBeforeAxesV1(chosen, { market_pass: false, local_placed: false }), "ask_market");
  assert.equal(signalStudyBeforeAxesV1(chosen, { market_pass: true, local_placed: false }), "place_local");
  assert.equal(signalStudyBeforeAxesV1(chosen, { market_pass: true, local_placed: true }), "ask_axes");
  // The three questions never go first, even if something of a later step were already kept.
  assert.equal(signalStudyBeforeAxesV1(chosen, { market_pass: false, local_placed: true }), "ask_market");
  // A study made before, and one without a market, ask their three questions at once: the market rides with them or is not asked.
  assert.equal(signalStudyBeforeAxesV1(cutMarket(before.rules.cut.market!, "brand"), { market_pass: false, local_placed: false }), "ask_axes");
  assert.equal(signalStudyBeforeAxesV1(null, { market_pass: false, local_placed: false }), "ask_axes");
});

test("a term of the lexicon is local when enough of the posts the provider places name it and enough of those are in the market", () => {
  const rule = template.rules.cut.market!;
  const counts = [{ term: "seltzer", placed: 40, in_market: 20 }, { term: "bubbles", placed: 40, in_market: 19 }, { term: "fizz", placed: 19, in_market: 19 },
    { term: "soda water", placed: 20, in_market: 20 }, { term: "never seen", placed: 0, in_market: 0 }];
  assert.deepEqual(signalStudyLocalTermsV1(counts, rule), ["seltzer", "soda water"], "half is enough; nineteen posts are too few to tell");
  assert.deepEqual(signalStudyLocalTermsV1(counts, before.rules.cut.market!), [], "a rule without local terms names none");
  assert.deepEqual(signalStudyLocalTermsV1([], rule), []);
});
