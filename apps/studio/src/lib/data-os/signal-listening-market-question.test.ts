import assert from "node:assert/strict";
import test from "node:test";
import { validateSignalListeningConfigurationV1, signalListeningMarketQuestionV1 } from "@noisia/query-engine";
import type { SignalListeningStateV1 } from "@noisia/db";
import { listeningDraftFromQuestionsV1, listeningInputFromDraftV1 } from "../../components/brands/ListeningQuestions";
import { listeningQuestionInputSchemaV1, listeningSaveInputSchemaV1 } from "./signal-listening-api";

type Questions = SignalListeningStateV1["configuration"]["questions"];
const stored = [
  { key: "market", text: "Which market is this mention about?", scope: "all", active: true, origin: "agent", human_locked: false, role: "market",
    options: [{ key: "north", definition: "It is about the north market.", country: "MX" }, { key: "south", definition: "It is about the south market.", country: "CL" },
      { key: "elsewhere", definition: "It is about another market." }] },
  { key: "stance", text: "What is the stance of this mention?", scope: "all", active: true, origin: "brand_os", human_locked: true,
    options: [{ key: "for", definition: "It supports it." }, { key: "against", definition: "It rejects it." }] },
] as unknown as Questions;

test("saving from the questions screen keeps which question places a mention in its market, and the country of each option", () => {
  const draft = listeningDraftFromQuestionsV1(stored);
  // A person adds a question and an option to the market question, and edits another question: nothing else is touched.
  draft.push({ id: "new", key: "", text: "Who is this mention addressed to?", scope: "all", active: true,
    options: [{ id: "a", key: "", name: "Government", definition: "It is addressed to a government." }, { id: "b", key: "", name: "Nobody", definition: "It is addressed to nobody." }] });
  draft[0]!.options.push({ id: "c", key: "", name: "East", definition: "It is about the east market." });
  draft[1]!.text = "What is the stance of this mention towards the subject?";
  const input = listeningInputFromDraftV1(draft, ["voice", "promotion"]);
  assert.ok(input);
  const market = input.find(question => question.key === "market")!;
  assert.equal(market.role, "market");
  assert.deepEqual(market.options.map(option => [option.key, option.country]), [["north", "MX"], ["south", "CL"], ["elsewhere", undefined], ["east", undefined]]);
  // No other question gains the mark or a country.
  for (const question of input.filter(item => item.key !== "market")) {
    assert.equal("role" in question, false);
    assert.equal(question.options.some(option => "country" in option), false);
  }
  assert.equal(listeningSaveInputSchemaV1.safeParse({ expected_revision: 3, questions: input }).success, true, "the API takes back what the screen read");
  // What is saved is still the brand's market question for a study.
  const configuration = validateSignalListeningConfigurationV1({ contract_version: "signal-listening-config-v1", model: "jev-1.13.0", category: "sparkling water",
    lexicon_terms: [], candidate_language: "en", base: ["voice", "promotion"], defined_topics: [], discovered: { candidates_per_root: 4 }, questions: input });
  assert.deepEqual(signalListeningMarketQuestionV1(configuration), { key: "market", countries: { north: "MX", south: "CL" } });
});

test("the API accepts the mark and a country only in their form; the configuration decides whether they make sense together", () => {
  const question = { key: "market", text: "Which market?", scope: "all", active: true,
    options: [{ key: "north", definition: "North.", country: "MX" }, { key: "elsewhere", definition: "Elsewhere." }] };
  assert.equal(listeningQuestionInputSchemaV1.safeParse({ ...question, role: "market" }).success, true);
  assert.equal(listeningQuestionInputSchemaV1.safeParse({ ...question, role: "language" }).success, false);
  for (const country of ["mx", "MEX", "M1", ""]) {
    assert.equal(listeningQuestionInputSchemaV1.safeParse({ ...question, role: "market",
      options: [{ key: "north", definition: "North.", country }, { key: "elsewhere", definition: "Elsewhere." }] }).success, false, country);
  }
  assert.equal(listeningQuestionInputSchemaV1.safeParse({ ...question, role: "market", workspace_id: "injected" }).success, false);
});
