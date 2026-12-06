import test from "node:test";
import assert from "node:assert/strict";
import seedV39 from "./data/study-templates/triggers-barriers.r16b-v3.9.json";
import { SIGNAL_STUDY_DEFAULT_TEMPLATE_V1, SIGNAL_STUDY_TB_TEMPLATE_V3_8 as before, SIGNAL_STUDY_TB_TEMPLATE_V3_9 as template, signalStudyCutRulesV1, validateSignalStudyTemplateV1 } from "./signal-study-v1";

test("r16b-v3.9 is r16b-v3.8 counted on the base of the category: only that rule of the cut is added", () => {
  const { version: _version, rules: rulesIs, ...restIs } = template, { version: _was, rules: rulesWas, ...restWas } = before;
  assert.equal(template.version, "r16b-v3.9");
  assert.deepEqual(restIs, restWas, "the same questions, wordings and editorial text: the answers already paid for are shared");
  const { cut: cutIs, ...otherIs } = rulesIs, { cut: cutWas, ...otherWas } = rulesWas;
  assert.deepEqual(otherIs, otherWas);
  const { base, ...cutRestIs } = cutIs;
  assert.deepEqual([base, cutRestIs], ["category_not_passing", cutWas]);
  // r16b-v3.8 is not touched: it counts on the whole category, as every study made with it did.
  assert.equal("base" in before.rules.cut, false);
  assert.equal(SIGNAL_STUDY_DEFAULT_TEMPLATE_V1, template, "new studies are made with it");
  assert.deepEqual(template, validateSignalStudyTemplateV1(seedV39));
  // A study with its own lexicon keeps the rule: its subject is its own, but an article that names it in passing is still one.
  assert.equal(signalStudyCutRulesV1(template.rules.cut, true).base, "category_not_passing");
  // The rule has one value: anything else is not a template.
  assert.throws(() => validateSignalStudyTemplateV1({ ...seedV39, rules: { ...seedV39.rules, cut: { ...seedV39.rules.cut, base: "category" } } }));
});
