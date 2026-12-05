import test from "node:test";
import assert from "node:assert/strict";
import {
  readSignalCategoryFocusV1, signalCategoryFocusQuestionV1, signalCategoryFocusStateV1, signalCategoryFocusTermPositionsV1, signalCategoryUniverseV1, signalCategoryFocusLeavesV1, SIGNAL_CATEGORY_FOCUS_THRESHOLD_V1,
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

test("a mention leaves the universe only when the classifier is sure it is not about the category, and the count says the line it used", () => {
  assert.equal(SIGNAL_CATEGORY_FOCUS_THRESHOLD_V1, 0.9);
  // Only a label that is not «about», at or over the line, takes a mention out.
  assert.deepEqual([["passing", 0.95], ["other_sense", 0.9], ["passing", 0.899], ["about", 0.99], [null, 0.99], ["passing", null]]
    .map(([label, probability]) => signalCategoryFocusLeavesV1(label as never, probability as never)), [true, true, false, false, false, false]);
  assert.equal(signalCategoryFocusLeavesV1("passing", 0.75, 0.7), true, "the line belongs to whoever counts");
  // 1,000 mentions of the category: 520 about it; 330 in passing and 30 with another sense of the word, both surely;
  // 70 labelled as not about it without enough confidence; 50 nobody labelled.
  const counted = signalCategoryUniverseV1({ category_roots: 1000, about_roots: 520, passing_roots: 330, other_sense_roots: 30, unsure_roots: 70 });
  assert.deepEqual(counted, { base: "category_not_passing", focus_threshold: 0.9, category_roots: 1000, about_roots: 520, passing_roots: 330, other_sense_roots: 30, unsure_roots: 70,
    unknown_roots: 50, base_roots: 640, unknown_share: 50 / 640, unknown_flag: true });
  // Another sense of the word is out of the base like a passing mention, and counted apart: it is a false match of the lexicon.
  assert.equal(counted.base_roots, counted.category_roots - counted.passing_roots - counted.other_sense_roots);
  // Under two in a hundred without a label, nothing is flagged; a mention that is only unsure is not unknown.
  assert.equal(signalCategoryUniverseV1({ category_roots: 1000, about_roots: 600, passing_roots: 300, other_sense_roots: 40, unsure_roots: 50 }).unknown_flag, false);
  // Before anything is labelled the universe is the whole category, and it says that nothing in it is known.
  const fresh = signalCategoryUniverseV1({ category_roots: 1000, about_roots: 0, passing_roots: 0, other_sense_roots: 0 });
  assert.deepEqual([fresh.base_roots, fresh.unknown_roots, fresh.unsure_roots, fresh.unknown_share, fresh.unknown_flag], [1000, 1000, 0, 1, true]);
  // The universe every receipt had before the label: the whole category, no line, never flagged.
  const before = signalCategoryUniverseV1({ category_roots: 1000, about_roots: 520, passing_roots: 330, other_sense_roots: 30, unsure_roots: 70 }, "category");
  assert.deepEqual([before.base, before.base_roots, before.focus_threshold, before.unknown_flag], ["category", 1000, null, false]);
  // Another line is another count, and says so.
  assert.equal(signalCategoryUniverseV1({ category_roots: 1000, about_roots: 520, passing_roots: 360, other_sense_roots: 40, unsure_roots: 30 }, "category_not_passing", 0.8).focus_threshold, 0.8);
});
