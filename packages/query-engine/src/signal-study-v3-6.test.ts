import test from "node:test";
import assert from "node:assert/strict";
import seedV35 from "./data/study-templates/triggers-barriers.r16b-v3.5.json";
import {
  compileSignalStudyAxesV1, resolveSignalStudyAxesV1, signalStudyCategoryTopicKeysV1, signalStudyCommonLineRulesV1, signalStudyCutIsScopedV1, signalStudyCutRulesV1, signalStudyInMotivePoolV1,
  SIGNAL_STUDY_TB_TEMPLATE_V1, SIGNAL_STUDY_TB_TEMPLATE_V2, SIGNAL_STUDY_TB_TEMPLATE_V3, SIGNAL_STUDY_TB_TEMPLATE_V3_2, SIGNAL_STUDY_TB_TEMPLATE_V3_3,
  SIGNAL_STUDY_TB_TEMPLATE_V3_4, SIGNAL_STUDY_TB_TEMPLATE_V3_5 as before, SIGNAL_STUDY_TB_TEMPLATE_V3_6 as template, validateSignalStudyTemplateV1,
  type SignalStudySubjectV1,
} from "./signal-study-v1";

const category: SignalStudySubjectV1 = { kind: "category", name: "sparkling water", category: "sparkling water", own_brand: "Brand One", competitors: ["Brand Two"], alternatives: [] };
const brand: SignalStudySubjectV1 = { ...category, kind: "own_brand", name: "Brand One" };

test("every earlier template reads the same under the stricter cut, and r16b-v3.5 is the file it was", () => {
  for (const earlier of [SIGNAL_STUDY_TB_TEMPLATE_V1, SIGNAL_STUDY_TB_TEMPLATE_V2, SIGNAL_STUDY_TB_TEMPLATE_V3, SIGNAL_STUDY_TB_TEMPLATE_V3_2, SIGNAL_STUDY_TB_TEMPLATE_V3_3,
    SIGNAL_STUDY_TB_TEMPLATE_V3_4, before]) {
    assert.deepEqual(validateSignalStudyTemplateV1(JSON.parse(JSON.stringify(earlier))), earlier, earlier.version);
  }
  assert.deepEqual(before, seedV35, "nothing is added to a stored template when it is read");
});

test("the cut takes no unknown field and no unknown voice", () => {
  const cut = (extra: Record<string, unknown>) => ({ ...template, rules: { ...template.rules, cut: { ...template.rules.cut, ...extra } } });
  assert.throws(() => validateSignalStudyTemplateV1(cut({ country: "x" })));
  assert.throws(() => validateSignalStudyTemplateV1(cut({ also_voices: { robot: 0.5 } })));
  assert.throws(() => validateSignalStudyTemplateV1(cut({ also_voices: { unknown: 1.5 } })));
  assert.throws(() => validateSignalStudyTemplateV1(cut({ voice: "creator" })));
  assert.doesNotThrow(() => validateSignalStudyTemplateV1(cut({ also_voices: { unknown: 0.7, creator: 0.5 } })));
});

test("r16b-v3.6 widens the cut, lowers only the barrier line and asks its three questions again", () => {
  assert.equal(template.version, "r16b-v3.6");
  assert.deepEqual(template.rules.cut, { voice: "individual", promotion_max: 0.85, also_voices: { unknown: 0.7 }, exclude_hashtag_only: true,
    require_category_lexicon: true, or_category_topic: true, market: { page_min_known: 2, page_min_share: 0.8, elsewhere_min: 0.7, mismatch_max_share: 0.5, mismatch_min_known: 20 } });
  assert.equal(template.rules.direction_min_probability, 0.7);
  assert.deepEqual(template.rules.direction_min_probability_by, { barrier: 0.5, mixed: 0.85 });
  assert.equal(template.rules.competitor_as_category, true);
  // The motives (H2) move the grouping, the candidates and add their checks; nothing else moved.
  const moved = ["cut", "direction_min_probability_by", "group_targets", "competitor_as_category", "roots_per_group", "min_groups", "min_group", "random_sample",
    "motive_candidates", "group_by_direction", "motive_min_mentions", "motive_min_share", "motive_merge_overlap", "motive_literal_min"];
  const without = (rules: object) => Object.fromEntries(Object.entries(rules).filter(([key]) => !moved.includes(key)));
  assert.deepEqual(without(template.rules), without(before.rules), "no other rule moved");
  assert.deepEqual([template.rules.roots_per_group, template.rules.min_groups, template.rules.max_groups, template.rules.min_group, template.rules.random_sample,
    template.rules.far_sample, template.rules.motive_candidates], [50, 12, 36, 15, 25, 5, 6]);
  assert.deepEqual([template.rules.group_by_direction, template.rules.motive_min_mentions, template.rules.motive_min_share, template.rules.motive_merge_overlap,
    template.rules.motive_literal_min], [true, 15, 0.015, 0.6, 0.7]);
  const now = compileSignalStudyAxesV1(template, category), then = compileSignalStudyAxesV1(before, category);
  for (const axis of ["direction", "target", "use"] as const) assert.notEqual(now[axis].question_digest, then[axis].question_digest, axis);
  // Same options, but the competing brand named as the product has its own, and the market question is new.
  const options = (axes: typeof template.axes) => axes.filter(axis => axis.role !== "market")
    .map(axis => axis.options.map(option => option.key).filter(key => key !== "competitor_as_product"));
  assert.deepEqual(options(template.axes), options(before.axes), "same options");
});

test("a stance counts when it is a claim the speaker states, and none keeps the neutral question and the joke without a claim", () => {
  const axis = template.axes.find(item => item.role === "direction")!, option = (key: string) => axis.options.find(item => item.key === key)!.definition;
  assert.match(axis.text, /claim/u);
  assert.match(option("trigger"), /worth/u);
  assert.match(option("barrier"), /health|safe/u);
  assert.match(option("none"), /neutral question/u);
  assert.match(template.instructions, /instance of the category/u);
  assert.match(template.instructions, /Do not infer irony from political vocabulary alone/u);
  const use = template.axes.find(item => item.role === "use")!.options.find(item => item.key === "figurative_or_ironic")!.definition;
  assert.match(use, /person or (a )?group/u);
});

test("barrier counts from 0.50 and trigger from 0.70, and the common line puts barrier back at 0.70", () => {
  const read = (direction: string, probability: number, rules = template.rules) =>
    resolveSignalStudyAxesV1(category, { direction, target: "category", use: "literal", direction_probability: probability }, rules).direction;
  assert.equal(read("barrier", 0.55), "barrier");
  assert.equal(read("barrier", 0.55, before.rules), "none");
  assert.equal(read("trigger", 0.6), "none");
  assert.equal(read("mixed", 0.8), "none");
  const common = signalStudyCommonLineRulesV1(template.rules);
  assert.deepEqual(common.direction_min_probability_by, { barrier: 0.7, mixed: 0.85 });
  assert.equal(read("barrier", 0.55, common), "none");
  assert.equal(read("barrier", 0.75, common), "barrier");
  assert.deepEqual(signalStudyCommonLineRulesV1(before.rules), before.rules, "a template without a lower line is its own common line");
});

test("a competing brand named as the product counts toward a category, apart, and never toward a brand", () => {
  // «Brand Two is full of additives, it is bad for you»: the stance speaks of the product, and holds for the category.
  const answers = { direction: "barrier", target: "competitor_as_product", use: "literal", direction_probability: 0.9 };
  const now = resolveSignalStudyAxesV1(category, answers, template.rules);
  assert.deepEqual([now.aggregate, now.competitor_as_category, now.target], ["subject", true, "competitor_as_product"]);
  assert.equal(signalStudyInMotivePoolV1(template, now), true);
  // «I switched from Brand Two to Brand One»: a choice among brands stays with the competitor, also in a category study.
  const choice = resolveSignalStudyAxesV1(category, { ...answers, direction: "trigger", target: "competitor_brand" }, template.rules);
  assert.deepEqual([choice.aggregate, choice.competitor_as_category], ["competitor", false]);
  assert.equal(signalStudyInMotivePoolV1(template, choice), false);
  // An earlier template has no option for the product: a competing brand is a competitor, as it was.
  const then = resolveSignalStudyAxesV1(category, { ...answers, target: "competitor_brand" }, before.rules);
  assert.deepEqual([then.aggregate, then.competitor_as_category], ["competitor", false]);
  assert.equal(signalStudyInMotivePoolV1(before, then), false);
  const ofBrand = resolveSignalStudyAxesV1(brand, answers, template.rules);
  assert.deepEqual([ofBrand.aggregate, ofBrand.competitor_as_category], ["competitor", false]);
  const figurative = resolveSignalStudyAxesV1(category, { ...answers, use: "figurative_or_ironic" }, template.rules);
  assert.deepEqual([figurative.aggregate, figurative.competitor_as_category], ["figurative_or_ironic", false]);
  const own = resolveSignalStudyAxesV1(category, { ...answers, target: "category" }, template.rules);
  assert.equal(own.competitor_as_category, false);
});

test("only the brand's lexicon over private people is not kept with the study", () => {
  assert.equal(signalStudyCutIsScopedV1(before.rules.cut), false);
  assert.equal(signalStudyCutIsScopedV1({ ...before.rules.cut, lexicon_terms: ["seltzer"] }), true);
  assert.equal(signalStudyCutIsScopedV1({ ...before.rules.cut, lexicon_terms: [] }), false);
  assert.equal(signalStudyCutIsScopedV1(template.rules.cut), true);
  // A study with its own lexicon is about its own subject: the brand's category topics do not widen its cut.
  assert.equal(signalStudyCutRulesV1(template.rules.cut, true).or_category_topic, undefined);
  assert.equal(signalStudyCutRulesV1(template.rules.cut, false).or_category_topic, true);
  assert.deepEqual(signalStudyCutRulesV1(before.rules.cut, true), before.rules.cut);
  assert.equal(signalStudyCutIsScopedV1({ ...before.rules.cut, also_voices: { unknown: 0.7 } }), true);
});

test("the topics of the category are those of its domain in the catalog", () => {
  const catalog = [{ topic_key: "taste", domain: "category" }, { topic_key: "price", domain: "category" }, { topic_key: "football", domain: "outside" },
    { topic_key: "flavour", domain: "adjacent" }, { topic_key: "taste", domain: "category" }, { domain: "category" }, null];
  assert.deepEqual(signalStudyCategoryTopicKeysV1(catalog), ["price", "taste"]);
  for (const nothing of [null, undefined, {}, "x", [null, 3]]) assert.deepEqual(signalStudyCategoryTopicKeysV1(nothing), []);
});

test("the target question tells the product of the category from a choice among brands", () => {
  const options = template.axes.find(axis => axis.role === "target")!.options, definition = (key: string) => options.find(item => item.key === key)!.definition;
  assert.deepEqual(options.map(item => item.key), ["category", "own_brand", "competitor_as_product", "competitor_brand", "alternative"]);
  assert.match(definition("competitor_as_product"), /named as the product of the category: the stance speaks of the product itself/u);
  assert.match(definition("competitor_brand"), /choice among brands: preferring it or not, switching to it or away from it, or comparing it/u);
  assert.match(definition("competitor_brand"), /not automatically rejection of the category/u);
  assert.match(template.instructions, /a choice among brands, not a stance toward the category/u);
  assert.deepEqual(template.rules.group_targets, ["category", "own_brand", "competitor_as_product", "alternative"]);
});
