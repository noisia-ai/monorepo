import test from "node:test";
import assert from "node:assert/strict";
import seedV310 from "./data/study-templates/triggers-barriers.r16b-v3.10.json";
import { compileSignalStudyAxesV1, SIGNAL_STUDY_DEFAULT_TEMPLATE_V1, SIGNAL_STUDY_PARENT_CHARS_V1, SIGNAL_STUDY_TB_TEMPLATE_V3_9 as before, SIGNAL_STUDY_TB_TEMPLATE_V3_10 as template,
  signalStudyAskedTextV1, signalStudyCutIsScopedV1, signalStudyCutRulesV1, signalStudyMotiveQuestionV1, validateSignalStudyTemplateV1 } from "./signal-study-v1";

const subject = { kind: "category" as const, name: "sparkling water", category: "sparkling water", own_brand: "Brand One", competitors: [], alternatives: [] };

test("r16b-v3.10 is r16b-v3.9 with the thread: one rule of the cut, and instructions that say how a comment is read", () => {
  assert.equal(template.version, "r16b-v3.10");
  assert.deepEqual(template, validateSignalStudyTemplateV1(seedV310));
  assert.equal(SIGNAL_STUDY_DEFAULT_TEMPLATE_V1, template, "new studies are made with it");
  // The cut gains one rule and loses none.
  const { or_parent_names_category, ...cutRest } = template.rules.cut;
  assert.deepEqual([or_parent_names_category, cutRest], [true, before.rules.cut]);
  const { cut: _cutIs, ...otherIs } = template.rules, { cut: _cutWas, ...otherWas } = before.rules;
  assert.deepEqual(otherIs, otherWas);
  // The instructions keep every word they had and add how a comment under a publication is read.
  assert.ok(template.instructions.startsWith(before.instructions) && template.instructions.length > before.instructions.length);
  assert.match(template.instructions.slice(before.instructions.length), /publication a comment replies to.*context only.*takes no stance/su);
  const market = (value: typeof template) => value.axes.find(axis => axis.role === "market")!;
  assert.ok(market(template).instructions!.startsWith(market(before).instructions!) && market(template).instructions!.length > market(before).instructions!.length);
  // Nothing else moves: the questions, their options, the layers and the editorial text are the ones of r16b-v3.9.
  const strip = (value: typeof template) => ({ ...value, version: "", instructions: "", rules: {}, axes: value.axes.map(axis => ({ ...axis, instructions: "" })) });
  assert.deepEqual(strip(template), strip(before));
  // r16b-v3.9 is not touched.
  assert.equal("or_parent_names_category" in before.rules.cut, false);
  // The rule has one value: anything else is not a template.
  assert.throws(() => validateSignalStudyTemplateV1({ ...seedV310, rules: { ...seedV310.rules, cut: { ...seedV310.rules.cut, or_parent_names_category: false } } }));
});

test("the questions of a study that counts the thread are new ones: no answer given without the publication is taken for them", () => {
  const market = { countries: ["NZ"], names: ["New Zealand"] };
  const is = compileSignalStudyAxesV1(template, subject, market), was = compileSignalStudyAxesV1(before, subject, market);
  for (const role of ["direction", "target", "use", "market"] as const) assert.notEqual(is[role]!.question_digest, was[role]!.question_digest, role);
  const motive = { key: "price", name: "Price", definition: "It costs too much." };
  assert.notEqual(signalStudyMotiveQuestionV1(template, subject, motive).question_digest, signalStudyMotiveQuestionV1(before, subject, motive).question_digest);
});

test("the thread makes a cut a scoped one, and a study with its own lexicon keeps it", () => {
  assert.equal(signalStudyCutIsScopedV1({ or_parent_names_category: true }), true);
  assert.equal(signalStudyCutIsScopedV1({}), false);
  // Its own lexicon is then the one read against the publication: the rule stays, the brand's topics and base do not.
  const own = signalStudyCutRulesV1(template.rules.cut, true);
  assert.deepEqual([own.or_parent_names_category, "or_category_topic" in own, "base" in own], [true, false, false]);
});

test("a comment is asked with the publication it replies to in front of it; a post, on its own text", () => {
  assert.equal(signalStudyAskedTextV1("They should leave."), "They should leave.");
  assert.equal(signalStudyAskedTextV1("They should leave.", null), "They should leave.");
  assert.equal(signalStudyAskedTextV1("They should leave.", " \n "), "They should leave.", "an empty publication adds nothing");
  assert.equal(signalStudyAskedTextV1("They should leave.", "The city approved\n  a new bottling plant."),
    "Publication the comment replies to:\nThe city approved a new bottling plant.\n\nComment:\nThey should leave.");
  // A long publication is cut; the comment never is.
  const long = signalStudyAskedTextV1("x".repeat(2000), "word ".repeat(400));
  const [head, comment] = long.split("\n\nComment:\n");
  assert.ok(head!.length <= "Publication the comment replies to:\n".length + SIGNAL_STUDY_PARENT_CHARS_V1);
  assert.equal(comment, "x".repeat(2000));
});
