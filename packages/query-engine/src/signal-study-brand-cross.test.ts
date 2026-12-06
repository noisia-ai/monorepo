import test from "node:test";
import assert from "node:assert/strict";
import { signalStudyBrandCrossV1 } from "./signal-study-v1";

const questions = [{ key: "who_speaks", options: ["citizen", "outlet", "official"] }, { key: "where", options: ["home", "abroad"] }];
const posts = [
  { root_id: "a", about_the_subject: true, direction: "barrier" }, { root_id: "b", about_the_subject: true, direction: "barrier" },
  { root_id: "c", about_the_subject: true, direction: "trigger" }, { root_id: "d", about_the_subject: false, direction: "none" },
  { root_id: "e", about_the_subject: true, direction: "mixed" }, { root_id: "f", about_the_subject: false, direction: "barrier" }];
const answer = (root_id: string, question_key: string, choice: string) => ({ root_id, question_key, choice });

test("a study counts its posts by each answer of the brand's questions, and the side of those about the subject", () => {
  const cross = signalStudyBrandCrossV1({ questions, posts, answers: [
    answer("a", "who_speaks", "citizen"), answer("b", "who_speaks", "citizen"), answer("c", "who_speaks", "official"), answer("d", "who_speaks", "outlet"),
    answer("e", "who_speaks", "citizen"), answer("f", "who_speaks", "outlet"), answer("a", "where", "home"), answer("c", "where", "abroad")] });
  assert.deepEqual(cross[0], { key: "who_speaks", answered: 6, options: {
    citizen: { mentions: 3, about_the_subject: 3, barrier: 2, trigger: 0, mixed: 1 },
    // A post with a side that does not count toward the subject is a post of the cut and no more.
    outlet: { mentions: 2, about_the_subject: 0, barrier: 0, trigger: 0, mixed: 0 },
    official: { mentions: 1, about_the_subject: 1, barrier: 0, trigger: 1, mixed: 0 } } });
  // A question asked of part of the corpus says how many posts it answered: the rest are in no option.
  assert.deepEqual(cross[1], { key: "where", answered: 2, options: {
    home: { mentions: 1, about_the_subject: 1, barrier: 1, trigger: 0, mixed: 0 }, abroad: { mentions: 1, about_the_subject: 1, barrier: 0, trigger: 1, mixed: 0 } } });
});

test("every option of a question is there even when no post chose it, in the order the question has them", () => {
  const cross = signalStudyBrandCrossV1({ questions, posts, answers: [answer("a", "who_speaks", "official")] });
  assert.deepEqual(Object.keys(cross[0]!.options), ["citizen", "outlet", "official"]);
  assert.deepEqual(cross[0]!.options.citizen, { mentions: 0, about_the_subject: 0, barrier: 0, trigger: 0, mixed: 0 });
  assert.equal(cross[1]!.answered, 0);
});

test("an answer that is no option of the question today, or of a post outside the cut, is in no option", () => {
  const cross = signalStudyBrandCrossV1({ questions, posts, answers: [answer("a", "who_speaks", "company"), answer("zz", "who_speaks", "citizen"), answer("b", "other_question", "citizen")] });
  // The post answered, so it is counted as answered; its old option is not one the study can show.
  assert.equal(cross[0]!.answered, 1);
  assert.equal(Object.values(cross[0]!.options).reduce((sum, option) => sum + option.mentions, 0), 0);
  assert.equal("company" in cross[0]!.options, false);
});

test("a brand without questions gives nothing to cross", () => {
  assert.deepEqual(signalStudyBrandCrossV1({ questions: [], posts, answers: [] }), []);
});
