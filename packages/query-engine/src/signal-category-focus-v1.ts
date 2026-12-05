import { createHash } from "node:crypto";
import type { JevQuestionV1 } from "./signal-mention-facets-jev-v1";
import { MASS_LABELING_JEV_WIRES_V2 } from "./signal-mass-labeling-jev-v2";
import { signalListeningQuestionIdentityV1, type SignalListeningAskedQuestionV1 } from "./signal-listening-questions-v1";

/**
 * Whether a mention is about the category or only mentions it in passing.
 *
 * The lexicon puts a mention in the category when one of its terms appears anywhere in the text. That is true of a
 * long article about something else that names the category once, and of a comment that uses the word on its way to
 * another subject. Nothing is taken out of the search for it: the mention is labelled, like its country, and topics,
 * studies and the count of mentions without a topic use by default the ones that are about the category.
 *
 * Everything here is pure: what the classifier reads of a mention, the question it is asked and how its answer is read.
 */

/** How much of a mention the classifier reads for this question. */
export type SignalCategoryFocusRuleV1 = {
  contract_version: "signal-category-focus-rule-v1";
  /** A text up to this long is read whole. */
  read_chars: number;
  /** Of a longer text: its beginning (title and lead), which says what the text is about, */
  head_chars: number;
  /** and a window around the first term of the category that appears after that beginning, */
  window_chars: number;
  /** this much of it before the term. A window around the term alone would only show the passage that mentions the
   * category, and push the answer towards «about»: the beginning is what tells a passing mention from a subject. */
  window_before: number;
};
export const SIGNAL_CATEGORY_FOCUS_RULE_V1: Readonly<SignalCategoryFocusRuleV1> = Object.freeze({
  contract_version: "signal-category-focus-rule-v1", read_chars: 1400, head_chars: 400, window_chars: 1000, window_before: 300 });

export type SignalCategoryFocusLabelV1 = "about" | "passing" | "other_sense";
/** The mark between the beginning of a long text and the window further down. */
export const SIGNAL_CATEGORY_FOCUS_GAP_V1 = "\n[…]\n";

/** Lower case without accents, one character for one character, so a position in it is a position in the text. */
function folded(text: string): string {
  let out = "";
  for (const char of text) {
    const base = char.normalize("NFD").replace(/[̀-ͯ]/gu, "").toLowerCase();
    // A character that folds to several, or to none, keeps one place.
    out += base.length === char.length ? base : char.length === 1 ? (base[0] ?? " ") : " ".repeat(char.length);
  }
  return out;
}
/**
 * Where the terms of the category appear in a text, as whole words: every position, in order.
 *
 * A mention is in the category because the database found a term in it after turning every run of characters that are
 * not letters or digits into one space. The same is read here: the words of a term may be apart by a line break,
 * several spaces, a hyphen or an underscore, and whatever is not a letter or a digit ends a word. Unlike the database,
 * accents are not told apart, so a term written with or without them is found too.
 */
export function signalCategoryFocusTermPositionsV1(text: string, lexicon_terms: string[]): number[] {
  const hay = folded(text), found = new Set<number>();
  for (const raw of lexicon_terms) {
    const words = folded(raw).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
    if (!words.length) continue;
    const term = new RegExp(`(?<![\\p{L}\\p{N}])${words.join("[^\\p{L}\\p{N}]+")}(?![\\p{L}\\p{N}])`, "gu");
    for (let match = term.exec(hay); match; match = term.exec(hay)) { found.add(match.index); term.lastIndex = match.index + 1; }
  }
  return [...found].sort((a, b) => a - b);
}
const wordChar = /[\p{L}\p{N}_]/u;
/** Cuts a slice at word boundaries: it never starts or ends inside a word, unless the slice is one long word. */
function slice(text: string, from: number, to: number): string {
  let start = Math.max(0, from), end = Math.min(text.length, to);
  if (start > 0 && wordChar.test(text[start - 1]!)) { const next = text.slice(start, end).search(/\s/u); if (next >= 0) start += next; }
  if (end < text.length && wordChar.test(text[end]!)) { const last = text.slice(start, end).search(/\s\S*$/u); if (last > 0) end = start + last; }
  return text.slice(start, end).trim();
}
/**
 * What the classifier reads of a mention for this question, and the digest that ties its answer to it.
 *
 * A text up to `read_chars` is read whole. Of a longer one: its first `read_chars` when a whole term of the category is
 * in them as they are shown; otherwise its beginning, a mark, and a window around the first term further down. A last line says
 * how many times the terms of the category appear in the whole text and how long it is: a text of ten thousand
 * characters that names the category once is not the same as one that names it twenty times.
 */
export function signalCategoryFocusStateV1(args: { text: string; lexicon_terms: string[]; rule?: SignalCategoryFocusRuleV1 }) {
  const rule = args.rule ?? SIGNAL_CATEGORY_FOCUS_RULE_V1, text = args.text.trim();
  const positions = signalCategoryFocusTermPositionsV1(text, args.lexicon_terms);
  let body: string, windowed = false;
  if (text.length <= rule.read_chars) body = text;
  else {
    // The opening is cut at a word, so a term that starts just before `read_chars` may not be in it: what counts is
    // whether a whole term is in what would be shown, not where it starts.
    const opening = slice(text, 0, rule.read_chars), further = positions.find(at => at >= rule.head_chars);
    if (signalCategoryFocusTermPositionsV1(opening, args.lexicon_terms).length || further === undefined) body = opening;
    else {
      windowed = true;
      body = slice(text, 0, rule.head_chars) + SIGNAL_CATEGORY_FOCUS_GAP_V1 + slice(text, further - rule.window_before, further - rule.window_before + rule.window_chars);
    }
  }
  const state = `${body}\n\n---\nNot part of the text: in the full text, which is ${text.length} characters long, terms of the category appear ${positions.length} ${positions.length === 1 ? "time" : "times"}.`;
  return { state, windowed, terms: positions.length, chars: text.length, input_digest: `sha256:${createHash("sha256").update(state).digest("hex")}` };
}

/** The question. One for a category: the same wording for every mention, so its answers are comparable. */
export function signalCategoryFocusQuestionV1(model: string, category: string): SignalListeningAskedQuestionV1 {
  const subject = category.trim();
  if (!subject) throw new Error("category_focus_invalid");
  const wire: JevQuestionV1 = { type: "choice",
    instructions: { rules: MASS_LABELING_JEV_WIRES_V2.instructions,
      question: `Is this text about ${subject}, or does it only mention it in passing? Judge what the text as a whole is about, not whether the words appear. `
        + "A long text may be shown as its beginning and a later passage, separated by […]; the last line, after ---, is a note about the full text and not part of it." },
    criteria: {
      about: `${subject} is the subject of the text, or a substantial part of it: products, brands, uses, prices, health, industry, news, disputes or humour about ${subject}.`,
      passing: `The text is about something else and ${subject} appears in passing: one ingredient or item among many, a loose mention, a list, an example, a comparison.`,
      other_sense: `${subject} does not appear in the text, or the word is used with another meaning that has nothing to do with ${subject}.` } };
  return { request_key: "focus", label: "category_focus", wire, kind: wire.type, question_digest: signalListeningQuestionIdentityV1(model, wire) };
}
/** Reads an answer. Anything that is not one of the three labels is no answer. */
export function readSignalCategoryFocusV1(choice: string | null | undefined): SignalCategoryFocusLabelV1 | null {
  return choice === "about" || choice === "passing" || choice === "other_sense" ? choice : null;
}

/**
 * Which kinds of text leave the universe by default when they are labelled as not about the category, and how sure the
 * classifier must be for each: the kind of a mention is its content type (`article`, `comment`, `tweet`…), and the
 * number is the least probability the classifier gave to the label it chose. A kind that is not listed loses nothing.
 *
 * It starts empty: the label is stored for every mention and nothing leaves any count. A kind is listed only after the
 * label was measured against a blind judge on that kind of text. Without a line the classifier left out one in four
 * of the mentions a judge called about the category, and one line did not hold for every kind: on short posts, 13 %
 * of what left at 0.9 was about the category.
 *
 * The label and its probability are stored as the classifier gave them. These lines live with whoever counts, so
 * changing them asks nothing of any provider; it does change the number, so every count says the lines it was made with.
 */
export type SignalCategoryFocusExclusionV1 = Readonly<Record<string, number>>;
export const SIGNAL_CATEGORY_FOCUS_EXCLUSION_V1: SignalCategoryFocusExclusionV1 = Object.freeze({});
/**
 * Whether a labelled mention leaves the universe: its kind of text has a line, its label is not «about», and the
 * probability of that label (`chosen_probability`: of the label the classifier chose, not the separate confidence it
 * also reports, which is another number) is at or over the line.
 *
 * The edge is exact: at or over the line, with no rounding. 0.9 leaves at a line of 0.9 and 0.8996 does not. The
 * database applies the same rule when it counts (`signalCategoryFocusLeavesSqlV1`), and one test passes the same cases
 * through both, so a count made here and a count made there are the same number.
 */
export function signalCategoryFocusLeavesV1(args: { label: SignalCategoryFocusLabelV1 | null; chosen_probability: number | null | undefined; content_type: string | null | undefined;
  exclusion?: SignalCategoryFocusExclusionV1 }): boolean {
  const lines = args.exclusion ?? SIGNAL_CATEGORY_FOCUS_EXCLUSION_V1;
  const line = args.content_type && Object.hasOwn(lines, args.content_type) ? lines[args.content_type] : undefined;
  return typeof line === "number" && (args.label === "passing" || args.label === "other_sense") && typeof args.chosen_probability === "number"
    && args.chosen_probability >= line;
}
/**
 * The same rule, for a count made in the database: an expression that is true when the mention leaves and false, never
 * null, when it stays. It takes the column of the chosen label, the stored probabilities of the answer, the content
 * type of the mention and the lines as a JSON object. Both numbers are read as double precision, which is what a JSON
 * number is to `signalCategoryFocusLeavesV1`; read as `real`, 0.89999999 would round up to a line of 0.9 and leave
 * here while staying there.
 */
export function signalCategoryFocusLeavesSqlV1(columns: { choice: string; probabilities: string; content_type: string; exclusion: string }): string {
  return `COALESCE(${columns.choice} IN('passing','other_sense') AND (${columns.probabilities}->>${columns.choice})::float8>=(${columns.exclusion}->>${columns.content_type})::float8,false)`;
}
/**
 * The universe a count was made on. `category`: every mention the lexicon put in the category, as every receipt before
 * this label counted, and as every count is made while no kind of text has a line. `category_not_passing`: those,
 * without the mentions of a kind with a line that the classifier labelled, at or over it, as a passing mention or as
 * another sense of the word. Two kinds of mention stay inside although they are not known to be about the category:
 * `unsure` (labelled as not about it, but under the line or of a kind without one) and `unknown` (nobody asked, or no
 * answer). A question without a sure answer cannot make the universe smaller.
 */
export type SignalCategoryUniverseV1 = {
  base: "category" | "category_not_passing";
  /** The kinds of text that lose mentions by default, each with its line. Empty: nothing left, the base is the category. */
  exclusion: Record<string, number>;
  category_roots: number; about_roots: number;
  /** Out of the base: a mention in passing, and a use of the word with another meaning. Said apart because they say
   * different things: the second is a false match of the lexicon, not a mention of the category. */
  passing_roots: number; other_sense_roots: number;
  unsure_roots: number; unknown_roots: number;
  /** The mentions the count is made on, and the share of them nobody could label. */
  base_roots: number; unknown_share: number | null;
  /** More than this share of the base without a label is said aloud, once some kind has a line: the base is then
   * mostly the old one. */
  unknown_flag: boolean };
export const SIGNAL_CATEGORY_UNKNOWN_FLAG_SHARE_V1 = 0.02;
/** `passing_roots` and `other_sense_roots` are the mentions that left; `unsure_roots`, the ones labelled so that stayed. */
export function signalCategoryUniverseV1(counts: { category_roots: number; about_roots: number; passing_roots: number; other_sense_roots: number; unsure_roots?: number },
  exclusion: SignalCategoryFocusExclusionV1 = SIGNAL_CATEGORY_FOCUS_EXCLUSION_V1): SignalCategoryUniverseV1 {
  const on = Object.keys(exclusion).length > 0, unsure_roots = counts.unsure_roots ?? 0;
  const unknown_roots = counts.category_roots - counts.about_roots - counts.passing_roots - counts.other_sense_roots - unsure_roots;
  const base_roots = counts.category_roots - counts.passing_roots - counts.other_sense_roots;
  const unknown_share = base_roots ? unknown_roots / base_roots : null;
  return { base: on ? "category_not_passing" : "category", exclusion: { ...exclusion }, category_roots: counts.category_roots, about_roots: counts.about_roots,
    passing_roots: counts.passing_roots, other_sense_roots: counts.other_sense_roots, unsure_roots, unknown_roots, base_roots, unknown_share,
    unknown_flag: on && unknown_share !== null && unknown_share > SIGNAL_CATEGORY_UNKNOWN_FLAG_SHARE_V1 };
}
