import type { Pool } from "pg";
import { signalCategoryFocusTermPositionsV1 } from "@noisia/query-engine";

/**
 * Which short texts an import keeps.
 *
 * A text under `min_chars` is excluded when it is imported: most of them say nothing a reader could use. Some do. A
 * reply of a few words that names the category («seltzer is overrated lol») carries an opinion, and read by hand most
 * of those had a direction. So a text of `short_min_chars` or more is kept when it names a term of the brand's
 * category. Under `short_min_chars` nothing is kept: a term and little else.
 *
 * What counts as naming a term:
 * - a whole word, found the way the terms of the category are found everywhere else (case and accents apart, the words
 *   of a term apart by anything that is not a letter or a digit);
 * - outside a link: a term that only appears in an address says where the text points, not what it says;
 * - a hashtag or a handle that is the term counts (`#seltzer`, `@seltzer`): the author chose to name it. A longer tag
 *   that only contains the term (`#seltzerlovers`) is another word and does not.
 *
 * The length is that of the text as it came, with its links, emojis and tags, after collapsing white space: the same
 * length the limit of `min_chars` has always been measured on.
 *
 * It applies when a mention is imported. Mentions already imported keep the status they have: nothing is imported again.
 */
export const SENTIONE_SHORT_TEXT_RULE_V1 = Object.freeze({ contract_version: "sentione-short-text-rule-v1", min_chars: 30, short_min_chars: 15 });
const LINK = /(?:https?:\/\/|www\.)\S+/giu;

/** Whether a text under the minimum is kept: long enough, and naming a term of the category outside a link. */
export function sentioneShortTextAdmittedV1(text: string, terms: readonly string[] | null | undefined): boolean {
  const rule = SENTIONE_SHORT_TEXT_RULE_V1;
  if (!terms?.length || text.length < rule.short_min_chars || text.length >= rule.min_chars) return false;
  return signalCategoryFocusTermPositionsV1(text.replace(LINK, " "), [...terms]).length > 0;
}

/**
 * What an import checks short texts against: the terms, and the revision of the lexicon they came from. The lexicon
 * changes by revision and a short text is kept or excluded once, when it is imported; the revision in the import's
 * metrics is what later explains why a short mention is in the corpus.
 */
export type SentioneShortTextTermsV1 = { terms: readonly string[]; policy_revision: number | null };
/**
 * The terms an import of this brand checks short texts against: the lexicon of its category, with its revision. A
 * brand without a stored lexicon has no terms and no revision, and its short texts are excluded as before.
 *
 * The lexicon is the one that was stored when the import was created (`as_of`), not the one stored when this is
 * asked. An import that stops half way and is taken up again after the lexicon was edited must check the rows that
 * are left against the same terms as the rows it already kept: one import, one revision, and that is the revision its
 * metrics say. Revisions are only ever added, so the answer for a given moment never changes.
 */
export async function loadSentioneShortTextTermsV1(queryable: Pick<Pool, "query">, workspace_id: string, as_of: Date | string): Promise<SentioneShortTextTermsV1> {
  const stored = (await queryable.query<{ revision: number; lexicon_terms: string[] | null }>(
    "SELECT revision,lexicon_terms FROM signal_mass_labeling_study_policies WHERE workspace_id=$1 AND created_at<=$2::timestamptz ORDER BY revision DESC LIMIT 1",
    [workspace_id, as_of instanceof Date ? as_of.toISOString() : as_of])).rows[0];
  return { terms: (stored?.lexicon_terms ?? []).map(term => term.trim()).filter(Boolean), policy_revision: stored ? Number(stored.revision) : null };
}
