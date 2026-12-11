import { signalStudyPageSqlV1 } from "@noisia/query-engine";

/**
 * The country of a mention, by one rule, wherever it is asked: a study that cuts or labels by market, and the screens
 * that filter by country. Three steps, in this order, each over a joined `mention`:
 *
 * 1. what the brand's own market question answered for the mention (its option names a country);
 * 2. the country the provider gives;
 * 3. the country of the page or account the mention was posted on.
 *
 * The first that says something is the country. A step the caller does not have is left out; the order never changes.
 * Every statement that places a mention is built from the pieces below, so there is no second rule.
 */
export const signalMentionCountrySqlV1 = (steps: { brand?: string | null; provider: string; page?: string | null }) =>
  `COALESCE(${[steps.brand, steps.provider, steps.page].filter(step => step).join(",")})`;

/** Step 1. The country of the option the brand's market question chose for the mention. Only an answer given for the
 * text the mention has on this map. `question` and `countries` are the parameters of the question's id and of the
 * country of each option (a JSON object). */
export const signalMentionBrandCountrySqlV1 = (p: { workspace: string; map: string; question: string; countries: string }) =>
  `(${p.countries}::jsonb->>(SELECT answer.choice FROM signal_listening_answers answer
      JOIN signal_mass_labeling_items own ON own.workspace_id=${p.workspace} AND own.map_id=${p.map} AND own.root_id=mention.id
      WHERE answer.question_id=${p.question} AND answer.root_id=mention.id AND answer.workspace_id=${p.workspace} AND answer.input_sha=decode(substr(own.input_digest,8),'hex')))`;

/** Step 2. The country the provider gives, as it is compared everywhere: upper case, nothing when empty. */
export const SIGNAL_MENTION_PROVIDER_COUNTRY_SQL_V1 = "NULLIF(upper(btrim(mention.country)),'')";

/** Step 3. The country of the mention's page or account, read from a kept map of pages (a JSON object, parameter `pages`).
 * `pattern` is the parameter of the pattern that tells a page from a URL. */
export const signalMentionPageCountrySqlV1 = (p: { pattern: string; pages: string }) => `${p.pages}::jsonb->>${signalStudyPageSqlV1("mention.url", p.pattern)}`;

/** Which step placed the mention, over a `place` that holds the three (`brand`, `provider`, `page_country`). */
export const SIGNAL_MENTION_COUNTRY_SOURCE_SQL_V1 = "CASE WHEN place.brand IS NOT NULL THEN 'brand' WHEN place.provider IS NOT NULL THEN 'provider' WHEN place.page_country IS NOT NULL THEN 'page' END";
