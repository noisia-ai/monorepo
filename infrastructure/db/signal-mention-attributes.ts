import type { PoolClient } from "pg";
import { compileSignalListeningConfigurationV1, signalCategoryFocusQuestionV1, signalListeningMarketQuestionV1, SIGNAL_STUDY_PAGE_PATTERN_V1 } from "@noisia/query-engine";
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
  focus_question_id: number | null };

export async function resolveSignalMentionAttributeSourcesV1(database: Queryable, args: { workspace_id: string; map_id: string }): Promise<SignalMentionAttributeSourcesV1> {
  const sources: SignalMentionAttributeSourcesV1 = { ...args, market: null, pages: {}, pages_study_id: null, focus_question_id: null };
  // The listening as the brand has it today. A brand with none (no category yet) has neither question.
  const configuration = await shared.compose(database, args.workspace_id).then(composed => composed.configuration, () => null);
  if (configuration) {
    const market = signalListeningMarketQuestionV1(configuration);
    const asked = market && Object.keys(market.countries).length
      ? compileSignalListeningConfigurationV1(configuration).choices.find(choice => choice.label === `question:${market.key}`) : undefined;
    const focus = signalCategoryFocusQuestionV1(configuration.model, configuration.category).question_digest;
    const ids = await shared.questionIds(database, args.workspace_id, [focus, ...(asked ? [asked.question_digest] : [])]);
    const market_id = asked ? ids.get(asked.question_digest) : undefined, focus_id = ids.get(focus);
    if (market && market_id !== undefined) sources.market = { key: market.key, question_id: Number(market_id), countries: market.countries };
    if (focus_id !== undefined) sources.focus_question_id = Number(focus_id);
  }
  const study = (await database.query<{ id: string; pages: Record<string, string> }>(`SELECT id,state->'market_pages' pages FROM signal_studies
    WHERE workspace_id=$1 AND jsonb_typeof(state->'market_pages')='object' ORDER BY created_at DESC,id DESC LIMIT 1`, [args.workspace_id])).rows[0];
  if (study) { sources.pages = study.pages; sources.pages_study_id = study.id; }
  return sources;
}

/** The parameters of the statement below, in its order, from `$first`. */
export const signalMentionAttributeParamsV1 = (sources: SignalMentionAttributeSourcesV1): unknown[] => [sources.workspace_id, sources.map_id,
  sources.market?.question_id ?? -1, JSON.stringify(sources.market?.countries ?? {}), SIGNAL_STUDY_PAGE_PATTERN_V1, JSON.stringify(sources.pages), sources.focus_question_id ?? -1];
/**
 * One row per mention of the map: `root_id`, `country`, `country_source`, `category_focus`, `category_focus_probability`.
 * To be read as it is or joined, as a CTE, to the population a screen counts. Seven parameters, from `$first`:
 * workspace, map, the market question's id, the country of each of its options, the page pattern, the pages, and the
 * id of the question about the category (`signalMentionAttributeParamsV1`). A question that does not exist is -1.
 */
export const signalMentionAttributesSqlV1 = (first = 1) => {
  const $ = (offset: number) => `$${first + offset}`;
  return `SELECT item.root_id,${signalMentionCountrySqlV1({ brand: "place.brand", provider: "place.provider", page: "place.page_country" })} country,
    ${SIGNAL_MENTION_COUNTRY_SOURCE_SQL_V1} country_source,COALESCE(focus.choice,'undetermined') category_focus,focus.probability category_focus_probability
  FROM signal_mass_labeling_items item
  JOIN mentions mention ON mention.id=item.root_id AND mention.workspace_id=item.workspace_id
  CROSS JOIN LATERAL (SELECT ${signalMentionBrandCountrySqlV1({ workspace: `${$(0)}::uuid`, map: `${$(1)}::uuid`, question: `${$(2)}::bigint`, countries: $(3) })} brand,
    ${SIGNAL_MENTION_PROVIDER_COUNTRY_SQL_V1} provider,${signalMentionPageCountrySqlV1({ pattern: `${$(4)}::text`, pages: $(5) })} page_country) place
  LEFT JOIN LATERAL (SELECT answer.choice,(answer.probabilities->>answer.choice)::float8 probability FROM signal_listening_answers answer
    WHERE answer.question_id=${$(6)}::bigint AND answer.root_id=item.root_id AND answer.workspace_id=item.workspace_id
      AND answer.choice IN('about','passing','other_sense') LIMIT 1) focus ON true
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
    FROM (${signalMentionAttributesSqlV1()}) attributes WHERE root_id=ANY($8::uuid[]) ORDER BY root_id`, [...signalMentionAttributeParamsV1(sources), roots])).rows;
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
