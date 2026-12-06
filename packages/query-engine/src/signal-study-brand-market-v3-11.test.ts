import test from "node:test";
import assert from "node:assert/strict";
import seedV311 from "./data/study-templates/triggers-barriers.r16b-v3.11.json";
import { compileSignalListeningConfigurationV1, signalListeningBaseConfigurationV1, signalListeningMarketQuestionV1, validateSignalListeningConfigurationV1 } from "./signal-listening-config-v1";
import { compileSignalStudyAxesV1, SIGNAL_STUDY_DEFAULT_TEMPLATE_V1, SIGNAL_STUDY_TB_TEMPLATE_V3_10 as before, SIGNAL_STUDY_TB_TEMPLATE_V3_11 as template,
  signalStudyCutMarketOfRequestV1, signalStudyMotiveQuestionV1, validateSignalStudyTemplateV1 } from "./signal-study-v1";

const subject = { kind: "category" as const, name: "sparkling water", category: "sparkling water", own_brand: "Brand One", competitors: [], alternatives: [] };

test("r16b-v3.11 is r16b-v3.10 with the brand's market question read first: one rule of the market is added", () => {
  assert.equal(template.version, "r16b-v3.11");
  assert.deepEqual(template, validateSignalStudyTemplateV1(seedV311));
  assert.equal(SIGNAL_STUDY_DEFAULT_TEMPLATE_V1, template, "new studies are made with it");
  const { brand_question, ...marketRest } = template.rules.cut.market!;
  assert.deepEqual([brand_question, marketRest], ["first", before.rules.cut.market]);
  assert.deepEqual({ ...template, version: "", rules: { ...template.rules, cut: { ...template.rules.cut, market: null } } },
    { ...before, version: "", rules: { ...before.rules, cut: { ...before.rules.cut, market: null } } });
  assert.equal("brand_question" in before.rules.cut.market!, false);
  // The rule has one value, and it travels with the market a study freezes.
  assert.throws(() => validateSignalStudyTemplateV1({ ...seedV311, rules: { ...seedV311.rules, cut: { ...seedV311.rules.cut, market: { ...seedV311.rules.cut.market, brand_question: "last" } } } }));
  assert.equal(signalStudyCutMarketOfRequestV1(template.rules.cut.market!, null, { countries: ["NZ"], names: ["New Zealand"] }).brand_question, "first");
});

test("the questions of r16b-v3.11 are the ones of r16b-v3.10: the answers already paid for are shared", () => {
  const market = { countries: ["NZ"], names: ["New Zealand"] };
  const is = compileSignalStudyAxesV1(template, subject, market), was = compileSignalStudyAxesV1(before, subject, market);
  for (const role of ["direction", "target", "use", "market"] as const) assert.equal(is[role]!.question_digest, was[role]!.question_digest, role);
  const motive = { key: "price", name: "Price", definition: "It costs too much." };
  assert.equal(signalStudyMotiveQuestionV1(template, subject, motive).question_digest, signalStudyMotiveQuestionV1(before, subject, motive).question_digest);
});

const base = signalListeningBaseConfigurationV1({ category: "sparkling water", lexicon_terms: ["seltzer"], candidate_language: "en", defined_topics: [] });
const question = (key: string, extra: Record<string, unknown> = {}, countries: Record<string, string> = {}) => ({ key, text: "Where is this mention from?", scope: "all" as const, active: true,
  origin: "brand_os" as const, human_locked: false, ...extra,
  options: [{ key: "home", definition: "From New Zealand.", ...(countries.home ? { country: countries.home } : {}) },
    { key: "other", definition: "From anywhere else.", ...(countries.other ? { country: countries.other } : {}) }] });

test("a brand says which of its questions is the market's and the country of each option; nothing of what is asked changes", () => {
  const plain = validateSignalListeningConfigurationV1({ ...base, questions: [question("where_from")] });
  const marked = validateSignalListeningConfigurationV1({ ...base, questions: [question("where_from", { role: "market" }, { home: "NZ" })] });
  assert.deepEqual(signalListeningMarketQuestionV1(marked), { key: "where_from", countries: { home: "NZ" } });
  assert.equal(signalListeningMarketQuestionV1(plain), null);
  // The classifier is sent the same question, so its answers stay: marking it asks nothing again.
  assert.equal(compileSignalListeningConfigurationV1(marked).choices[0]!.question_digest, compileSignalListeningConfigurationV1(plain).choices[0]!.question_digest);
  // The mark and the countries are kept when the configuration is stored again.
  assert.deepEqual(validateSignalListeningConfigurationV1(marked), marked);
  // A question switched off is not the market's.
  assert.equal(signalListeningMarketQuestionV1(validateSignalListeningConfigurationV1({ ...base, questions: [question("where_from", { role: "market", active: false }, { home: "NZ" })] })), null);
});

test("a configuration with two market questions, a market question that names no country, or a country outside one, is refused", () => {
  const refused = (questions: unknown[]) => assert.throws(() => validateSignalListeningConfigurationV1({ ...base, questions }), /listening_configuration_invalid/u);
  refused([question("where_from", { role: "market" }, { home: "NZ" }), question("where_else", { role: "market" }, { home: "AU" })]);
  refused([question("where_from", { role: "market" })]);
  refused([question("where_from", {}, { home: "NZ" })]);
  refused([question("where_from", { role: "market" }, { home: "nz" })]);
  refused([question("where_from", { role: "country" }, { home: "NZ" })]);
});
