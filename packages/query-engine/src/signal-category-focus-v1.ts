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
const wordChar = /[\p{L}\p{N}_]/u;
/** Where the terms of the category appear in a text, as whole words: every position, in order. */
export function signalCategoryFocusTermPositionsV1(text: string, lexicon_terms: string[]): number[] {
  const hay = folded(text), found = new Set<number>();
  for (const raw of lexicon_terms) {
    const term = folded(raw.trim());
    if (!term) continue;
    for (let at = hay.indexOf(term); at >= 0; at = hay.indexOf(term, at + 1)) {
      const before = at > 0 ? hay[at - 1]! : " ", after = at + term.length < hay.length ? hay[at + term.length]! : " ";
      if (!wordChar.test(before) && !wordChar.test(after)) found.add(at);
    }
  }
  return [...found].sort((a, b) => a - b);
}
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
 * A text up to `read_chars` is read whole. Of a longer one: its first `read_chars` when a term of the category already
 * appears in them; otherwise its beginning, a mark, and a window around the first term further down. A last line says
 * how many times the terms of the category appear in the whole text and how long it is: a text of ten thousand
 * characters that names the category once is not the same as one that names it twenty times.
 */
export function signalCategoryFocusStateV1(args: { text: string; lexicon_terms: string[]; rule?: SignalCategoryFocusRuleV1 }) {
  const rule = args.rule ?? SIGNAL_CATEGORY_FOCUS_RULE_V1, text = args.text.trim();
  const positions = signalCategoryFocusTermPositionsV1(text, args.lexicon_terms);
  let body: string, windowed = false;
  if (text.length <= rule.read_chars) body = text;
  else {
    const further = positions.find(at => at >= rule.head_chars);
    if (positions.some(at => at < rule.read_chars) || further === undefined) body = slice(text, 0, rule.read_chars);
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
 * How sure the classifier must be that a mention is in passing, or uses the word in another sense, for the mention to
 * leave the universe by default. The label and its confidence are stored as the classifier gave them; this line lives
 * with whoever counts, so changing it asks nothing of any provider. It does change the number, so every count says the
 * line it was made with.
 *
 * Without a line the classifier left out one in four of the mentions a blind judge called about the category; its
 * wrong «in passing» came with a mean confidence of 0.76 against 0.97 when it was right.
 */
export const SIGNAL_CATEGORY_FOCUS_THRESHOLD_V1 = 0.9;
/** Whether a labelled mention leaves the universe: only a label that is not «about», at or over the line. */
export function signalCategoryFocusLeavesV1(label: SignalCategoryFocusLabelV1 | null, probability: number | null | undefined, threshold = SIGNAL_CATEGORY_FOCUS_THRESHOLD_V1): boolean {
  return (label === "passing" || label === "other_sense") && typeof probability === "number" && Math.round((probability - threshold) * 1000) >= 0;
}
/**
 * The universe a count was made on. `category`: every mention the lexicon put in the category, as every receipt before
 * this label counted. `category_not_passing`: those, without the ones the classifier labelled, at or over the line, as
 * a passing mention or as another sense of the word. Two kinds of mention stay inside although they are not known to be
 * about the category: `unsure` (labelled as not about it, under the line) and `unknown` (nobody asked, or no answer).
 * A question without a sure answer cannot make the universe smaller.
 */
export type SignalCategoryUniverseV1 = {
  base: "category" | "category_not_passing";
  /** The line the count was made with. Null when the base is the whole category: no label was read. */
  focus_threshold: number | null;
  category_roots: number; about_roots: number;
  /** Out of the base: a mention in passing, and a use of the word with another meaning. Said apart because they say
   * different things: the second is a false match of the lexicon, not a mention of the category. */
  passing_roots: number; other_sense_roots: number;
  unsure_roots: number; unknown_roots: number;
  /** The mentions the count is made on, and the share of them nobody could label. */
  base_roots: number; unknown_share: number | null;
  /** More than this share of the base without a label is said aloud: the base is then mostly the old one. */
  unknown_flag: boolean };
export const SIGNAL_CATEGORY_UNKNOWN_FLAG_SHARE_V1 = 0.02;
/** `passing_roots` and `other_sense_roots` are the ones at or over the line; `unsure_roots`, the ones labelled so under it. */
export function signalCategoryUniverseV1(counts: { category_roots: number; about_roots: number; passing_roots: number; other_sense_roots: number; unsure_roots?: number },
  base: SignalCategoryUniverseV1["base"] = "category_not_passing", threshold = SIGNAL_CATEGORY_FOCUS_THRESHOLD_V1): SignalCategoryUniverseV1 {
  const unsure_roots = counts.unsure_roots ?? 0;
  const unknown_roots = counts.category_roots - counts.about_roots - counts.passing_roots - counts.other_sense_roots - unsure_roots;
  const base_roots = base === "category" ? counts.category_roots : counts.about_roots + unsure_roots + unknown_roots;
  const unknown_share = base_roots ? unknown_roots / base_roots : null;
  return { base, focus_threshold: base === "category" ? null : threshold, category_roots: counts.category_roots, about_roots: counts.about_roots, passing_roots: counts.passing_roots,
    other_sense_roots: counts.other_sense_roots, unsure_roots, unknown_roots, base_roots, unknown_share,
    unknown_flag: base !== "category" && unknown_share !== null && unknown_share > SIGNAL_CATEGORY_UNKNOWN_FLAG_SHARE_V1 };
}
