import test from "node:test";
import assert from "node:assert/strict";
import {
  readSignalCategoryFocusV1, signalCategoryFocusQuestionV1, signalCategoryFocusStateV1, signalCategoryFocusTermPositionsV1, signalCategoryUniverseV1, signalCategoryFocusLeavesV1, signalCategoryFocusLeavesSqlV1,
  SIGNAL_CATEGORY_FOCUS_EXCLUSION_V1,
  SIGNAL_CATEGORY_FOCUS_GAP_V1, SIGNAL_CATEGORY_FOCUS_RULE_V1 as rule,
} from "./signal-category-focus-v1";

const lexicon = ["sparkling water", "seltzer", "agua mineral"];
/** A long text: filler words, with the given sentences set at the given positions. */
function article(length: number, placed: Record<number, string> = {}) {
  let text = "";
  const at = Object.keys(placed).map(Number).sort((a, b) => a - b);
  for (let word = 0; text.length < length; word++) {
    const next = at.find(position => position <= text.length && !text.includes(placed[position]!));
    text += next !== undefined ? `${placed[next]} ` : `word${word % 97} `;
  }
  return text.trim();
}

test("a term of the category is found as a whole word, whatever its accents and case", () => {
  assert.deepEqual(signalCategoryFocusTermPositionsV1("Seltzer is fine. seltzers are not counted, nor is aSELTZERb.", lexicon), [0]);
  assert.deepEqual(signalCategoryFocusTermPositionsV1("Compré AGUA MINERAL y agua minerál, no aguamineral.", lexicon), [7, 22]);
  assert.deepEqual(signalCategoryFocusTermPositionsV1("nothing here", lexicon), []);
  assert.deepEqual(signalCategoryFocusTermPositionsV1("seltzer", ["", "  "]), [], "an empty term matches nothing");
  // The database puts a mention in the category after turning whatever is not a letter or a digit into one space; the
  // same words apart by a line break, several spaces, a hyphen or an underscore are the same term here.
  assert.deepEqual(signalCategoryFocusTermPositionsV1("sparkling\nwater, sparkling   water; Sparkling-Water and #sparkling_water. Not sparklingwater nor sparkling waters.", lexicon), [0, 17, 36, 57]);
  assert.deepEqual(signalCategoryFocusTermPositionsV1("agua—mineral y agua, mineral", ["  Agua   Mineral "]), [0, 15], "and a term is its words, however it was typed");
  assert.deepEqual(signalCategoryFocusTermPositionsV1("a_seltzer_b, seltzer2 and 2seltzer", lexicon), [2], "an underscore ends a word, a digit does not");
  assert.deepEqual(signalCategoryFocusTermPositionsV1("c++ (c) c", ["c++", "(c)"]), [0, 5, 8], "a term is read by its letters and digits, never as a pattern");
});

test("a short text is read whole, with a last line that says how long it is and how often the category appears", () => {
  const read = signalCategoryFocusStateV1({ text: "  I only drink seltzer at lunch, and seltzer at dinner.  ", lexicon_terms: lexicon });
  assert.equal(read.state, "I only drink seltzer at lunch, and seltzer at dinner.\n\n---\nNot part of the text: in the full text, which is 53 characters long, terms of the category appear 2 times.");
  assert.deepEqual([read.windowed, read.terms, read.chars], [false, 2, 53]);
  assert.match(read.input_digest, /^sha256:[0-9a-f]{64}$/u);
  assert.match(signalCategoryFocusStateV1({ text: "seltzer", lexicon_terms: lexicon }).state, /appear 1 time\.$/u);
});

test("a long text whose first term is within what is read anyway is read from its beginning", () => {
  const text = article(6000, { 900: "Then someone opened a seltzer." });
  const read = signalCategoryFocusStateV1({ text, lexicon_terms: lexicon });
  const body = read.state.split("\n\n---\n")[0]!;
  assert.equal(read.windowed, false);
  assert.ok(body.length <= rule.read_chars && body.length > rule.read_chars - 20 && text.startsWith(body), "its first 1,400 characters, cut at a word");
  assert.ok(body.includes("opened a seltzer"));
  assert.equal(body.includes(SIGNAL_CATEGORY_FOCUS_GAP_V1.trim()), false);
});

test("a long text that names the category only further down is read as its beginning and a window around that passage", () => {
  const text = article(9000, { 3000: "Among the sponsors was a seltzer brand.", 7000: "The seltzer came back later." });
  const read = signalCategoryFocusStateV1({ text, lexicon_terms: lexicon });
  const [body, note] = read.state.split("\n\n---\n") as [string, string];
  const [head, window] = body.split(SIGNAL_CATEGORY_FOCUS_GAP_V1) as [string, string];
  assert.equal(read.windowed, true);
  // The beginning says what the text is about; without it the classifier would only see the passage that names the category.
  assert.ok(text.startsWith(head) && head.length <= rule.head_chars && head.length > rule.head_chars - 20);
  // The window sits around the first term after that beginning: about 300 characters before it and 700 after.
  const term = text.indexOf("seltzer"), start = text.indexOf(window);
  assert.ok(start > 0 && window.includes("Among the sponsors was a seltzer brand."));
  assert.ok(term - start <= rule.window_before && term - start > rule.window_before - 20, "about three hundred characters before the term");
  assert.ok(window.length <= rule.window_chars && window.length > rule.window_chars - 20);
  assert.equal(window.includes("came back later"), false, "the second mention is too far down to be read");
  assert.ok(/^\S/u.test(window) && !/^[^\s]*$/u.test(window) && (start === 0 || /\s/u.test(text[start - 1]!)), "it starts at a word");
  // What is not read still counts in the note: the whole text is nine thousand characters and names the category twice.
  assert.equal(note, `Not part of the text: in the full text, which is ${text.length} characters long, terms of the category appear 2 times.`);
  assert.ok(body.length <= rule.read_chars + SIGNAL_CATEGORY_FOCUS_GAP_V1.length);
});

test("a term cut off by the end of the opening is not read there: the text is read through a window around it", () => {
  // The only term starts at character 1,395 and ends past 1,400: the opening, cut at a word, would not show it.
  const text = "word ".repeat(279) + "seltzer " + "tail ".repeat(200);
  assert.equal(text.indexOf("seltzer"), 1395);
  const read = signalCategoryFocusStateV1({ text, lexicon_terms: lexicon });
  const [head, window] = read.state.split("\n\n---\n")[0]!.split(SIGNAL_CATEGORY_FOCUS_GAP_V1) as [string, string];
  assert.deepEqual([read.windowed, read.terms, head.includes("seltzer"), window.includes(" seltzer tail")], [true, 1, false, true]);
  // Two characters earlier it ends at 1,400 and fits whole in the opening: the text is read from its beginning as before.
  const fits = signalCategoryFocusStateV1({ text: "word ".repeat(278) + "wo seltzer " + "tail ".repeat(200), lexicon_terms: lexicon });
  assert.deepEqual([fits.windowed, fits.state.split("\n\n---\n")[0]!.endsWith("wo seltzer")], [false, true]);
});

test("a long text in which no term is found as a whole word is read from its beginning", () => {
  const text = article(5000);
  const read = signalCategoryFocusStateV1({ text, lexicon_terms: lexicon });
  assert.deepEqual([read.windowed, read.terms], [false, 0]);
  assert.ok(text.startsWith(read.state.split("\n\n---\n")[0]!));
});

test("the answer is tied to exactly what was read: another lexicon or another rule reads another fragment", () => {
  const text = article(9000, { 3000: "Among the sponsors was a seltzer brand.", 6000: "They also sold tonic." });
  const read = signalCategoryFocusStateV1({ text, lexicon_terms: lexicon });
  assert.equal(signalCategoryFocusStateV1({ text, lexicon_terms: [...lexicon].reverse() }).input_digest, read.input_digest, "the same reading is the same digest");
  assert.notEqual(signalCategoryFocusStateV1({ text, lexicon_terms: ["tonic"] }).input_digest, read.input_digest);
  assert.notEqual(signalCategoryFocusStateV1({ text, lexicon_terms: lexicon, rule: { ...rule, head_chars: 200 } }).input_digest, read.input_digest);
});

test("the question asks what the text as a whole is about, and its answer is one of three labels", () => {
  const question = signalCategoryFocusQuestionV1("jev-latest", "sparkling water");
  assert.deepEqual([question.kind, question.label, Object.keys((question.wire as { criteria: Record<string, string> }).criteria)], ["choice", "category_focus", ["about", "passing", "other_sense"]]);
  assert.match((question.wire as { instructions: { question: string } }).instructions.question, /^Is this text about sparkling water, or does it only mention it in passing\?/u);
  // One question for a category: the same wording is the same question, another category or another model is another.
  assert.equal(signalCategoryFocusQuestionV1("jev-latest", " sparkling water ").question_digest, question.question_digest);
  assert.notEqual(signalCategoryFocusQuestionV1("jev-latest", "cooking oil").question_digest, question.question_digest);
  assert.notEqual(signalCategoryFocusQuestionV1("jev-preview", "sparkling water").question_digest, question.question_digest);
  assert.throws(() => signalCategoryFocusQuestionV1("jev-latest", "  "), /category_focus_invalid/u);
  assert.deepEqual(["about", "passing", "other_sense", "none", null, undefined].map(readSignalCategoryFocusV1), ["about", "passing", "other_sense", null, null, null]);
});

test("the wording of the question is the one the label was measured with against a judge", () => {
  // A line of confidence is only worth what it was measured on. Another word in the question is another question: its
  // answers start from nothing and no measured line holds for them. This test is here to make that change deliberate.
  assert.equal(signalCategoryFocusQuestionV1("jev-latest", "sparkling water").question_digest, "sha256:8ac140529a8b82007ed9972008e315bf0d2eefc0bf7bcbf84ee0c7643a5c3e8f");
});

test("the edge of a line is exact: at or over it a mention leaves, a hair under it stays", () => {
  const leaves = (chosen_probability: number) => signalCategoryFocusLeavesV1({ label: "passing", chosen_probability, content_type: "article", exclusion: { article: 0.9 } });
  assert.deepEqual([0.8996, 0.9, 0.9004].map(leaves), [false, true, true]);
  // No rounding on either side of it: neither to thousandths nor to single precision.
  assert.deepEqual([0.8999, 0.89999999, 0.9000000000000001].map(leaves), [false, false, true]);
  // A name that is not a kind of text is not a line.
  assert.equal(signalCategoryFocusLeavesV1({ label: "passing", chosen_probability: 1, content_type: "toString", exclusion: { article: 0.9 } }), false);
  // The database is told the same rule in one expression: double precision on both sides, and never null.
  assert.equal(signalCategoryFocusLeavesSqlV1({ choice: "a.choice", probabilities: "a.probabilities", content_type: "m.content_type", exclusion: "$1::jsonb" }),
    "COALESCE(a.choice IN('passing','other_sense') AND (a.probabilities->>a.choice)::float8>=($1::jsonb->>m.content_type)::float8,false)");
});

test("nothing leaves the universe until a kind of text has a line, and then only what the classifier is sure is not about the category", () => {
  // It starts with no line for any kind: the label is stored, and no count loses a mention for it.
  assert.deepEqual(SIGNAL_CATEGORY_FOCUS_EXCLUSION_V1, {});
  const leaves = (label: string | null, chosen_probability: number | null, content_type: string | null, exclusion?: Record<string, number>) =>
    signalCategoryFocusLeavesV1({ label: label as never, chosen_probability, content_type, ...(exclusion ? { exclusion } : {}) });
  assert.equal(leaves("passing", 0.99, "article"), false);
  // With a line for articles: only a label that is not «about», at or over the line, of that kind of text.
  const articles = { article: 0.9 };
  assert.deepEqual([["passing", 0.95, "article"], ["other_sense", 0.9, "article"], ["passing", 0.899, "article"], ["about", 0.99, "article"], [null, 0.99, "article"],
    ["passing", null, "article"], ["passing", 0.99, "comment"], ["passing", 0.99, null]].map(([label, probability, kind]) => leaves(label as never, probability as never, kind as never, articles)),
  [true, true, false, false, false, false, false, false]);
  // 1,000 mentions of the category: 520 about it; 330 in passing and 30 with another sense of the word left; 70 were
  // labelled as not about it and stayed (under the line, or of a kind without one); 50 nobody labelled.
  const counted = signalCategoryUniverseV1({ category_roots: 1000, about_roots: 520, passing_roots: 330, other_sense_roots: 30, unsure_roots: 70 }, articles);
  assert.deepEqual(counted, { base: "category_not_passing", exclusion: { article: 0.9 }, category_roots: 1000, about_roots: 520, passing_roots: 330, other_sense_roots: 30, unsure_roots: 70,
    unknown_roots: 50, base_roots: 640, unknown_share: 50 / 640, unknown_flag: true });
  // Under two in a hundred without a label, nothing is flagged; a mention that is only unsure is not unknown.
  assert.equal(signalCategoryUniverseV1({ category_roots: 1000, about_roots: 600, passing_roots: 300, other_sense_roots: 40, unsure_roots: 50 }, articles).unknown_flag, false);
  // With no line the universe is the whole category, says that no kind loses anything, and still counts what was labelled.
  const off = signalCategoryUniverseV1({ category_roots: 1000, about_roots: 520, passing_roots: 0, other_sense_roots: 0, unsure_roots: 430 });
  assert.deepEqual([off.base, off.exclusion, off.base_roots, off.unsure_roots, off.unknown_roots, off.unknown_flag], ["category", {}, 1000, 430, 50, false]);
  // Before anything is labelled, the same: the whole category, all of it unknown.
  const fresh = signalCategoryUniverseV1({ category_roots: 1000, about_roots: 0, passing_roots: 0, other_sense_roots: 0 });
  assert.deepEqual([fresh.base, fresh.base_roots, fresh.unknown_roots, fresh.unknown_share], ["category", 1000, 1000, 1]);
});
