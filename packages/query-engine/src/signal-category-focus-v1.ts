import { createHash } from "node:crypto";
import type { JevQuestionV1 } from "./signal-mention-facets-jev-v1";
import { MASS_LABELING_JEV_WIRES_V2 } from "./signal-mass-labeling-jev-v2";
import { signalListeningQuestionIdentityV1, type SignalListeningAskedQuestionV1 } from "./signal-listening-questions-v1";
import { signalWorkspaceEmbeddingDigestV1 } from "./signal-workspace-embeddings-v1";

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
  const { body, windowed } = shown(text, positions, args.lexicon_terms, rule);
  const state = `${body}\n\n---\nNot part of the text: in the full text, which is ${text.length} characters long, terms of the category appear ${positions.length} ${positions.length === 1 ? "time" : "times"}.`;
  return { state, windowed, terms: positions.length, chars: text.length, input_digest: `sha256:${createHash("sha256").update(state).digest("hex")}` };
}
/** How much of a text is shown: whole when it is short, its opening when a term is in it, its beginning and a window otherwise. */
function shown(text: string, positions: number[], lexicon_terms: string[], rule: SignalCategoryFocusRuleV1): { body: string; windowed: boolean } {
  if (text.length <= rule.read_chars) return { body: text, windowed: false };
  // The opening is cut at a word, so a term that starts just before `read_chars` may not be in it: what counts is
  // whether a whole term is in what would be shown, not where it starts.
  const opening = slice(text, 0, rule.read_chars), further = positions.find(at => at >= rule.head_chars);
  if (signalCategoryFocusTermPositionsV1(opening, lexicon_terms).length || further === undefined) return { body: opening, windowed: false };
  return { windowed: true,
    body: slice(text, 0, rule.head_chars) + SIGNAL_CATEGORY_FOCUS_GAP_V1 + slice(text, further - rule.window_before, further - rule.window_before + rule.window_chars) };
}
/** The labels a comment is shown under with the publication it replies to: the ones a study shows it under. */
export const SIGNAL_CATEGORY_FOCUS_THREAD_LABELS_V1 = Object.freeze({ publication: "Publication the comment replies to:", comment: "Comment:" });
/**
 * What the classifier reads of a comment that does not name the category and replies to a publication that does, for
 * the question of such comments (`signalCategoryFocusThreadQuestionV1`), and the digest that ties its answer to it.
 *
 * Alone, such a comment says nothing of the category: «how much is it?» is about whatever the publication is about.
 * So it is read as a study reads it, with the publication in front and each under its label, and the question is
 * asked of the comment read as a reply to it.
 *
 * The publication is read the way a text is read for this question, by the same rule: whole when it is short, and
 * otherwise from its beginning or through a window around the term, so the passage that names the category is always
 * shown. A study puts only the first 600 characters of the publication in front; here that could leave the term out,
 * and the answer would be that the category does not appear. The comment is read up to what a text is read whole.
 * The last line speaks of the full publication: it is where the terms of the category are.
 */
export function signalCategoryFocusThreadStateV1(args: { text: string; parent: string; lexicon_terms: string[]; rule?: SignalCategoryFocusRuleV1 }) {
  const rule = args.rule ?? SIGNAL_CATEGORY_FOCUS_RULE_V1, publication = args.parent.replace(/\s+/gu, " ").trim(), comment = args.text.trim();
  if (!publication) throw new Error("category_focus_invalid");
  const positions = signalCategoryFocusTermPositionsV1(publication, args.lexicon_terms);
  const { body, windowed } = shown(publication, positions, args.lexicon_terms, rule);
  const state = `${SIGNAL_CATEGORY_FOCUS_THREAD_LABELS_V1.publication}\n${body}\n\n${SIGNAL_CATEGORY_FOCUS_THREAD_LABELS_V1.comment}\n${slice(comment, 0, rule.read_chars)}`
    + `\n\n---\nNot part of the text: in the full publication, which is ${publication.length} characters long, terms of the category appear ${positions.length} ${positions.length === 1 ? "time" : "times"}.`;
  return { state, windowed, terms: positions.length, chars: publication.length, input_digest: `sha256:${createHash("sha256").update(state).digest("hex")}` };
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
/**
 * The question for a comment read with the publication it replies to. It is another question, with the same three
 * labels, so its answer is read as the label of the mention like the other's.
 *
 * Asked the question above of the two texts together, the classifier answered for the publication: of 300 such
 * comments it called 187 «about», and two judges who read the comment called 133 and 139 so; it agreed with them on 72 %
 * of the comments and with their label of the publication on 90 %. A comment under a publication about the category
 * may be about anything else. So this one asks of the comment, and says what the publication is there for; its
 * criteria are the ones those judges were given, on which they agreed with each other on 93 %.
 */
export function signalCategoryFocusThreadQuestionV1(model: string, category: string): SignalListeningAskedQuestionV1 {
  const subject = category.trim();
  if (!subject) throw new Error("category_focus_invalid");
  const wire: JevQuestionV1 = { type: "choice",
    instructions: { rules: MASS_LABELING_JEV_WIRES_V2.instructions,
      question: `The text is a comment and, in front of it, the publication it replies to, each under its label. Is the comment, read as a reply to that publication, about ${subject}? `
        + "Judge the comment: the publication is only there to say what the comment replies to. "
        + "A long publication may be shown as its beginning and a later passage, separated by […]; the last line, after ---, is a note about the full publication and not part of it." },
    criteria: {
      about: `The publication is about ${subject} (its subject, or a substantial part of it) and the comment takes part in that conversation: it reacts to it, gives an opinion, asks, agrees or disagrees, jokes or complains about it, even briefly.`,
      passing: `The comment is about something else: the publication is about another matter and ${subject} only appears in it in passing, or the publication is about ${subject} but the comment goes to another subject (another topic, a personal quarrel, spam, an advert, a greeting, something unrelated).`,
      other_sense: `Neither the publication nor the comment has to do with ${subject}: the words are used with another meaning.` } };
  return { request_key: "focus_thread", label: "category_focus_thread", wire, kind: wire.type, question_digest: signalListeningQuestionIdentityV1(model, wire) };
}
/** Reads an answer. Anything that is not one of the three labels is no answer. */
export function readSignalCategoryFocusV1(choice: string | null | undefined): SignalCategoryFocusLabelV1 | null {
  return choice === "about" || choice === "passing" || choice === "other_sense" ? choice : null;
}

/**
 * Which mentions leave the universe by default when they are labelled as not about the category, and how sure the
 * classifier must be for each kind of text. A kind is a content type (`article`, `comment`…), or a content type and
 * `:long` for the texts of that type that are longer than what is read whole (`article:long`): a line is measured
 * against a judge on one kind of text and holds for that kind only. The number is the least probability the classifier
 * gave to the label it chose. A kind that is not listed loses nothing.
 *
 * It starts empty: the label is stored for every mention and nothing leaves any count. A kind is listed only after the
 * label was measured against a blind judge on that kind of text, for that brand. Without a line the classifier left
 * out one in four of the mentions a judge called about the category, and one line did not hold for every kind: on
 * short posts, 13 % of what left at 0.9 was about the category, and articles read whole did not pass either.
 *
 * The label and its probability are stored as the classifier gave them. These lines live with whoever counts, so
 * changing them asks nothing of any provider; it does change the number, so every count says the lines it was made with.
 */
export type SignalCategoryFocusExclusionV1 = Readonly<Record<string, number>>;
export const SIGNAL_CATEGORY_FOCUS_EXCLUSION_V1: SignalCategoryFocusExclusionV1 = Object.freeze({});
/**
 * The line that governs a mention, and the kind it was set for: that of its exact kind when its text is long and
 * `type:long` has a line, else that of its content type, which holds for any length. Null: no line, nothing leaves.
 */
export function signalCategoryFocusLineV1(args: { content_type: string | null | undefined; long: boolean; exclusion: SignalCategoryFocusExclusionV1 }): { kind: string; line: number } | null {
  if (!args.content_type) return null;
  for (const kind of args.long ? [`${args.content_type}:long`, args.content_type] : [args.content_type]) {
    const line = Object.hasOwn(args.exclusion, kind) ? args.exclusion[kind] : undefined;
    if (typeof line === "number" && Number.isFinite(line)) return { kind, line };
  }
  return null;
}
/**
 * Whether a labelled mention leaves the universe: its kind of text has a line, its label is not «about», and the
 * probability of that label (`chosen_probability`: of the label the classifier chose, not the separate confidence it
 * also reports, which is another number) is at or over the line. `long` says whether its text is longer than what is
 * read whole; it comes from `signalCategoryFocusReadingV1`, the same reading the classifier was shown.
 *
 * The edge is exact: at or over the line, with no rounding. 0.9 leaves at a line of 0.9 and 0.8996 does not.
 *
 * The classifier does not give the same probability to the same text twice: asked again, the label was the same in 737
 * of 740 texts and the probability moved by more than 0.01 in a third of them, by 0.05 at most. An answer is stored
 * once and not asked again while the reading is the same, so a count is stable; but another pass from nothing could
 * put on the other side the mentions that are near their line. A count says how many those are (`near_line`).
 */
export function signalCategoryFocusLeavesV1(args: { label: SignalCategoryFocusLabelV1 | null; chosen_probability: number | null | undefined; content_type: string | null | undefined;
  long?: boolean; exclusion?: SignalCategoryFocusExclusionV1 }): boolean {
  const governed = signalCategoryFocusLineV1({ content_type: args.content_type, long: args.long ?? false, exclusion: args.exclusion ?? SIGNAL_CATEGORY_FOCUS_EXCLUSION_V1 });
  return governed !== null && (args.label === "passing" || args.label === "other_sense") && typeof args.chosen_probability === "number" && args.chosen_probability >= governed.line;
}
/**
 * What is known of a mention's reading today: whether its text is longer than what is read whole, and whether a stored
 * answer was given for exactly this reading (`answered_digest` is the digest stored with the answer). Both come from
 * the one function that builds what the classifier is shown, so «long» here and «long» there are the same texts.
 */
export function signalCategoryFocusReadingV1(args: { text: string; lexicon_terms: string[]; rule?: SignalCategoryFocusRuleV1; answered_digest?: string | null }): { long: boolean; current: boolean } {
  const rule = args.rule ?? SIGNAL_CATEGORY_FOCUS_RULE_V1, read = signalCategoryFocusStateV1({ text: args.text, lexicon_terms: args.lexicon_terms, rule });
  return { long: read.chars > rule.read_chars, current: typeof args.answered_digest === "string" && args.answered_digest === read.input_digest };
}

/** A share measured against a judge, with its interval. */
export type SignalCategoryFocusShareV1 = { value: number; low: number; high: number };
/**
 * What a line rests on: the check of the label against a blind judge for one kind of text of one brand. It names the
 * question, the reading rule and the classifier the judged labels came from, because a probability is only worth
 * something for the classifier that gave it and the reading it was given on; the sample, by stratum, with the weight
 * each stratum has in the population; and the three results the line was accepted on.
 */
export type SignalCategoryFocusEvidenceV1 = {
  question_digest: string; rule: SignalCategoryFocusRuleV1; model: string;
  measured_on: string; judged: number;
  strata: Record<string, { judged: number; weight: number }>;
  /** Of what a judge called about the category, how much stays. */
  conservation: SignalCategoryFocusShareV1;
  /** Of what leaves, how much a judge called about the category. */
  out_about: SignalCategoryFocusShareV1;
  /** Of what a judge did not call about the category, how much leaves. */
  not_about_out: SignalCategoryFocusShareV1;
  note?: string };
/**
 * The lines a brand turned on, each with its evidence. It lives with the brand's workspace, apart from the listening
 * configuration: turning a line on changes how mentions are counted, not what is asked of the classifier. Whoever
 * writes it is recorded, and its digest goes into every count made with it, so a count can still be explained after
 * the lines are changed.
 */
export type SignalCategoryFocusActivationV1 = {
  contract_version: "signal-category-focus-activation-v1";
  exclusion: Record<string, { line: number; evidence: SignalCategoryFocusEvidenceV1 }>;
  activated_at: string; activated_by: string; activation_digest: string };
const share = (value: unknown): value is SignalCategoryFocusShareV1 => {
  const s = value as SignalCategoryFocusShareV1 | null;
  return !!s && [s.value, s.low, s.high].every(n => typeof n === "number" && Number.isFinite(n)) && 0 <= s.low && s.low <= s.value && s.value <= s.high && s.high <= 1;
};
/** Whether an evidence says everything a line needs: nothing missing, nothing out of range. It does not judge the results. */
export function signalCategoryFocusEvidenceCompleteV1(value: unknown): value is SignalCategoryFocusEvidenceV1 {
  const e = value as SignalCategoryFocusEvidenceV1 | null;
  if (!e || typeof e !== "object" || !/^sha256:[0-9a-f]{64}$/u.test(String(e.question_digest)) || typeof e.model !== "string" || !e.model.trim()
    || e.rule?.contract_version !== "signal-category-focus-rule-v1" || ![e.rule.read_chars, e.rule.head_chars, e.rule.window_chars, e.rule.window_before].every(Number.isSafeInteger)
    || !/^\d{4}-\d{2}-\d{2}$/u.test(String(e.measured_on)) || !Number.isSafeInteger(e.judged) || e.judged < 1 || !share(e.conservation) || !share(e.out_about) || !share(e.not_about_out)) return false;
  const strata = e.strata && typeof e.strata === "object" ? Object.values(e.strata) : [];
  return strata.length > 0 && strata.every(s => Number.isSafeInteger(s?.judged) && s.judged > 0 && typeof s.weight === "number" && Number.isFinite(s.weight) && s.weight > 0)
    && strata.reduce((sum, s) => sum + s.judged, 0) === e.judged;
}
/** The identity of a set of lines with their evidence: the same lines and evidence are the same digest, whoever wrote them and when. */
export function signalCategoryFocusActivationDigestV1(exclusion: SignalCategoryFocusActivationV1["exclusion"]): string {
  return signalWorkspaceEmbeddingDigestV1({ contract_version: "signal-category-focus-activation-v1", exclusion });
}
const sameRule = (a: SignalCategoryFocusRuleV1, b: SignalCategoryFocusRuleV1) =>
  a.contract_version === b.contract_version && a.read_chars === b.read_chars && a.head_chars === b.head_chars && a.window_chars === b.window_chars && a.window_before === b.window_before;

/** Why a line that was turned on was not applied to a count. */
export type SignalCategoryFocusSkipV1 = {
  /** `no_evidence`: the line has no complete evidence. `evidence_mismatch`: its evidence was measured with another
   * question, reading rule or classifier than the labels have. `incomplete_coverage`: some mention of that kind has
   * no label for what it reads today; `missing` says how many. */
  reason: "no_evidence" | "evidence_mismatch" | "incomplete_coverage"; missing?: number };
export type SignalCategoryFocusLinesV1 = { lines: Record<string, number>; skipped: Record<string, SignalCategoryFocusSkipV1>; activation_digest: string | null };
/**
 * The lines of a stored activation that may be applied to labels given with this question, rule and classifier. A line
 * without complete evidence, or whose evidence was measured on something else, is not applied and is said.
 */
export function signalCategoryFocusLinesV1(args: { activation: unknown; question_digest: string; rule: SignalCategoryFocusRuleV1; model: string }): SignalCategoryFocusLinesV1 {
  const activation = args.activation as SignalCategoryFocusActivationV1 | null | undefined;
  const out: SignalCategoryFocusLinesV1 = { lines: {}, skipped: {}, activation_digest: null };
  if (!activation || typeof activation !== "object" || activation.contract_version !== "signal-category-focus-activation-v1" || !activation.exclusion || typeof activation.exclusion !== "object") return out;
  out.activation_digest = typeof activation.activation_digest === "string" ? activation.activation_digest : null;
  // A stored activation whose digest is not that of its lines was changed by hand: none of it is applied.
  const intact = out.activation_digest === signalCategoryFocusActivationDigestV1(activation.exclusion);
  for (const [kind, entry] of Object.entries(activation.exclusion).sort(([a], [b]) => a.localeCompare(b))) {
    const line = entry?.line, evidence = entry?.evidence;
    if (!intact || typeof line !== "number" || !(line > 0 && line <= 1) || !signalCategoryFocusEvidenceCompleteV1(evidence)) out.skipped[kind] = { reason: "no_evidence" };
    else if (evidence.question_digest !== args.question_digest || evidence.model !== args.model || !sameRule(evidence.rule, args.rule)) out.skipped[kind] = { reason: "evidence_mismatch" };
    else out.lines[kind] = line;
  }
  return out;
}
/** The content types some line speaks of: the only mentions whose text has to be read to count. */
export function signalCategoryFocusGovernedTypesV1(lines: Record<string, number>): string[] {
  return [...new Set(Object.keys(lines).map(kind => kind.endsWith(":long") ? kind.slice(0, -5) : kind))].sort();
}

/**
 * The universe a count was made on. `category`: every mention the lexicon put in the category, as every receipt before
 * this label counted, and as every count is made while no line is applied. `category_not_passing`: those, without the
 * mentions of a kind with an applied line that the classifier labelled, at or over it, as a passing mention or as
 * another sense of the word. What stays inside although it is not known to be about the category is said apart:
 * `unsure` (labelled as not about it, but under the line or of a kind without one), `stale` (of a kind with a line,
 * labelled for a reading that is no longer what the mention would be shown: its text was revised, or the lexicon or the
 * reading rule changed) and `unknown` (nobody asked, or no answer). A question without a sure answer for what the
 * mention reads today cannot make the universe smaller.
 */
export type SignalCategoryUniverseV1 = {
  base: "category" | "category_not_passing";
  /** The lines applied to this count, by kind of text. Empty: nothing left, the base is the category. */
  exclusion: Record<string, number>;
  /** The lines that were turned on and not applied, each with why. */
  exclusion_skipped: Record<string, SignalCategoryFocusSkipV1>;
  /** The digest of the brand's activation this count read, applied or not. Null: the brand turned no line on. */
  activation_digest: string | null;
  category_roots: number; about_roots: number;
  /** Out of the base: a mention in passing, and a use of the word with another meaning. Said apart because they say
   * different things: the second is a false match of the lexicon, not a mention of the category. */
  passing_roots: number; other_sense_roots: number;
  unsure_roots: number; stale_roots: number; unknown_roots: number;
  /** Of the unknown ones, the mentions a finished pass over the whole category asked and the classifier could not
   * answer after all its attempts. They stay in the base and do not keep the line of their kind from being applied:
   * a text nobody can label hides nothing and holds nothing back. Absent in a count made before this was said. */
  unanswered_roots?: number;
  /** Mentions of a kind with an applied line, labelled as not about the category, whose probability is near the line
   * (`signalCategoryFocusNearLineV1`): the ones another pass from nothing could put on the other side. */
  near_line: { within: number; roots: number };
  /** The mentions the count is made on, and the share of them nobody could label. */
  base_roots: number; unknown_share: number | null;
  /** More than this share of the base without a label is said aloud, once some line is applied. */
  unknown_flag: boolean;
  /** The digest of the list of mentions that left (`signalCategoryLeavingDigestV1`). A receipt that is read on a screen
   * carries this and not the list: whoever holds a list can check it is the one this count was made with. */
  leaving_digest: string };
/** The identity of a list of mentions that left a base: the same mentions, in any order, are the same digest. */
export function signalCategoryLeavingDigestV1(leaving_roots: readonly string[]): string {
  return signalWorkspaceEmbeddingDigestV1({ contract_version: "signal-category-leaving-v1", roots: [...leaving_roots].sort() });
}
export const SIGNAL_CATEGORY_UNKNOWN_FLAG_SHARE_V1 = 0.02;
export const SIGNAL_CATEGORY_NEAR_LINE_V1 = 0.05;
/** Near a line: from `within` under it, included, to `within` over it, excluded. With a line of 0.9, from 0.85 to under
 * 0.95. The classifier gives round probabilities, so the two ends are decided here and not by the last bit of a subtraction. */
export function signalCategoryFocusNearLineV1(chosen_probability: number, line: number, within = SIGNAL_CATEGORY_NEAR_LINE_V1): boolean {
  const distance = Math.round((chosen_probability - line) * 1e9) / 1e9;
  return distance >= -within && distance < within;
}
/**
 * The base of a count: its universe, which is its receipt, and the mentions that left it. Every count of the category
 * takes one, so a count cannot be made on the whole category by forgetting to ask; and there is one way to make one
 * (`signalCategoryBaseV1`, from what `resolveSignalCategoryBaseV1` reads), so the list and its receipt never disagree.
 */
export type SignalCategoryBaseV1 = { readonly contract_version: "signal-category-base-v1"; readonly universe: SignalCategoryUniverseV1; readonly leaving_roots: readonly string[] };
/** What is known of one mention of the category. `reading` is given for the mentions of a content type some line speaks of. */
export type SignalCategoryBaseMentionV1 = { root_id: string; content_type: string | null; label: SignalCategoryFocusLabelV1 | null; chosen_probability: number | null;
  reading?: { long: boolean; current: boolean } };
/**
 * Counts the category and decides what leaves. A line is applied only when every mention of its kind has a label for
 * what it reads today: one mention imported after the pass, or revised since, and the kind keeps all its mentions until
 * the next pass labels it. A mention whose label is of another reading never leaves.
 *
 * `asked_whole` says that a pass over every mention of this category has finished, with this question and this reading
 * rule. Then a mention with no label at all is one the classifier was asked about and could not answer: no later pass
 * will label it either, so it does not keep its kind waiting. It stays in the base, as every mention without a label
 * does, and the count says how many there are. A label for another reading still waits for its pass.
 */
export function signalCategoryBaseV1(args: { lines: SignalCategoryFocusLinesV1; mentions: Iterable<SignalCategoryBaseMentionV1>; asked_whole?: boolean }): SignalCategoryBaseV1 {
  const governedTypes = new Set(signalCategoryFocusGovernedTypesV1(args.lines.lines)), coverage: Record<string, { roots: number; valid: number }> = {};
  const seen: Array<SignalCategoryBaseMentionV1 & { governed: { kind: string; line: number } | null; valid: boolean }> = [];
  let unanswered_roots = 0;
  for (const mention of args.mentions) {
    const inType = !!mention.content_type && governedTypes.has(mention.content_type);
    if (inType && !mention.reading) throw new Error("category_base_reading_required");
    const governed = inType ? signalCategoryFocusLineV1({ content_type: mention.content_type, long: mention.reading!.long, exclusion: args.lines.lines }) : null;
    const valid = inType ? mention.label !== null && mention.reading!.current : mention.label !== null;
    const unanswered = args.asked_whole === true && mention.label === null;
    if (unanswered) unanswered_roots++;
    if (governed) { const c = coverage[governed.kind] ??= { roots: 0, valid: 0 }; c.roots++; if (valid || unanswered) c.valid++; }
    seen.push({ ...mention, governed, valid });
  }
  const exclusion: Record<string, number> = {}, skipped: Record<string, SignalCategoryFocusSkipV1> = { ...args.lines.skipped };
  for (const [kind, line] of Object.entries(args.lines.lines)) {
    const c = coverage[kind] ?? { roots: 0, valid: 0 };
    if (c.valid < c.roots) skipped[kind] = { reason: "incomplete_coverage", missing: c.roots - c.valid };
    else exclusion[kind] = line;
  }
  const counts = { category_roots: 0, about_roots: 0, passing_roots: 0, other_sense_roots: 0, unsure_roots: 0, stale_roots: 0, near: 0 }, leaving: string[] = [];
  for (const mention of seen) {
    counts.category_roots++;
    const applied = mention.governed && Object.hasOwn(exclusion, mention.governed.kind) ? mention.governed : null;
    // Of a content type some line speaks of, a label for another reading is not a label: the mention stays and is said apart.
    if (mention.reading && mention.label !== null && !mention.reading.current && mention.content_type && governedTypes.has(mention.content_type)) { counts.stale_roots++; continue; }
    if (mention.label === null) continue;
    if (mention.label === "about") { counts.about_roots++; continue; }
    const p = mention.chosen_probability;
    if (applied && typeof p === "number" && signalCategoryFocusNearLineV1(p, applied.line)) counts.near++;
    if (applied && typeof p === "number" && p >= applied.line) { leaving.push(mention.root_id); counts[mention.label === "passing" ? "passing_roots" : "other_sense_roots"]++; }
    else counts.unsure_roots++;
  }
  const on = Object.keys(exclusion).length > 0, base_roots = counts.category_roots - leaving.length;
  const unknown_roots = counts.category_roots - counts.about_roots - counts.passing_roots - counts.other_sense_roots - counts.unsure_roots - counts.stale_roots;
  const unknown_share = base_roots ? unknown_roots / base_roots : null;
  return { contract_version: "signal-category-base-v1", leaving_roots: leaving.sort(),
    universe: { base: on ? "category_not_passing" : "category", exclusion, exclusion_skipped: skipped, activation_digest: args.lines.activation_digest,
      category_roots: counts.category_roots, about_roots: counts.about_roots, passing_roots: counts.passing_roots, other_sense_roots: counts.other_sense_roots,
      unsure_roots: counts.unsure_roots, stale_roots: counts.stale_roots, unknown_roots, unanswered_roots, near_line: { within: SIGNAL_CATEGORY_NEAR_LINE_V1, roots: counts.near },
      base_roots, unknown_share, unknown_flag: on && unknown_share !== null && unknown_share > SIGNAL_CATEGORY_UNKNOWN_FLAG_SHARE_V1,
      leaving_digest: signalCategoryLeavingDigestV1(leaving) } };
}
