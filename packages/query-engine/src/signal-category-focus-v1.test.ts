import test from "node:test";
import assert from "node:assert/strict";
import {
  readSignalCategoryFocusV1, signalCategoryBaseV1, signalCategoryFocusActivationDigestV1, signalCategoryFocusEvidenceCompleteV1, signalCategoryFocusGovernedTypesV1, signalCategoryFocusLeavesV1,
  signalCategoryFocusLinesV1, signalCategoryFocusLineV1, signalCategoryFocusNearLineV1, signalCategoryLeavingDigestV1, signalCategoryFocusQuestionV1, signalCategoryFocusReadingV1, signalCategoryFocusStateV1, signalCategoryFocusTermPositionsV1,
  SIGNAL_CATEGORY_FOCUS_EXCLUSION_V1, type SignalCategoryBaseMentionV1, type SignalCategoryFocusActivationV1, type SignalCategoryFocusEvidenceV1,
  SIGNAL_CATEGORY_FOCUS_GAP_V1, SIGNAL_CATEGORY_FOCUS_RULE_V1 as rule, signalCategoryFocusThreadQuestionV1, signalCategoryFocusThreadStateV1,
} from "./signal-category-focus-v1";
import { signalStudyAskedTextV1 } from "./signal-study-v1";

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
});

test("nothing leaves until a kind of text has a line, and then only what the classifier is sure is not about the category", () => {
  // It starts with no line for any kind: the label is stored, and no count loses a mention for it.
  assert.deepEqual(SIGNAL_CATEGORY_FOCUS_EXCLUSION_V1, {});
  const leaves = (label: string | null, chosen_probability: number | null, content_type: string | null, exclusion?: Record<string, number>) =>
    signalCategoryFocusLeavesV1({ label: label as never, chosen_probability, content_type, ...(exclusion ? { exclusion } : {}) });
  assert.equal(leaves("passing", 0.99, "article"), false);
  const articles = { article: 0.9 };
  assert.deepEqual([["passing", 0.95, "article"], ["other_sense", 0.9, "article"], ["passing", 0.899, "article"], ["about", 0.99, "article"], [null, 0.99, "article"],
    ["passing", null, "article"], ["passing", 0.99, "comment"], ["passing", 0.99, null]].map(([label, probability, kind]) => leaves(label as never, probability as never, kind as never, articles)),
  [true, true, false, false, false, false, false, false]);
});

test("a line can be for the long texts of a content type only, and long is what the reading calls long", () => {
  const long = { "article:long": 0.9 };
  // The line of the long texts of a type does not reach its short ones, and a line for the type reaches both.
  assert.deepEqual(signalCategoryFocusLineV1({ content_type: "article", long: true, exclusion: long }), { kind: "article:long", line: 0.9 });
  assert.equal(signalCategoryFocusLineV1({ content_type: "article", long: false, exclusion: long }), null);
  assert.equal(signalCategoryFocusLineV1({ content_type: "comment", long: true, exclusion: long }), null);
  assert.deepEqual(signalCategoryFocusLineV1({ content_type: "article", long: false, exclusion: { article: 0.8 } }), { kind: "article", line: 0.8 });
  assert.deepEqual(signalCategoryFocusLineV1({ content_type: "article", long: true, exclusion: { article: 0.8, "article:long": 0.9 } }), { kind: "article:long", line: 0.9 });
  assert.deepEqual(signalCategoryFocusGovernedTypesV1({ "article:long": 0.9, article: 0.8, comment: 0.7 }), ["article", "comment"]);
  // The edge of «long»: a text of exactly as many characters as are read whole is not long, and one more makes it long.
  const exact = `seltzer ${"x".repeat(rule.read_chars - 8)}`, over = `${exact}y`;
  assert.deepEqual([exact.length, over.length], [1400, 1401]);
  const read = (text: string) => signalCategoryFocusReadingV1({ text, lexicon_terms: lexicon, answered_digest: signalCategoryFocusStateV1({ text, lexicon_terms: lexicon }).input_digest });
  assert.deepEqual([read(exact), read(over)], [{ long: false, current: true }, { long: true, current: true }]);
  const leaves = (text: string) => signalCategoryFocusLeavesV1({ label: "passing", chosen_probability: 0.99, content_type: "article", long: read(text).long, exclusion: long });
  assert.deepEqual([leaves(exact), leaves(over)], [false, true]);
  // White space around a text is not part of it: the length is that of what is read.
  assert.equal(signalCategoryFocusReadingV1({ text: `  ${exact}\n`, lexicon_terms: lexicon }).long, false);
  // An answer given for another reading of the text is not an answer for this one.
  assert.equal(signalCategoryFocusReadingV1({ text: over, lexicon_terms: lexicon, answered_digest: read(exact) && signalCategoryFocusStateV1({ text: exact, lexicon_terms: lexicon }).input_digest }).current, false);
  assert.equal(signalCategoryFocusReadingV1({ text: over, lexicon_terms: lexicon, answered_digest: null }).current, false);
});

const question = signalCategoryFocusQuestionV1("jev-latest", "sparkling water");
const evidence = (over: Partial<SignalCategoryFocusEvidenceV1> = {}): SignalCategoryFocusEvidenceV1 => ({ question_digest: question.question_digest, rule: { ...rule }, model: "jev-latest", measured_on: "2026-12-05", judged: 400,
  strata: { head: { judged: 300, weight: 3845 }, window: { judged: 100, weight: 6723 } },
  conservation: { value: 0.944, low: 0.881, high: 0.988 }, out_about: { value: 0.006, low: 0.002, high: 0.013 }, not_about_out: { value: 0.829, low: 0.775, high: 0.879 }, ...over });
const activation = (exclusion: SignalCategoryFocusActivationV1["exclusion"]): SignalCategoryFocusActivationV1 => ({ contract_version: "signal-category-focus-activation-v1", exclusion,
  activated_at: "2026-12-06T00:00:00.000Z", activated_by: "someone", activation_digest: signalCategoryFocusActivationDigestV1(exclusion) });
const asked = { question_digest: question.question_digest, rule, model: "jev-latest" };

test("a line is applied only with complete evidence measured on the same question, reading rule and classifier", () => {
  assert.equal(signalCategoryFocusEvidenceCompleteV1(evidence()), true);
  // Anything missing or out of range, and it is not evidence: a result without its interval, strata that do not add up, no date.
  for (const broken of [{ judged: 399 }, { strata: {} }, { conservation: { value: 0.9, low: 0.95, high: 0.99 } }, { out_about: undefined as never }, { measured_on: "yesterday" }, { model: " " },
    { question_digest: "d8ce" }, { rule: { ...rule, contract_version: "other" as never } }]) assert.equal(signalCategoryFocusEvidenceCompleteV1(evidence(broken)), false, JSON.stringify(broken));
  const stored = activation({ "article:long": { line: 0.9, evidence: evidence() } });
  assert.deepEqual(signalCategoryFocusLinesV1({ activation: stored, ...asked }), { lines: { "article:long": 0.9 }, skipped: {}, activation_digest: stored.activation_digest });
  // No activation, or nothing in it: no line and nothing to say.
  for (const none of [null, undefined, {}, activation({})]) assert.deepEqual(signalCategoryFocusLinesV1({ activation: none, ...asked }).lines, {});
  assert.equal(signalCategoryFocusLinesV1({ activation: null, ...asked }).activation_digest, null);
  // Evidence measured with another question, another reading rule or another classifier is not evidence for these labels.
  for (const other of [{ ...asked, question_digest: signalCategoryFocusQuestionV1("jev-latest", "cooking oil").question_digest }, { ...asked, model: "jev-next" }, { ...asked, rule: { ...rule, head_chars: 200 } }]) {
    assert.deepEqual(signalCategoryFocusLinesV1({ activation: stored, ...other }), { lines: {}, skipped: { "article:long": { reason: "evidence_mismatch" } }, activation_digest: stored.activation_digest });
  }
  // A line without complete evidence is not applied, and the others still are.
  const partial = activation({ "article:long": { line: 0.9, evidence: evidence() }, comment: { line: 0.9, evidence: evidence({ judged: 1 }) }, tweet: { line: 0.9, evidence: undefined as never } });
  assert.deepEqual(signalCategoryFocusLinesV1({ activation: partial, ...asked }), { lines: { "article:long": 0.9 }, skipped: { comment: { reason: "no_evidence" }, tweet: { reason: "no_evidence" } }, activation_digest: partial.activation_digest });
  // Lines changed by hand after they were written no longer carry their digest: none is applied.
  const edited = { ...stored, exclusion: { "article:long": { line: 0.5, evidence: evidence() } } };
  assert.deepEqual(signalCategoryFocusLinesV1({ activation: edited, ...asked }).skipped, { "article:long": { reason: "no_evidence" } });
  // The digest is of the lines and their evidence, not of who wrote them or when.
  assert.equal(signalCategoryFocusActivationDigestV1(stored.exclusion), signalCategoryFocusActivationDigestV1({ "article:long": { evidence: evidence(), line: 0.9 } }));
  assert.notEqual(signalCategoryFocusActivationDigestV1(stored.exclusion), signalCategoryFocusActivationDigestV1({ "article:long": { line: 0.91, evidence: evidence() } }));
});

const lines = (set: Record<string, number>) => ({ lines: set, skipped: {}, activation_digest: "sha256:activation" });
const mention = (n: number, content_type: string, label: string | null, chosen_probability: number | null, reading?: { long: boolean; current: boolean }): SignalCategoryBaseMentionV1 =>
  ({ root_id: `root-${String(n).padStart(2, "0")}`, content_type, label: label as never, chosen_probability, ...(reading ? { reading } : {}) });
const now = { long: true, current: true }, short = { long: false, current: true };

test("the base of a count says what left, what stayed unsure and what nobody could label", () => {
  const base = signalCategoryBaseV1({ lines: lines({ "article:long": 0.9 }), mentions: [
    mention(1, "article", "about", 0.99, now), mention(2, "article", "passing", 0.97, now), mention(3, "article", "other_sense", 0.9, now),
    mention(4, "article", "passing", 0.86, now),      // under the line, and near it
    mention(5, "article", "passing", 0.5, now),       // under the line, far from it
    mention(6, "article", "passing", 0.99, short),    // a short article: the line is for the long ones
    mention(7, "comment", "passing", 0.99), mention(8, "comment", "about", 0.7), mention(9, "tweet", null, null),
  ] });
  assert.deepEqual(base.leaving_roots, ["root-02", "root-03"]);
  assert.deepEqual(base.universe, { base: "category_not_passing", exclusion: { "article:long": 0.9 }, exclusion_skipped: {}, activation_digest: "sha256:activation",
    category_roots: 9, about_roots: 2, passing_roots: 1, other_sense_roots: 1, unsure_roots: 4, stale_roots: 0, unknown_roots: 1, unanswered_roots: 0,
    near_line: { within: 0.05, roots: 2 }, base_roots: 7, unknown_share: 1 / 7, unknown_flag: true, leaving_digest: signalCategoryLeavingDigestV1(["root-03", "root-02"]) });
  // The digest is of the mentions that left, in any order; another list is another digest, and an empty one has its own.
  assert.match(base.universe.leaving_digest, /^sha256:[0-9a-f]{64}$/u);
  assert.notEqual(signalCategoryLeavingDigestV1(["root-02"]), base.universe.leaving_digest);
  assert.equal(signalCategoryBaseV1({ lines: { lines: {}, skipped: {}, activation_digest: null }, mentions: [] }).universe.leaving_digest, signalCategoryLeavingDigestV1([]));
  assert.equal(base.contract_version, "signal-category-base-v1");
  // Near the line: from 0.85, included, to under 0.95, whatever the last bit of the subtraction says.
  assert.deepEqual([0.8499, 0.85, 0.86, 0.9, 0.9499, 0.95, 0.97].map(p => signalCategoryFocusNearLineV1(p, 0.9)), [false, true, true, true, true, false, false]);
  // With no line, the whole category: every label is counted as staying and no text had to be read.
  const off = signalCategoryBaseV1({ lines: { lines: {}, skipped: {}, activation_digest: null }, mentions: [mention(1, "article", "passing", 0.99), mention(2, "article", "about", 0.9), mention(3, "comment", null, null)] });
  assert.deepEqual([off.leaving_roots, off.universe.base, off.universe.base_roots, off.universe.unsure_roots, off.universe.unknown_roots, off.universe.unknown_flag, off.universe.activation_digest],
    [[], "category", 3, 1, 1, false, null]);
  // A mention of a content type a line speaks of cannot be counted without its reading.
  assert.throws(() => signalCategoryBaseV1({ lines: lines({ "article:long": 0.9 }), mentions: [mention(1, "article", "passing", 0.99)] }), /category_base_reading_required/u);
});

test("a line is applied only when every mention of its kind is labelled for what it reads today", () => {
  const labelled = [mention(1, "article", "passing", 0.99, now), mention(2, "article", "about", 0.99, now), mention(3, "article", "passing", 0.99, short)];
  // One long article imported after the pass: the kind keeps all its mentions until it is labelled.
  const added = signalCategoryBaseV1({ lines: lines({ "article:long": 0.9 }), mentions: [...labelled, mention(4, "article", null, null, { long: true, current: false })] });
  assert.deepEqual([added.leaving_roots, added.universe.base, added.universe.exclusion, added.universe.exclusion_skipped, added.universe.base_roots, added.universe.unknown_roots],
    [[], "category", {}, { "article:long": { reason: "incomplete_coverage", missing: 1 } }, 4, 1]);
  // One whose text was revised after its label: its label is of another reading, it stays, and it is said apart.
  const revised = signalCategoryBaseV1({ lines: lines({ "article:long": 0.9 }), mentions: [...labelled, mention(4, "article", "passing", 0.99, { long: true, current: false })] });
  assert.deepEqual([revised.leaving_roots, revised.universe.exclusion_skipped, revised.universe.stale_roots, revised.universe.unknown_roots, revised.universe.unsure_roots],
    [[], { "article:long": { reason: "incomplete_coverage", missing: 1 } }, 1, 0, 2]);
  // A short article without a label does not hold the line of the long ones, nor does a comment.
  const others = signalCategoryBaseV1({ lines: lines({ "article:long": 0.9 }), mentions: [...labelled, mention(4, "article", null, null, { long: false, current: false }), mention(5, "comment", null, null)] });
  assert.deepEqual([others.leaving_roots, others.universe.exclusion, others.universe.unknown_roots], [["root-01"], { "article:long": 0.9 }, 2]);
  // Two lines are decided each on its own kind, and what was skipped before the labels were read is still said.
  const two = signalCategoryBaseV1({ lines: { lines: { "article:long": 0.9, comment: 0.8 }, skipped: { tweet: { reason: "no_evidence" } }, activation_digest: "sha256:activation" },
    mentions: [...labelled, mention(5, "comment", "passing", 0.85, short), mention(6, "comment", null, null, { long: false, current: false })] });
  assert.deepEqual([two.leaving_roots, two.universe.exclusion, two.universe.exclusion_skipped],
    [["root-01"], { "article:long": 0.9 }, { tweet: { reason: "no_evidence" }, comment: { reason: "incomplete_coverage", missing: 1 } }]);
});

test("a mention the classifier could not answer stays in sight and does not hold back the line of its kind", () => {
  // Tweets with their line: one about the category, two in passing over the line, one under it, and three long ones the
  // classifier failed on every attempt, so they have no label at all.
  const tweets = [mention(1, "tweet", "about", 0.98, short), mention(2, "tweet", "passing", 0.97, short), mention(3, "tweet", "passing", 0.93, now), mention(4, "tweet", "passing", 0.7, short),
    mention(5, "tweet", null, null, { long: true, current: false }), mention(6, "tweet", null, null, { long: true, current: false }), mention(7, "tweet", null, null, { long: true, current: false })];
  // Before any pass over the whole category finished, nobody knows whether they were asked: the kind waits, as it did.
  const waiting = signalCategoryBaseV1({ lines: lines({ tweet: 0.9 }), mentions: tweets });
  assert.deepEqual([waiting.leaving_roots, waiting.universe.exclusion, waiting.universe.exclusion_skipped, waiting.universe.unanswered_roots],
    [[], {}, { tweet: { reason: "incomplete_coverage", missing: 3 } }, 0]);
  // After one, they are what the classifier could not answer: the line is applied, and they stay in the base, counted.
  const asked = signalCategoryBaseV1({ lines: lines({ tweet: 0.9 }), mentions: tweets, asked_whole: true });
  assert.deepEqual([asked.leaving_roots, asked.universe.exclusion, asked.universe.exclusion_skipped], [["root-02", "root-03"], { tweet: 0.9 }, {}]);
  assert.deepEqual([asked.universe.base, asked.universe.category_roots, asked.universe.base_roots, asked.universe.unknown_roots, asked.universe.unanswered_roots, asked.universe.unsure_roots],
    ["category_not_passing", 7, 5, 3, 3, 1]);
  assert.equal(["root-05", "root-06", "root-07"].some(root => asked.leaving_roots.includes(root)), false, "none of them leaves");
  // More than two in a hundred of the base without a label is still said aloud.
  assert.equal(asked.universe.unknown_flag, true);
  // A label given for another reading is not «could not answer»: its text changed, and the next pass will ask it again.
  const revised = signalCategoryBaseV1({ lines: lines({ tweet: 0.9 }), mentions: [...tweets.slice(0, 4), mention(5, "tweet", "passing", 0.99, { long: true, current: false })], asked_whole: true });
  assert.deepEqual([revised.leaving_roots, revised.universe.exclusion_skipped, revised.universe.stale_roots, revised.universe.unanswered_roots],
    [[], { tweet: { reason: "incomplete_coverage", missing: 1 } }, 1, 0]);
  // With no line turned on the count still says how many the classifier could not answer.
  const off = signalCategoryBaseV1({ lines: { lines: {}, skipped: {}, activation_digest: null }, mentions: [mention(1, "tweet", "about", 0.9), mention(2, "tweet", null, null)], asked_whole: true });
  assert.deepEqual([off.universe.base, off.universe.unknown_roots, off.universe.unanswered_roots, off.leaving_roots], ["category", 1, 1, []]);
});

test("a comment that does not name the category is read with the publication it replies to in front, under a study's labels", () => {
  const read = signalCategoryFocusThreadStateV1({ text: "  how much is it?  ", parent: "New   seltzer flavours\nare out this week", lexicon_terms: lexicon });
  assert.equal(read.state, "Publication the comment replies to:\nNew seltzer flavours are out this week\n\nComment:\nhow much is it?"
    + "\n\n---\nNot part of the text: in the full publication, which is 38 characters long, terms of the category appear 1 time.");
  assert.deepEqual([read.windowed, read.terms, read.chars], [false, 1, 38]);
  assert.match(read.input_digest, /^sha256:[0-9a-f]{64}$/u);
  // The same two labels a study shows a comment under, so the classifier meets one shape of thread.
  assert.ok(read.state.startsWith(signalStudyAskedTextV1("how much is it?", "New seltzer flavours are out this week")));
  // The answer is tied to both: another comment, or another publication, is another reading.
  assert.notEqual(read.input_digest, signalCategoryFocusThreadStateV1({ text: "where?", parent: "New seltzer flavours are out this week", lexicon_terms: lexicon }).input_digest);
  assert.notEqual(read.input_digest, signalCategoryFocusThreadStateV1({ text: "how much is it?", parent: "Seltzer is back", lexicon_terms: lexicon }).input_digest);
  // And it is not the reading of the comment alone: the answer given to one is never taken for the other.
  assert.notEqual(read.input_digest, signalCategoryFocusStateV1({ text: "how much is it?", lexicon_terms: lexicon }).input_digest);
  assert.throws(() => signalCategoryFocusThreadStateV1({ text: "how much is it?", parent: "  ", lexicon_terms: lexicon }), /category_focus_invalid/u);
});

test("a long publication that names the category further down is shown through a window around it, never without the passage", () => {
  const publication = article(6000, { 3000: "the new seltzer was the surprise of the fair" });
  const read = signalCategoryFocusThreadStateV1({ text: "agree", parent: publication, lexicon_terms: lexicon });
  assert.equal(read.windowed, true);
  assert.ok(read.state.includes(SIGNAL_CATEGORY_FOCUS_GAP_V1) && read.state.includes("the new seltzer was the surprise of the fair"));
  // The publication is read by the one rule a text is read by for this question: the same fragment.
  const alone = signalCategoryFocusStateV1({ text: publication.replace(/\s+/gu, " ").trim(), lexicon_terms: lexicon });
  assert.ok(read.state.startsWith(`Publication the comment replies to:\n${alone.state.split("\n\n---\n")[0]}\n\nComment:\nagree`));
  assert.ok(read.state.endsWith(`in the full publication, which is ${read.chars} characters long, terms of the category appear 1 time.`));
  // A study's 600 characters would have left the term out.
  assert.equal(signalStudyAskedTextV1("agree", publication).includes("seltzer"), false);
  // A long comment is read up to what a text is read whole.
  const long = signalCategoryFocusThreadStateV1({ text: article(5000), parent: "Seltzer is back", lexicon_terms: lexicon });
  const comment = long.state.split("\n\nComment:\n")[1]!.split("\n\n---\n")[0]!;
  assert.ok(comment.length <= rule.read_chars && comment.length > rule.read_chars - 40);
});

test("a comment read with its publication has a question of its own, about the comment, with the same three labels", () => {
  const asked = signalCategoryFocusThreadQuestionV1("jev-1", " sparkling water "), wire = asked.wire as { type: string; instructions: { question: string }; criteria: Record<string, string> };
  assert.deepEqual([asked.request_key, asked.label, asked.kind, wire.type], ["focus_thread", "category_focus_thread", "choice", "choice"]);
  assert.deepEqual(Object.keys(wire.criteria), ["about", "passing", "other_sense"]);
  // It asks of the comment, and says what the publication is there for.
  assert.ok(wire.instructions.question.includes("Is the comment, read as a reply to that publication, about sparkling water?"));
  assert.ok(wire.instructions.question.includes("Judge the comment: the publication is only there to say what the comment replies to."));
  // A comment under a publication about the category that goes to another subject is not about it.
  assert.ok(wire.criteria.passing!.includes("the publication is about sparkling water but the comment goes to another subject"));
  assert.ok(wire.criteria.about!.includes("the comment takes part in that conversation") && wire.criteria.about!.includes("even briefly"));
  // It is another question: its answers are never taken for those of a mention read alone, nor the other way.
  const alone = signalCategoryFocusQuestionV1("jev-1", "sparkling water");
  assert.notEqual(asked.question_digest, alone.question_digest);
  assert.deepEqual(Object.keys((alone.wire as { criteria: Record<string, string> }).criteria), Object.keys(wire.criteria));
  // One for a category and a classifier: the same wording for every comment.
  assert.equal(asked.question_digest, signalCategoryFocusThreadQuestionV1("jev-1", "sparkling water").question_digest);
  assert.notEqual(asked.question_digest, signalCategoryFocusThreadQuestionV1("jev-2", "sparkling water").question_digest);
  assert.notEqual(asked.question_digest, signalCategoryFocusThreadQuestionV1("jev-1", "seltzer").question_digest);
  assert.throws(() => signalCategoryFocusThreadQuestionV1("jev-1", "  "), /category_focus_invalid/u);
  // The labels it speaks of are the ones the comment is shown under.
  const read = signalCategoryFocusThreadStateV1({ text: "how much is it?", parent: "New seltzer flavours are out this week", lexicon_terms: lexicon });
  assert.ok(read.state.startsWith("Publication the comment replies to:\n") && read.state.includes("\n\nComment:\n"));
});
