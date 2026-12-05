import test from "node:test";
import assert from "node:assert/strict";
import seedV36 from "./data/study-templates/triggers-barriers.r16b-v3.6.json";
import seedV37 from "./data/study-templates/triggers-barriers.r16b-v3.7.json";
import {
  compileSignalStudyAxesV1, signalStudyMotiveQuestionV1, SIGNAL_STUDY_DEFAULT_TEMPLATE_V1, SIGNAL_STUDY_TB_TEMPLATE_V3_6 as before, SIGNAL_STUDY_TB_TEMPLATE_V3_7 as template,
  validateSignalStudyTemplateV1, type SignalStudySubjectV1,
} from "./signal-study-v1";

const category: SignalStudySubjectV1 = { kind: "category", name: "sparkling water", category: "sparkling water", own_brand: "Brand One", competitors: ["Brand Two"], alternatives: [] };
const brand: SignalStudySubjectV1 = { ...category, kind: "own_brand", name: "Brand One" };
const market = { countries: ["NZ"], names: ["New Zealand"] };

test("r16b-v3.7 is r16b-v3.6 with one line moved: a post is a member of a motive from 0.70 of its answer", () => {
  assert.equal(template.version, "r16b-v3.7");
  assert.equal(template.rules.motive_approval_min, 0.7);
  assert.equal(before.rules.motive_approval_min, 0.85);
  // Nothing else differs, in the file or once read.
  const { version: _was, rules: { motive_approval_min: _line, ...rulesWere }, ...restWere } = seedV36;
  const { version: _is, rules: { motive_approval_min: _moved, ...rulesAre }, ...restAre } = seedV37;
  assert.deepEqual({ ...restAre, rules: rulesAre }, { ...restWere, rules: rulesWere });
  assert.deepEqual({ ...template, version: before.version, rules: { ...template.rules, motive_approval_min: before.rules.motive_approval_min } }, before);
  // The lines of direction and the cut are the ones of r16b-v3.6.
  assert.deepEqual(template.rules.direction_min_probability_by, { barrier: 0.5, mixed: 0.85 });
  assert.equal(template.rules.direction_min_probability, 0.7);
  assert.deepEqual(template.rules.cut, before.rules.cut);
});

test("r16b-v3.7 asks the questions of r16b-v3.6, so the answers already paid are the ones it reads", () => {
  for (const subject of [category, brand]) {
    const was = compileSignalStudyAxesV1(before, subject, market), is = compileSignalStudyAxesV1(template, subject, market);
    for (const role of ["direction", "target", "use", "market"] as const) assert.equal(is[role]!.question_digest, was[role]!.question_digest, role);
  }
  // A motive is asked with the same words too.
  assert.deepEqual(template.motive_question, before.motive_question);
  assert.equal(template.instructions, before.instructions);
  const wording = { key: "costs_too_much", name: "Costs too much", definition: "The speaker says the price holds them back." };
  assert.deepEqual(signalStudyMotiveQuestionV1(template, category, wording), signalStudyMotiveQuestionV1(before, category, wording));
});

test("r16b-v3.7 and r16b-v3.6 still load for the studies made with them, and the default template keeps the line of r16b-v3.7", () => {
  assert.equal(template.version, "r16b-v3.7");
  assert.equal(SIGNAL_STUDY_DEFAULT_TEMPLATE_V1.rules.motive_approval_min, template.rules.motive_approval_min);
  assert.deepEqual(validateSignalStudyTemplateV1(JSON.parse(JSON.stringify(before))), before);
  assert.deepEqual(before, validateSignalStudyTemplateV1(seedV36));
  assert.equal(before.version, "r16b-v3.6");
});
