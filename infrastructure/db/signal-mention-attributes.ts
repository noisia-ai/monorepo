import { createHash } from "node:crypto";
import type { PoolClient } from "pg";
import { compileSignalListeningConfigurationV1, signalCategoryFocusQuestionV1, signalCategoryFocusThreadQuestionV1, signalCategoryLeavingDigestV1, signalListeningMarketQuestionV1,
  SIGNAL_CATEGORY_FOCUS_RULE_V1, SIGNAL_STUDY_PAGE_PATTERN_V1,
  type SignalCategoryUniverseV1 } from "@noisia/query-engine";
import { readSignalCategoryFocusActivationV1, resolveSignalCategoryBaseOfV1, SIGNAL_CATEGORY_ASKED_WHOLE_SQL_V1 } from "./signal-category-focus";
import { signalListeningInternalsV1 as shared } from "./signal-listening-configuration";
import { SIGNAL_MENTION_COUNTRY_SOURCE_SQL_V1, SIGNAL_MENTION_PROVIDER_COUNTRY_SQL_V1, signalMentionBrandCountrySqlV1, signalMentionCountrySqlV1,
  signalMentionPageCountrySqlV1 } from "./signal-mention-country";

/**
 * What a screen can filter a mention by, mention by mention, for the map a brand is served from:
 *
 * - **its country**, by the one rule (`signalMentionCountrySqlV1`): the brand's own market question, then the provider,
 *   then the page. The pages are the ones the brand's last study that placed pages kept; before any such study that
 *   step says nothing.
 * - **whether it is about the category** («trata» / «de paso» / the word in another sense), as the pass that labels the
 *   mentions of the category stored it. A mention that pass never read is `undetermined`: before the pass has run for
 *   a brand, every mention is.
 *
 * These are readers for code that has already checked who asks: they check nothing themselves.
 */
type Queryable = Pick<PoolClient, "query">;
export type SignalMentionCountrySourceV1 = "brand" | "provider" | "page";
export type SignalMentionCategoryFocusV1 = "about" | "passing" | "other_sense" | "undetermined";
export const SIGNAL_MENTION_CATEGORY_FOCUS_V1: readonly SignalMentionCategoryFocusV1[] = ["about", "passing", "other_sense", "undetermined"];
export type SignalMentionAttributesV1 = { root_id: string; country: string | null; country_source: SignalMentionCountrySourceV1 | null;
  category_focus: SignalMentionCategoryFocusV1;
  /** How sure the classifier was of the label it chose. Null for `undetermined`. */
  category_focus_probability: number | null };
/** Where each attribute is read from for a brand today. Resolved once and passed to every statement. */
export type SignalMentionAttributeSourcesV1 = { workspace_id: string; map_id: string;
  /** The brand's own market question, when its listening has one and it was asked. */
  market: { key: string; question_id: number; countries: Record<string, string> } | null;
  /** The country of each page, as the brand's last study that placed pages kept them. Empty before any. */
  pages: Record<string, string>; pages_study_id: string | null;
  /** The question of the pass that labels the mentions of the category, when it was ever asked for this category. */
  focus_question_id: number | null;
  /**
   * The question of the pass over the comments the lexicon does not reach, under a publication it does, when it was
   * ever asked for this category: such a comment is read with its publication in front, and asked a question of its
   * own. Absent or null: never asked. Where a mention has an answer to it, that is its label.
   */
  focus_thread_question_id?: number | null;
  /**
   * The mentions that leave the category by the lines the brand turned on, exactly as a loop and a study count them
   * (`resolveSignalCategoryBaseOfV1`): labelled as not about the category, of a kind of text with an applied line, at or
   * over it. Only these are shown as «in passing» or «another sense». Empty while no line is applied.
   */
  focus_leaving: string[];
  /** Completed full reading of this map, without pilot exclusion lines. */
  focus_all_roots?: true;
  /** The receipt of that reading: the lines applied, the ones turned on and not applied with why, and the digests of
   * the brand's activation and of the list above. Null: the brand turned no line on. */
  focus_lines: Pick<SignalCategoryUniverseV1, "exclusion" | "exclusion_skipped" | "activation_digest" | "leaving_digest"> | null;
  /** When the brand turned a line on: the digest of everything the base of the category was resolved from, and whether
   * the base kept with the map was taken instead of resolving it again. Whoever keeps the attributes keeps this too. */
  focus_base?: { inputs_digest: string; reused: boolean } };
/**
 * The base of the category as it is kept with a map's attributes (migration 0310): what it came to, and the digest of
 * what it was resolved from. The mentions that leave by it are not kept twice: they are the ones the kept attributes
 * show as «in passing» or «another sense», and `lines.leaving_digest` says whether that list is still the one.
 */
export type SignalMentionFocusBaseV1 = { contract_version: "signal-mention-focus-base-v1"; inputs_digest: string; resolved_at: string;
  lines: NonNullable<SignalMentionAttributeSourcesV1["focus_lines"]> };
/** How long a kept base is taken without resolving it again. One thing it is resolved from has no cheap mark of having
 * changed, the text of the mentions, which seldom changes once a map is made: after this long it is read again anyway. */
export const SIGNAL_MENTION_FOCUS_BASE_KEPT_V1 = "6 hours";
export const SIGNAL_MENTION_FOCUS_BASE_KEPT_SQL_V1 = `SELECT to_jsonb(state)->'focus_base' focus_base,
    COALESCE((to_jsonb(state)->'focus_base'->>'resolved_at')::timestamptz>=now()-interval '${SIGNAL_MENTION_FOCUS_BASE_KEPT_V1}',false) recent
  FROM signal_mass_labeling_attribute_states state WHERE state.map_id=$1`;
export const SIGNAL_MENTION_FOCUS_BASE_ANSWERS_SQL_V1 =
  "SELECT count(*)::int answers,max(created_at)::text last FROM signal_listening_answers WHERE workspace_id=$1 AND question_id=$2::bigint";
export const SIGNAL_MENTION_FOCUS_BASE_MATCHED_SQL_V1 =
  "SELECT count(*)::int matched FROM signal_mass_labeling_category_matches WHERE workspace_id=$1 AND policy_revision=$2::int AND matched";
export const SIGNAL_MENTION_FOCUS_BASE_LEAVING_SQL_V1 =
  "SELECT root_id::text root_id FROM signal_mass_labeling_root_attributes WHERE map_id=$1 AND category_focus IN('passing','other_sense') ORDER BY root_id";
/**
 * The digest of what the base of the category is resolved from, read without reading the mentions: the map, the
 * lexicon and its revision, the question (the classifier and the category it names), the reading rule, the lines the
 * brand turned on with their evidence, the answers there are to the question (how many, and when the last one was
 * written: an answer that is replaced is written again), how many mentions the lexicon put in the category, and
 * whether a pass over the whole category has finished.
 */
export async function signalMentionFocusBaseInputsDigestV1(database: Queryable, args: { workspace_id: string; map_id: string; lexicon_revision: number; question_id: number;
  activation_digest: string | null; configuration: { model: string; category: string; lexicon_terms: string[] } }): Promise<string> {
  const answers = (await database.query<{ answers: number; last: string | null }>(SIGNAL_MENTION_FOCUS_BASE_ANSWERS_SQL_V1, [args.workspace_id, args.question_id])).rows[0] ?? { answers: 0, last: null };
  const matched = (await database.query<{ matched: number }>(SIGNAL_MENTION_FOCUS_BASE_MATCHED_SQL_V1, [args.workspace_id, args.lexicon_revision])).rows[0]?.matched ?? 0;
  const asked_whole = (await database.query(SIGNAL_CATEGORY_ASKED_WHOLE_SQL_V1, [args.workspace_id, args.map_id, String(args.lexicon_revision), JSON.stringify(SIGNAL_CATEGORY_FOCUS_RULE_V1),
    args.configuration.model, args.configuration.category])).rows.length > 0;
  return `sha256:${createHash("sha256").update(JSON.stringify({ contract_version: "signal-mention-focus-base-inputs-v1", map: args.map_id, lexicon_revision: args.lexicon_revision,
    question: args.question_id, model: args.configuration.model, category: args.configuration.category.trim(), lexicon_terms: [...new Set(args.configuration.lexicon_terms)].sort(),
    rule: { ...SIGNAL_CATEGORY_FOCUS_RULE_V1 }, activation: args.activation_digest, answers: [answers.answers, answers.last], matched, asked_whole })).digest("hex")}`;
}

export async function resolveSignalMentionAttributeSourcesV1(database: Queryable, args: { workspace_id: string; map_id: string },
  /** The three readings this one rests on. Given only by a test. */
  parts: { compose?: typeof shared.compose; activation?: typeof readSignalCategoryFocusActivationV1; base?: typeof resolveSignalCategoryBaseOfV1 } = {}): Promise<SignalMentionAttributeSourcesV1> {
  const sources: SignalMentionAttributeSourcesV1 = { ...args, market: null, pages: {}, pages_study_id: null, focus_question_id: null, focus_leaving: [], focus_lines: null };
  // The listening as the brand has it today. A brand with none (no category yet) has neither question.
  const composed = await (parts.compose ?? shared.compose)(database, args.workspace_id).then(value => value, () => null), configuration = composed?.configuration ?? null;
  if (configuration && composed) {
    const market = signalListeningMarketQuestionV1(configuration);
    const asked = market && Object.keys(market.countries).length
      ? compileSignalListeningConfigurationV1(configuration).choices.find(choice => choice.label === `question:${market.key}`) : undefined;
    const focus = signalCategoryFocusQuestionV1(configuration.model, configuration.category).question_digest;
    const thread = signalCategoryFocusThreadQuestionV1(configuration.model, configuration.category).question_digest;
    const ids = await shared.questionIds(database, args.workspace_id, [focus, thread, ...(asked ? [asked.question_digest] : [])]);
    const market_id = asked ? ids.get(asked.question_digest) : undefined, focus_id = ids.get(focus), thread_id = ids.get(thread);
    if (market && market_id !== undefined) sources.market = { key: market.key, question_id: Number(market_id), countries: market.countries };
    if (focus_id !== undefined) sources.focus_question_id = Number(focus_id);
    if (thread_id !== undefined) sources.focus_thread_question_id = Number(thread_id);
    // Keep explicitly calibrated lines and standalone pilots independent of
    // the automatic screen labels. Do not activate a study exclusion here.
    const activation = focus_id !== undefined ? await (parts.activation ?? readSignalCategoryFocusActivationV1)(database, args.workspace_id) : null;
    if (focus_id !== undefined && !activation && (await database.query(`SELECT 1 FROM signal_listening_runs r
      JOIN signal_listening_configurations c ON c.workspace_id=r.workspace_id AND c.id::text=r.plan->>'configuration_id'
      WHERE r.workspace_id=$1 AND r.kind='listening' AND r.status='completed' AND r.plan->>'map_id'=$2
        AND r.plan->>'category_focus'='all_roots_v1' AND r.receipt->>'category_focus'='all_roots_v1'
        AND r.plan->>'lexicon_revision'=$3
        AND c.configuration->>'category'=$4 AND c.configuration->>'model'=$5 LIMIT 1`,
    [args.workspace_id, args.map_id, String(composed.policy_revision), configuration.category, configuration.model])).rows.length) {
      sources.focus_all_roots = true;
    }
    if (focus_id !== undefined && activation) {
      // Resolving the base reads the label and the text of every mention of the category: about a minute on a large
      // brand. When nothing it is resolved from has changed since it was last resolved for this map, what was kept
      // then is taken: the lines as they were applied, and the mentions that left, which are the ones the kept
      // attributes show as not about the category. The list is checked against the digest kept with the lines.
      const inputs_digest = await signalMentionFocusBaseInputsDigestV1(database, { workspace_id: args.workspace_id, map_id: args.map_id, lexicon_revision: composed.policy_revision,
        question_id: Number(focus_id), activation_digest: typeof activation.activation_digest === "string" ? activation.activation_digest : null, configuration });
      const kept = (await database.query<{ focus_base: SignalMentionFocusBaseV1 | null; recent: boolean }>(SIGNAL_MENTION_FOCUS_BASE_KEPT_SQL_V1, [args.map_id])).rows[0];
      const was = kept?.recent && kept.focus_base?.contract_version === "signal-mention-focus-base-v1" && kept.focus_base.inputs_digest === inputs_digest ? kept.focus_base : null;
      const leaving = was ? (await database.query<{ root_id: string }>(SIGNAL_MENTION_FOCUS_BASE_LEAVING_SQL_V1, [args.map_id])).rows.map(row => row.root_id) : null;
      if (was && leaving && signalCategoryLeavingDigestV1(leaving) === was.lines.leaving_digest) {
        sources.focus_leaving = leaving;
        sources.focus_lines = was.lines;
        sources.focus_base = { inputs_digest, reused: true };
      } else {
        const base = await (parts.base ?? resolveSignalCategoryBaseOfV1)(database, { workspace_id: args.workspace_id, map_id: args.map_id, lexicon_revision: composed.policy_revision }, configuration);
        sources.focus_leaving = [...base.leaving_roots];
        sources.focus_lines = { exclusion: base.universe.exclusion, exclusion_skipped: base.universe.exclusion_skipped,
          activation_digest: base.universe.activation_digest, leaving_digest: base.universe.leaving_digest };
        sources.focus_base = { inputs_digest, reused: false };
      }
    }
  }
  const study = (await database.query<{ id: string; pages: Record<string, string> }>(`SELECT id,state->'market_pages' pages FROM signal_studies
    WHERE workspace_id=$1 AND jsonb_typeof(state->'market_pages')='object' ORDER BY created_at DESC,id DESC LIMIT 1`, [args.workspace_id])).rows[0];
  if (study) { sources.pages = study.pages; sources.pages_study_id = study.id; }
  return sources;
}

/** The parameters of the statement below, in its order, from `$first`. */
export const signalMentionAttributeParamsV1 = (sources: SignalMentionAttributeSourcesV1): unknown[] => [sources.workspace_id, sources.map_id,
  sources.market?.question_id ?? -1, JSON.stringify(sources.market?.countries ?? {}), SIGNAL_STUDY_PAGE_PATTERN_V1, JSON.stringify(sources.pages), [sources.focus_thread_question_id ?? -1, sources.focus_question_id ?? -1],
  sources.focus_all_roots ? null : sources.focus_leaving];
/**
 * One row per mention of the map: `root_id`, `country`, `country_source`, `category_focus`, `category_focus_probability`.
 * To be read as it is or joined, as a CTE, to the population a screen counts. Eight parameters, from `$first`:
 * workspace, map, the market question's id, the country of each of its options, the page pattern, the pages, the ids of
 * the two questions about the category (the one of comments read with their publication, then the one of a mention read
 * alone), and the mentions that leave the category by the brand's lines (`signalMentionAttributeParamsV1`). A question
 * that does not exist is -1.
 *
 * A mention has one label. A comment the lexicon does not reach was asked with its publication in front, and that
 * answer is its label; where a mention has both answers, that one is read: it was given with more in sight.
 *
 * A completed automatic pass with no pilot lines keeps all three answers (null leaving list).
 * For standalone pilots and brands with explicit lines, a negative label is kept only for a mention that
 * leaves the category by a line the brand turned on: one labelled so under its line, or of a kind of text with no
 * applied line, is `undetermined`, as a mention nobody asked about is. The probability is the classifier's, and it
 * travels with the label it belongs to: an `undetermined` mention has none, which is also what the table that keeps
 * these rows demands (migration 0307).
 */
export const signalMentionAttributesSqlV1 = (first = 1) => {
  const $ = (offset: number) => `$${first + offset}`;
  return `SELECT item.root_id,${signalMentionCountrySqlV1({ brand: "place.brand", provider: "place.provider", page: "place.page_country" })} country,
    ${SIGNAL_MENTION_COUNTRY_SOURCE_SQL_V1} country_source,
    CASE WHEN focus.choice='about' THEN 'about' WHEN focus.choice IS NOT NULL AND (${$(7)}::uuid[] IS NULL OR leaving.root_id IS NOT NULL) THEN focus.choice ELSE 'undetermined' END category_focus,
    CASE WHEN focus.choice='about' OR ${$(7)}::uuid[] IS NULL OR leaving.root_id IS NOT NULL THEN focus.probability END category_focus_probability
  FROM signal_mass_labeling_items item
  JOIN mentions mention ON mention.id=item.root_id AND mention.workspace_id=item.workspace_id
  CROSS JOIN LATERAL (SELECT ${signalMentionBrandCountrySqlV1({ workspace: `${$(0)}::uuid`, map: `${$(1)}::uuid`, question: `${$(2)}::bigint`, countries: $(3) })} brand,
    ${SIGNAL_MENTION_PROVIDER_COUNTRY_SQL_V1} provider,${signalMentionPageCountrySqlV1({ pattern: `${$(4)}::text`, pages: $(5) })} page_country) place
  LEFT JOIN LATERAL (SELECT answer.choice,(answer.probabilities->>answer.choice)::float8 probability FROM signal_listening_answers answer
    WHERE answer.question_id=ANY(${$(6)}::bigint[]) AND answer.root_id=item.root_id AND answer.workspace_id=item.workspace_id
      AND answer.choice IN('about','passing','other_sense') ORDER BY array_position(${$(6)}::bigint[],answer.question_id) LIMIT 1) focus ON true
  LEFT JOIN (SELECT DISTINCT listed.root_id FROM unnest(${$(7)}::uuid[]) listed(root_id)) leaving ON leaving.root_id=item.root_id
  WHERE item.workspace_id=${$(0)}::uuid AND item.map_id=${$(1)}::uuid`;
};
/**
 * The condition a screen adds to keep only the mentions of some countries or some labels: `root` is the column of the
 * mention's id in the screen's own statement, `attributes` the name it gave the CTE above, and the two parameters are
 * text arrays. A null array filters nothing. A mention with no country is kept only by the empty string in `countries`.
 */
export const signalMentionAttributeFilterSqlV1 = (p: { root: string; attributes: string; countries: string; category_focus: string }) =>
  `${p.root} IN (SELECT root_id FROM ${p.attributes} WHERE (${p.countries}::text[] IS NULL OR COALESCE(country,'')=ANY(${p.countries}::text[]))
    AND (${p.category_focus}::text[] IS NULL OR category_focus=ANY(${p.category_focus}::text[])))`;

/** The attributes of the given mentions. A mention that is not on the map is not listed. */
export async function readSignalMentionAttributesV1(database: Queryable, sources: SignalMentionAttributeSourcesV1, roots: string[]): Promise<SignalMentionAttributesV1[]> {
  if (!roots.length) return [];
  return (await database.query<SignalMentionAttributesV1>(`SELECT root_id::text root_id,country,country_source,category_focus,category_focus_probability
    FROM (${signalMentionAttributesSqlV1()}) attributes WHERE root_id=ANY($9::uuid[]) ORDER BY root_id`, [...signalMentionAttributeParamsV1(sources), roots])).rows;
}

/** What the controls of a screen offer, and what they can say honestly: how many mentions each country and each label
 * holds on the map, and how many were placed by each step. `focus_asked` is false until the pass that labels the
 * mentions of the category has stored one answer for this brand: until then every mention is `undetermined`. */
export type SignalMentionAttributeCountsV1 = { mentions: number; countries: Array<{ country: string | null; mentions: number }>;
  country_sources: Record<SignalMentionCountrySourceV1 | "none", number>; category_focus: Record<SignalMentionCategoryFocusV1, number>;
  market_question: string | null; pages_study_id: string | null; focus_asked: boolean };
type CountRow = { country: string | null; country_source: SignalMentionCountrySourceV1 | null; category_focus: SignalMentionCategoryFocusV1; mentions: number };
/** The counts of a map from its mentions grouped by country, step and label: the same sums wherever they are made. */
export function summarizeSignalMentionAttributesV1(rows: CountRow[]): Pick<SignalMentionAttributeCountsV1, "mentions" | "countries" | "country_sources" | "category_focus" | "focus_asked"> {
  const countries = new Map<string | null, number>();
  const country_sources = { brand: 0, provider: 0, page: 0, none: 0 }, category_focus = { about: 0, passing: 0, other_sense: 0, undetermined: 0 };
  let mentions = 0;
  for (const row of rows) {
    mentions += row.mentions;
    countries.set(row.country, (countries.get(row.country) ?? 0) + row.mentions);
    country_sources[row.country_source ?? "none"] += row.mentions;
    category_focus[row.category_focus] += row.mentions;
  }
  return { mentions, countries: [...countries].map(([country, count]) => ({ country, mentions: count }))
    .sort((a, b) => b.mentions - a.mentions || String(a.country).localeCompare(String(b.country))),
    country_sources, category_focus, focus_asked: category_focus.about + category_focus.passing + category_focus.other_sense > 0 };
}
export async function countSignalMentionAttributesV1(database: Queryable, sources: SignalMentionAttributeSourcesV1): Promise<SignalMentionAttributeCountsV1> {
  const rows = (await database.query<CountRow>(
    `SELECT country,country_source,category_focus,count(*)::int mentions FROM (${signalMentionAttributesSqlV1()}) attributes GROUP BY 1,2,3`,
    signalMentionAttributeParamsV1(sources))).rows;
  return { ...summarizeSignalMentionAttributesV1(rows), market_question: sources.market?.key ?? null, pages_study_id: sources.pages_study_id };
}
