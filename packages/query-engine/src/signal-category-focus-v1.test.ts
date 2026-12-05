import test from "node:test";
import assert from "node:assert/strict";
import {
  readSignalCategoryFocusV1, signalCategoryFocusQuestionV1, signalCategoryFocusStateV1, signalCategoryFocusTermPositionsV1, signalCategoryUniverseV1,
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

test("a mention nobody could label stays inside the universe, and the receipt says how many there are", () => {
  // 1,000 mentions of the category: 520 about it, 380 in passing, 40 with another sense of the word, 60 nobody labelled.
  const counted = signalCategoryUniverseV1({ category_roots: 1000, about_roots: 520, passing_roots: 380, other_sense_roots: 40 });
  assert.deepEqual(counted, { base: "category_not_passing", category_roots: 1000, about_roots: 520, passing_roots: 380, other_sense_roots: 40, unknown_roots: 60,
    base_roots: 580, unknown_share: 60 / 580, unknown_flag: true });
  // Under two in a hundred without a label, nothing is flagged.
  assert.equal(signalCategoryUniverseV1({ category_roots: 1000, about_roots: 600, passing_roots: 350, other_sense_roots: 40 }).unknown_flag, false);
  // Before anything is labelled the universe is the whole category, and it says that nothing in it is known.
  assert.deepEqual(signalCategoryUniverseV1({ category_roots: 1000, about_roots: 0, passing_roots: 0, other_sense_roots: 0 }),
    { base: "category_not_passing", category_roots: 1000, about_roots: 0, passing_roots: 0, other_sense_roots: 0, unknown_roots: 1000, base_roots: 1000, unknown_share: 1, unknown_flag: true });
  // The universe every receipt had before the label: the whole category, never flagged.
  const before = signalCategoryUniverseV1({ category_roots: 1000, about_roots: 520, passing_roots: 380, other_sense_roots: 40 }, "category");
  assert.deepEqual([before.base, before.base_roots, before.unknown_flag], ["category", 1000, false]);
});
