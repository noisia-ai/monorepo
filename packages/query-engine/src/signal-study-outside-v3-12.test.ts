import test from "node:test";
import assert from "node:assert/strict";
import seedV312 from "./data/study-templates/triggers-barriers.r16b-v3.12.json";
import { compileSignalStudyAxesV1, SIGNAL_STUDY_DEFAULT_TEMPLATE_V1, SIGNAL_STUDY_TB_TEMPLATE_V3_11 as before, SIGNAL_STUDY_TB_TEMPLATE_V3_12 as template, signalStudyCutIsScopedV1,
  signalStudyCutRulesV1, validateSignalStudyTemplateV1 } from "./signal-study-v1";

const subject = { kind: "category" as const, name: "sparkling water", category: "sparkling water", own_brand: "Brand One", competitors: [], alternatives: [] };

test("r16b-v3.12 is r16b-v3.11 without what is outside the brand's subject: one rule of the cut is added", () => {
  assert.equal(template.version, "r16b-v3.12");
  assert.deepEqual(template, validateSignalStudyTemplateV1(seedV312));
  assert.deepEqual(SIGNAL_STUDY_DEFAULT_TEMPLATE_V1.rules.cut, template.rules.cut, "the template new studies are made with keeps it");
  const { without_outside_topics, ...cutRest } = template.rules.cut;
  assert.deepEqual([without_outside_topics, cutRest], [true, before.rules.cut]);
  assert.deepEqual({ ...template, version: "", rules: { ...template.rules, cut: null } }, { ...before, version: "", rules: { ...before.rules, cut: null } });
  assert.equal("without_outside_topics" in before.rules.cut, false);
  // The rule has one value: anything else is not a template.
  assert.throws(() => validateSignalStudyTemplateV1({ ...seedV312, rules: { ...seedV312.rules, cut: { ...seedV312.rules.cut, without_outside_topics: false } } }));
});

test("the questions of r16b-v3.12 are the ones of r16b-v3.11: nothing is asked again for the new rule", () => {
  const market = { countries: ["NZ"], names: ["New Zealand"] };
  const is = compileSignalStudyAxesV1(template, subject, market), was = compileSignalStudyAxesV1(before, subject, market);
  for (const role of ["direction", "target", "use", "market"] as const) assert.equal(is[role]!.question_digest, was[role]!.question_digest, role);
});

test("the rule makes a cut a scoped one, and a study with its own lexicon does not take it", () => {
  assert.equal(signalStudyCutIsScopedV1({ without_outside_topics: true }), true);
  // Its own subject is another one: a topic outside the brand's may be the very thing it studies.
  assert.equal("without_outside_topics" in signalStudyCutRulesV1(template.rules.cut, true), false);
  assert.equal(signalStudyCutRulesV1(template.rules.cut, false).without_outside_topics, true);
});
