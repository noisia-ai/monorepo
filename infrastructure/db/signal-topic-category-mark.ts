/**
 * A topic the map holds that is not of the brand's category, told by what its own mentions say: almost none of them
 * names the category.
 *
 * Such a topic is made of replies. People answer a publication that is about the category and talk about something
 * else (a company's customer service, corruption, the price of electricity), and those replies, read without their
 * publication, gather into a topic of their own. Each reply fits the topic it is in, so the topic looks right; it is
 * the topic that does not belong.
 *
 * The rule, the same wherever a topic is listed:
 *
 * - `outside`: the topic has at least `min_mentions` and at most `outside_max_share` of them name the category. It is
 *   left out of a page by default, and shown when a person asks.
 * - `review`: it has at least `min_mentions` and at most `review_max_share` name the category. It is shown, with the
 *   mark, for a person to look at.
 *
 * It is a mark, never a removal: the topic, its mentions and everything said about them stay where they are. A person
 * who agrees can put the topic outside the brand's subject (`set_topic_scope`), which is what keeps its mentions out of
 * a study; this mark does not do that by itself.
 */
export const SIGNAL_TOPIC_CATEGORY_MARK_RULE_V1 = { contract_version: "signal-topic-category-mark-v1", min_mentions: 20, outside_max_share: 0.2, review_max_share: 0.5 } as const;
export type SignalTopicCategoryMarkV1 = "outside" | "review";
/** How many mentions a topic holds on the map, and how many of them name the category (the brand's lexicon finds one of its terms in them). */
export type SignalTopicCategoryReachV1 = { mentions: number; naming: number; mark: SignalTopicCategoryMarkV1 | null };

export function signalTopicCategoryMarkV1(reach: { mentions: number; naming: number },
  rule: { min_mentions: number; outside_max_share: number; review_max_share: number } = SIGNAL_TOPIC_CATEGORY_MARK_RULE_V1): SignalTopicCategoryMarkV1 | null {
  if (!Number.isSafeInteger(reach.mentions) || !Number.isSafeInteger(reach.naming) || reach.naming < 0 || reach.naming > reach.mentions) throw new Error("topic_category_reach_invalid");
  if (reach.mentions < rule.min_mentions) return null;
  const share = reach.naming / reach.mentions;
  return share <= rule.outside_max_share ? "outside" : share <= rule.review_max_share ? "review" : null;
}

/**
 * The reach of every topic of a set of members: one row per topic, `topic_key, mentions, naming`. `members` is the
 * relation that lists what the page counts (`root_id`, `topic_key`), so the mark is worked out on the same members the
 * page shows. `workspace` is the expression of the workspace. The lexicon is the one the brand has today.
 */
export const signalTopicCategoryReachSqlV1 = (p: { members: string; workspace: string }) => `SELECT member.topic_key,count(*)::int mentions,count(*) FILTER (WHERE lexical.matched)::int naming
  FROM ${p.members} member
  LEFT JOIN signal_mass_labeling_category_matches lexical ON lexical.workspace_id=${p.workspace} AND lexical.root_id=member.root_id
    AND lexical.policy_revision=(SELECT max(policy.revision) FROM signal_mass_labeling_study_policies policy WHERE policy.workspace_id=${p.workspace})
  GROUP BY 1`;
/** The same members by the publication they hang from: how many threads a topic has, and how many of its mentions its
 * three largest threads hold. A comment belongs to the thread of the publication it replies to; anything else is its
 * own thread. It reads each mention's publication, so it is for when a person opens a topic, not for every page. */
export const signalTopicThreadsSqlV1 = (p: { members: string; workspace: string }) => `SELECT topic_key,sum(mentions)::int mentions,count(*)::int threads,
    (sum(mentions) FILTER (WHERE place<=3))::int top_threads_mentions
  FROM (SELECT topic_key,thread,count(*) mentions,row_number() OVER (PARTITION BY topic_key ORDER BY count(*) DESC,thread) place
    FROM (SELECT member.topic_key,CASE WHEN mention.content_type IN('comment','comments','comentario','comentarios')
          AND NULLIF(btrim(mention.raw_metadata#>>'{row,context}'),'') IS NOT NULL
        THEN 'c:'||md5(btrim(mention.raw_metadata#>>'{row,context}')) ELSE 'm:'||mention.id::text END thread
      FROM ${p.members} member JOIN mentions mention ON mention.workspace_id=${p.workspace} AND mention.id=member.root_id) filed
    GROUP BY 1,2) threads GROUP BY 1`;

/** Takes the topics marked `outside` out of their themes and lists them apart, or leaves every topic where it is.
 * A theme left with no topic is not listed. Nothing is dropped: what leaves a theme is in `outside_category`. */
export function splitSignalTopicsOutsideCategoryV1<Theme extends { topics: Array<{ category_reach?: SignalTopicCategoryReachV1 }> }>(
  themes: Theme[], mode: "hide" | "show"): { themes: Theme[]; outside_category: Array<Theme["topics"][number]> } {
  if (mode === "show") return { themes, outside_category: [] };
  const outside_category: Array<Theme["topics"][number]> = [];
  const kept = themes.map(theme => ({ ...theme, topics: theme.topics.filter(topic => {
    if (topic.category_reach?.mark !== "outside") return true;
    outside_category.push(topic);
    return false;
  }) })).filter(theme => theme.topics.length);
  return { themes: kept, outside_category };
}
