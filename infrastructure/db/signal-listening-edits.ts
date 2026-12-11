import type { Pool, PoolClient } from "pg";
import { signalListeningUnderFloorTopicsV1, type SignalListeningCatalogTopicV1, type SignalListeningCyclePolicyV1, type SignalListeningPurityTopicV1,
  type SignalListeningThemeV1 } from "@noisia/query-engine";
import { SignalLabelingError } from "./signal-labeling-runs";
import { signalListeningInternalsV1 as shared } from "./signal-listening-configuration";
import { signalListeningCycleInternalsV1 as cycles, SIGNAL_LISTENING_VALID_JOIN_SETTING_V1 } from "./signal-listening-cycle";
import { signalMentionKeptFilterJoinSqlV1, type SignalMentionKeptFiltersV1 } from "./signal-mention-attributes-store";
import { signalTopicCategoryMarkV1, signalTopicCategoryReachSqlV1, signalTopicThreadsSqlV1, splitSignalTopicsOutsideCategoryV1,
  type SignalTopicCategoryReachV1 } from "./signal-topic-category-mark";

/**
 * The reviewed map as people see it, and their corrections to it. A correction
 * is an appended row, never a rewrite: the latest one for a mention and a topic
 * wins over the classifier, and a merge folds one topic into another. No
 * correction is needed for anything to advance.
 */

type Database = Pick<Pool, "connect" | "query">;
type Queryable = Pick<PoolClient, "query">;
type Access = { database: Database; workspace_id: string; actor_user_id: string };
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu, topicKey = /^[a-z][a-z0-9_]{0,119}$/u;
function fail(code: string, status = 409): never { throw new SignalLabelingError(code, status); }

type FinalMap = { cycle_id: string; base_map_id: string; policy: SignalListeningCyclePolicyV1; completed_at: string; round_id: string; round_no: number;
  catalog: SignalListeningCatalogTopicV1[]; themes: SignalListeningThemeV1[];
  /** Topics folded into another one, by a person or by the last pass of the loop: source → the topic that holds its mentions now. */
  merged: Map<string, string> };
/**
 * The last finished discovery cycle of the brand, the merges its last pass asked for and the merges people made on its map.
 *
 * The reviewed map is read over the mentions of one map of mentions (`base_map_id`). A new load extends that map, and
 * the topics, their keys and the answers of every mention it already held are the same on the extension: the family
 * shares its reviewed map. So it is read over the map the brand listens on today when that one is of the family of the
 * map the loop ran on (the mentions the load brought are there, without a topic until they are asked), and over
 * `on_map_id` when the caller names a map of that family (a study counts on the map it was made on). A map of another
 * family is never read with this loop: then it is read over the map the loop ran on, as before.
 */
async function finalMap(client: Queryable, workspace_id: string, on_map_id: string | null = null): Promise<FinalMap | null> {
  const cycle = (await client.query<{ id: string; base_map_id: string; policy: SignalListeningCyclePolicyV1; completed_at: string }>(`SELECT cycle.id,cycle.policy,cycle.completed_at::text,
      CASE WHEN $2::uuid IS NULL THEN COALESCE((SELECT chosen.id FROM signal_mass_labeling_selections selection
            JOIN signal_mass_labeling_maps chosen ON chosen.workspace_id=selection.workspace_id AND chosen.id=selection.map_id
            WHERE selection.workspace_id=cycle.workspace_id AND COALESCE(chosen.family_map_id,chosen.id)=COALESCE(base.family_map_id,base.id)),cycle.base_map_id)
        WHEN EXISTS(SELECT 1 FROM signal_mass_labeling_maps asked WHERE asked.workspace_id=cycle.workspace_id AND asked.id=$2::uuid
            AND COALESCE(asked.family_map_id,asked.id)=COALESCE(base.family_map_id,base.id)) THEN $2::uuid
        ELSE cycle.base_map_id END base_map_id
    FROM signal_listening_cycles cycle JOIN signal_mass_labeling_maps base ON base.workspace_id=cycle.workspace_id AND base.id=cycle.base_map_id
    WHERE cycle.workspace_id=$1 AND cycle.status='completed' ORDER BY cycle.completed_at DESC LIMIT 1`, [workspace_id, on_map_id])).rows[0];
  if (!cycle) return null;
  const round = (await client.query<{ id: string; round_no: number; catalog: SignalListeningCatalogTopicV1[]; themes: SignalListeningThemeV1[];
    closing: Array<{ stays?: unknown; folded?: unknown }> | null }>(
    "SELECT id,round_no,catalog,themes,review->'closing_merges' closing FROM signal_listening_rounds WHERE cycle_id=$1 ORDER BY round_no DESC LIMIT 1", [cycle.id])).rows[0];
  if (!round) return null;
  const known = new Set(round.catalog.map(topic => topic.topic_key)), direct = new Map<string, string>();
  // What the classifier settled as one topic in the last pass comes first; a person's merge of the same topic replaces it.
  for (const item of Array.isArray(round.closing) ? round.closing : []) {
    if (typeof item.folded === "string" && typeof item.stays === "string" && item.folded !== item.stays && known.has(item.folded) && known.has(item.stays)) direct.set(item.folded, item.stays);
  }
  for (const row of (await client.query<{ source: string | null; target: string }>(`SELECT payload->>'source_topic_key' source,topic_key target FROM signal_listening_human_edits
    WHERE workspace_id=$1 AND operation='merge_topics' ORDER BY created_at,id`, [workspace_id])).rows) {
    // A later merge of the same topic replaces the earlier one.
    if (row.source && row.source !== row.target && known.has(row.source) && known.has(row.target)) direct.set(row.source, row.target);
  }
  const merged = new Map<string, string>();
  for (const source of direct.keys()) {
    let target = direct.get(source)!;
    for (let hop = 0; direct.has(target) && hop < 64; hop++) target = direct.get(target)!;
    if (target !== source && !direct.has(target)) merged.set(source, target);
  }
  // A topic a review or the rule folded into another is no longer in the catalog. What people corrected on it is read
  // as a correction on the topic that holds it now, or on the one a person later folded that one into.
  for (const topic of round.catalog) {
    for (const gone of topic.folded_keys ?? []) if (!known.has(gone) && !merged.has(gone)) merged.set(gone, merged.get(topic.topic_key) ?? topic.topic_key);
  }
  return { cycle_id: cycle.id, base_map_id: cycle.base_map_id, policy: cycle.policy, completed_at: cycle.completed_at, round_id: round.id, round_no: round.round_no,
    catalog: round.catalog, themes: round.themes, merged };
}
const pairs = (merged: Map<string, string>) => [[...merged.keys()], [...merged.values()]] as const;
/** Why a topic is outside the brand's subject: the loop read it so, or a person marked it, with the reason they gave. */
export type SignalListeningOutOfSubjectV1 = { by: "loop" | "person"; reason: string | null; at: string | null };
/**
 * The topics of the map that are outside the brand's subject. A topic the loop gave the domain `outside` is, unless a
 * person said it is not; any topic a person marked is. The last mark a person left on a topic is the one that counts,
 * so marking is undone by marking again. The mark is kept by topic key, across loops. Nothing is removed from the map.
 */
async function outOfSubject(client: Queryable, workspace_id: string, map: Pick<FinalMap, "catalog" | "merged">): Promise<Map<string, SignalListeningOutOfSubjectV1>> {
  const marks = new Map((await client.query<{ topic_key: string; outside: boolean | null; reason: string | null; at: string }>(
    `SELECT DISTINCT ON (topic_key) topic_key,(payload->>'outside')::boolean outside,payload->>'reason' reason,created_at::text at
     FROM signal_listening_human_edits WHERE workspace_id=$1 AND operation='set_topic_scope' ORDER BY topic_key,created_at DESC,id DESC`, [workspace_id])).rows
    .map(row => [row.topic_key, row]));
  const out = new Map<string, SignalListeningOutOfSubjectV1>();
  for (const topic of map.catalog) {
    if (map.merged.has(topic.topic_key)) continue;
    const mark = marks.get(topic.topic_key);
    if (mark ? mark.outside === true : topic.domain === "outside") out.set(topic.topic_key, mark ? { by: "person", reason: mark.reason, at: mark.at } : { by: "loop", reason: null, at: null });
  }
  return out;
}
/**
 * Who belongs to which topic once corrections are applied. Parameters: $1 the
 * workspace, $2 the map, $3 the round, $4 the approval threshold, $5 and $6 the
 * merged topics and where they went.
 */
const EFFECTIVE = `${cycles.VALID}, merged AS (SELECT * FROM unnest($5::text[],$6::text[]) folded(source,target)),
  latest AS (
    -- The last correction of each mention and topic, under the topic it was made on.
    SELECT DISTINCT ON (edit.root_id,edit.topic_key) edit.root_id,edit.topic_key,edit.operation
    FROM signal_listening_human_edits edit WHERE edit.workspace_id=$1 AND edit.operation IN('remove_label','add_label')
    ORDER BY edit.root_id,edit.topic_key,edit.created_at DESC,edit.id DESC),
  -- Members of a topic that was folded into another, with the corrections made on it while it stood alone:
  -- taking a mention out of it says nothing about the topic it was later folded into.
  folded_members AS (
    SELECT valid.root_id,valid.topic_key FROM valid JOIN merged ON merged.source=valid.topic_key
    WHERE valid.ok AND NOT EXISTS(SELECT 1 FROM latest WHERE latest.root_id=valid.root_id AND latest.topic_key=valid.topic_key)
    UNION
    SELECT latest.root_id,latest.topic_key FROM latest JOIN merged ON merged.source=latest.topic_key
    JOIN signal_mass_labeling_items item ON item.workspace_id=$1 AND item.map_id=$2 AND item.root_id=latest.root_id WHERE latest.operation='add_label'),
  classified AS (
    SELECT valid.root_id,valid.topic_key FROM valid WHERE valid.ok AND NOT EXISTS(SELECT 1 FROM merged WHERE merged.source=valid.topic_key)
    UNION
    SELECT folded_members.root_id,merged.target FROM folded_members JOIN merged ON merged.source=folded_members.topic_key),
  -- Corrections on a topic the map shows apply to all it holds, including what was folded into it.
  corrections AS (SELECT latest.root_id,latest.topic_key,latest.operation FROM latest WHERE NOT EXISTS(SELECT 1 FROM merged WHERE merged.source=latest.topic_key)),
  effective AS (
    SELECT classified.root_id,classified.topic_key,false by_person FROM classified
    WHERE NOT EXISTS(SELECT 1 FROM corrections WHERE corrections.root_id=classified.root_id AND corrections.topic_key=classified.topic_key)
    UNION ALL
    SELECT corrections.root_id,corrections.topic_key,true FROM corrections
    JOIN signal_mass_labeling_items item ON item.workspace_id=$1 AND item.map_id=$2 AND item.root_id=corrections.root_id WHERE corrections.operation='add_label')`;
/** Joins `member.root_id` to its mention and keeps the ones published in the period: whole days of the given time zone,
 * the rule the Topics page uses. Without dates nothing is joined. Its three parameters start at `first`.
 * A segment of the conversation other than `all` keeps the roots the base map (`$2`) filed under it, as the page does. */
type Period = { date_from: string | null; date_to: string | null; timezone: string };
type Segment = "all" | "conversation" | "advertising" | "hashtags";
const SEGMENTS: readonly Segment[] = ["all", "conversation", "advertising", "hashtags"];
function periodFilter(value: Period | undefined, first: number, segment: Segment = "all", attributes?: SignalMentionKeptFiltersV1): { join: string; params: unknown[] } {
  const period = value ?? { date_from: null, date_to: null, timezone: "UTC" }, date = /^\d{4}-\d{2}-\d{2}$/u;
  if ([period.date_from, period.date_to].some(item => item !== null && !date.test(item)) || !/^[A-Za-z0-9_+\-/]{1,64}$/u.test(period.timezone)
    || !SEGMENTS.includes(segment)) fail("listening_request_invalid", 422);
  // The value is one of the four above, never text from the request.
  // The country and the label kept for each mention of the base map (`$2`): by default what names the category in
  // passing or in another sense is left out, as on the other pages. Its values are a closed set too.
  let kept: string;
  try { kept = signalMentionKeptFilterJoinSqlV1({ map: "$2", root: "member.root_id" }, attributes); } catch { fail("listening_request_invalid", 422); }
  const filed = `${segment === "all" ? "" : `JOIN signal_mass_labeling_root_segments filed ON filed.workspace_id=$1 AND filed.map_id=$2 AND filed.root_id=member.root_id
    AND filed.conversation_segment='${segment}'`} ${kept}`.trim();
  if (period.date_from === null && period.date_to === null) return { join: filed, params: [] };
  const from = "$" + first, to = "$" + (first + 1), zone = "$" + (first + 2);
  return { params: [period.date_from, period.date_to, period.timezone], join: `${filed} JOIN mentions mention ON mention.workspace_id=$1 AND mention.id=member.root_id
    AND (${from}::date IS NULL OR mention.published_at>=(${from}::date::timestamp AT TIME ZONE ${zone}::text))
    AND (${to}::date IS NULL OR mention.published_at<((${to}::date+1)::timestamp AT TIME ZONE ${zone}::text))` };
}

/** For a study that widens its cut with the topics of the category: the reviewed map, and who belongs where in it once
 * people's corrections and merges are applied, read exactly as this page reads them. */
export const signalListeningEditsInternalsV1 = { finalMap, EFFECTIVE, pairs, outOfSubject };

export type SignalListeningMapV1 = {
  contract_version: "signal-listening-map-v1"; workspace_id: string; cycle_id: string | null; round: number | null; completed_at: string | null;
  /** Whether this person may correct mentions and merge topics. */
  can_edit: boolean;
  themes: Array<{ theme_key: string | null; name: { original: string; en: string; es: string } | null;
    topics: Array<{ topic_key: string; name: { original: string; en: string; es: string }; definition: { original: string; en: string; es: string };
      domain: "category" | "adjacent" | "outside"; mentions: number;
      /** Outside the brand's subject, and who says so: a study leaves out the mentions the map places only in such
       * topics. Null when the topic is of the subject. The topic and its mentions stay on the map either way. */
      out_of_subject: SignalListeningOutOfSubjectV1 | null;
      /** How many mentions the topic holds on the whole map and how many of them name the category, with the mark
       * that follows: `outside` when almost none does, `review` when few do. Counted on every member of the topic,
       * whatever period or filter the page was read for, so the mark does not move with them. */
      category_reach: SignalTopicCategoryReachV1;
      /** Probable members: below the confirmation line, kept and not counted in `mentions`. */
      probable_mentions: number;
      /** Topics a person folded into this one. */
      merged_from: string[];
      /** The loop found that the topic's own members clearly do not fit the wording it has: how many of its members were
       * judged, how many fit, and in which round. It is a mark for the team, never a reason to hide the topic. */
      under_floor?: { judged: number; yes: number; measured_in_round: number } }> }>;
  /** The topics marked `outside` (almost none of their mentions names the category), taken out of their themes and
   * listed here with everything a topic carries. Empty when the map was read with `outside_category: "show"`, which
   * leaves them in their themes. Nothing is removed from the map either way. */
  outside_category: SignalListeningMapV1["themes"][number]["topics"];
};
/**
 * The topics of a finished loop's map that are under the floor, by what its rounds read: the loop found that their own
 * members clearly do not fit the wording they have now. The rounds are only read when one of them marked a topic: most
 * maps have none, and a round carries its whole map.
 *
 * Only for a person who may edit topics. The mark carries how many posts a judge read and how many fit: nobody outside
 * the team sees samples or a judge's counts, so for anyone else nothing is read and nothing is returned.
 */
export async function readSignalListeningUnderFloorV1(client: Queryable, map: { cycle_id: string; catalog: SignalListeningCatalogTopicV1[]; policy: SignalListeningCyclePolicyV1 },
  caps: { can_edit_topics: boolean }) {
  const rule = map.policy.purity?.under_floor;
  if (!caps.can_edit_topics || !rule) return new Map<string, ReturnType<typeof signalListeningUnderFloorTopicsV1>[number]>();
  const readings = (await client.query<{ round_no: number; catalog: SignalListeningCatalogTopicV1[]; purity_topics: SignalListeningPurityTopicV1[] | null }>(
    `SELECT round_no,catalog,evidence#>'{purity,topics}' purity_topics FROM signal_listening_rounds WHERE cycle_id=$1
       AND EXISTS(SELECT 1 FROM signal_listening_rounds marked CROSS JOIN LATERAL jsonb_array_elements(COALESCE(marked.evidence#>'{purity,topics}','[]'::jsonb)) read
         WHERE marked.cycle_id=$1 AND read ? 'under_floor') ORDER BY round_no`, [map.cycle_id])).rows;
  // The English wording is the one every topic has, whatever language its classifier is asked in. The loop compares the
  // wording in that language instead; both agree as long as a redefinition rewrites every language of a topic, as it does.
  return new Map(signalListeningUnderFloorTopicsV1({ rounds: readings, catalog: map.catalog, language: "en", min_judged: rule.min_judged }).map(topic => [topic.topic_key, topic]));
}
/** The map of the last finished discovery cycle: themes, their topics and how many mentions each holds after people's corrections. */
export async function readSignalListeningMapV1(access: Access & {
  /** Counts only mentions published in this period (dates of the given time zone). Without it, all of them. */
  period?: Period;
  /** Counts only mentions of this segment of the conversation. Without it, all of them. */
  segment?: Segment;
  /** Counts only mentions of these countries and with these labels of «about the category». Without it, every country,
   * and every label but «in passing» and «another sense»: what the other pages show by default. */
  attributes?: SignalMentionKeptFiltersV1;
  /** `hide` (the default) lists apart the topics almost none of whose mentions names the category; `show` leaves them
   * in their themes. */
  outside_category?: "hide" | "show" }): Promise<SignalListeningMapV1> {
  if (access.outside_category !== undefined && access.outside_category !== "hide" && access.outside_category !== "show") fail("listening_request_invalid", 422);
  const counted = periodFilter(access.period, 7, access.segment, access.attributes), probablyCounted = periodFilter(access.period, 8, access.segment, access.attributes);
  return shared.transaction(access.database, async client => {
    await client.query("SET TRANSACTION READ ONLY");
    // Every read below joins the answers of the whole map: see the note on the setting.
    await client.query(SIGNAL_LISTENING_VALID_JOIN_SETTING_V1);
    const caps = await shared.authorize(client, access, "view");
    const empty: SignalListeningMapV1 = { contract_version: "signal-listening-map-v1", workspace_id: access.workspace_id, cycle_id: null, round: null, completed_at: null,
      can_edit: caps.can_edit_topics, themes: [], outside_category: [] };
    const map = await finalMap(client, access.workspace_id);
    if (!map) return empty;
    // One read of the map's members gives both what the page counts of each topic (its period, segment and filters) and
    // the reach of the topic on the whole map (every member, and how many name the category), which its mark follows.
    const counts = (await client.query<{ topic_key: string; mentions: number; members: number; naming: number }>(`WITH ${EFFECTIVE},
      counted AS (SELECT member.topic_key,count(*)::int mentions FROM effective member ${counted.join} GROUP BY 1),
      reach AS (${signalTopicCategoryReachSqlV1({ members: "effective", workspace: "$1" })})
      SELECT topic_key,COALESCE(counted.mentions,0) mentions,COALESCE(reach.mentions,0) members,COALESCE(reach.naming,0) naming FROM counted FULL JOIN reach USING(topic_key)`,
      [access.workspace_id, map.base_map_id, map.round_id, map.policy.approval, ...pairs(map.merged), ...counted.params])).rows;
    const volumes = new Map(counts.map(row => [row.topic_key, row.mentions]));
    // Probable: below the confirmation line, not a member of the topic, and not something a person already corrected there.
    const probable = new Map(map.policy.probable === undefined ? [] : (await client.query<{ topic_key: string; mentions: number }>(`WITH ${EFFECTIVE}
      SELECT COALESCE(merged.target,member.topic_key) topic_key,count(DISTINCT member.root_id)::int mentions FROM valid member LEFT JOIN merged ON merged.source=member.topic_key
      ${probablyCounted.join}
      WHERE NOT member.ok AND member.probability>=$7::real
        AND NOT EXISTS(SELECT 1 FROM effective WHERE effective.root_id=member.root_id AND effective.topic_key=COALESCE(merged.target,member.topic_key))
        AND NOT EXISTS(SELECT 1 FROM latest WHERE latest.root_id=member.root_id AND latest.topic_key IN(member.topic_key,COALESCE(merged.target,member.topic_key))) GROUP BY 1`,
      [access.workspace_id, map.base_map_id, map.round_id, map.policy.approval, ...pairs(map.merged), map.policy.probable, ...probablyCounted.params])).rows
      .map(row => [row.topic_key, row.mentions]));
    const under = await readSignalListeningUnderFloorV1(client, map, caps), outside = await outOfSubject(client, access.workspace_id, map);
    const reach = new Map(counts.map(row => [row.topic_key, { mentions: row.members, naming: row.naming }]));
    const reachOf = (topic_key: string): SignalTopicCategoryReachV1 => {
      const row = reach.get(topic_key) ?? { mentions: 0, naming: 0 };
      return { ...row, mark: signalTopicCategoryMarkV1(row) };
    };
    const names = new Map(map.themes.map(item => [item.theme_key, item.name]));
    const grouped = new Map<string | null, SignalListeningMapV1["themes"][number]>();
    for (const topic of map.catalog) {
      if (map.merged.has(topic.topic_key)) continue;
      const theme_key = topic.theme_key !== null && names.has(topic.theme_key) ? topic.theme_key : null;
      if (!grouped.has(theme_key)) grouped.set(theme_key, { theme_key, name: theme_key === null ? null : names.get(theme_key)!, topics: [] });
      const { original, en, es } = topic.localization;
      grouped.get(theme_key)!.topics.push({ topic_key: topic.topic_key, name: { original: original.name, en: en.name, es: es.name },
        definition: { original: original.definition, en: en.definition, es: es.definition }, domain: topic.domain, mentions: volumes.get(topic.topic_key) ?? 0,
        out_of_subject: outside.get(topic.topic_key) ?? null, category_reach: reachOf(topic.topic_key),
        probable_mentions: probable.get(topic.topic_key) ?? 0,
        merged_from: [...map.merged].filter(([, target]) => target === topic.topic_key).map(([source]) => source).sort(),
        ...(under.has(topic.topic_key) ? { under_floor: { judged: under.get(topic.topic_key)!.judged, yes: under.get(topic.topic_key)!.yes,
          measured_in_round: under.get(topic.topic_key)!.measured_in_round } } : {}) });
    }
    const total = (item: SignalListeningMapV1["themes"][number]) => item.topics.reduce((sum, topic) => sum + topic.mentions, 0);
    const themes = [...grouped.values()].map(item => ({ ...item, topics: item.topics.sort((a, b) => b.mentions - a.mentions || a.topic_key.localeCompare(b.topic_key)) }))
      .sort((a, b) => Number(a.theme_key === null) - Number(b.theme_key === null) || total(b) - total(a));
    return { ...empty, cycle_id: map.cycle_id, round: map.round_no, completed_at: map.completed_at,
      ...splitSignalTopicsOutsideCategoryV1(themes, access.outside_category ?? "hide") };
  });
}

export type SignalListeningTopicThreadsV1 = { contract_version: "signal-listening-topic-threads-v1"; workspace_id: string;
  topics: Array<{ topic_key: string; mentions: number;
    /** How many publications its mentions hang from (a mention that is not a comment is one of its own), and how many
     * of its mentions the three largest hold. */
    threads: number; top_threads_mentions: number }> };
/** The topics of the map by the publications their mentions hang from: a datum to show beside a topic («it comes from
 * 3 publications»). It reads the publication of every mention of the map, so it is read apart from the map itself. */
export async function readSignalListeningTopicThreadsV1(access: Access): Promise<SignalListeningTopicThreadsV1> {
  return shared.transaction(access.database, async client => {
    await client.query("SET TRANSACTION READ ONLY");
    await client.query(SIGNAL_LISTENING_VALID_JOIN_SETTING_V1);
    await shared.authorize(client, access, "view");
    const map = await finalMap(client, access.workspace_id);
    if (!map) return { contract_version: "signal-listening-topic-threads-v1", workspace_id: access.workspace_id, topics: [] };
    const topics = (await client.query<SignalListeningTopicThreadsV1["topics"][number]>(`WITH ${EFFECTIVE}
      ${signalTopicThreadsSqlV1({ members: "effective", workspace: "$1" })} ORDER BY 2 DESC,1`,
      [access.workspace_id, map.base_map_id, map.round_id, map.policy.approval, ...pairs(map.merged)])).rows;
    return { contract_version: "signal-listening-topic-threads-v1", workspace_id: access.workspace_id, topics };
  });
}

export type SignalListeningMentionTopicsV1 = {
  contract_version: "signal-listening-mention-topics-v1"; workspace_id: string; cycle_id: string | null; base_map_id: string | null;
  /** The confirmation line and the start of the probable band the rows were read with. */
  approval: number | null; probable: number | null;
  rows: Array<{ root_id: string; topic_key: string; level: "confirmed" | "probable";
    /** The classifier's probability; 1 or 0 where it chose between two topics; null where only a person put the mention there. */
    probability: number | null; by_person: boolean }>;
};
/** What the reviewed map says of every mention, for a complete export: the topics that hold it and the ones in the
 * probable band, after merges and corrections, as the map counts them. It reads no text. */
export async function readSignalListeningMentionTopicsV1(access: Access): Promise<SignalListeningMentionTopicsV1> {
  return shared.transaction(access.database, async client => {
    await client.query("SET TRANSACTION READ ONLY");
    await client.query(SIGNAL_LISTENING_VALID_JOIN_SETTING_V1);
    await shared.authorize(client, access, "view");
    const map = await finalMap(client, access.workspace_id);
    const empty: SignalListeningMentionTopicsV1 = { contract_version: "signal-listening-mention-topics-v1", workspace_id: access.workspace_id,
      cycle_id: null, base_map_id: null, approval: null, probable: null, rows: [] };
    if (!map) return empty;
    const probable = map.policy.probable ?? map.policy.approval, base = [access.workspace_id, map.base_map_id, map.round_id, map.policy.approval];
    // Three plain reads joined here: one statement that anti-joins the map against itself does not finish on a large brand.
    const members = (await client.query<{ root_id: string; topic_key: string; by_person: boolean }>(
      `WITH ${EFFECTIVE} SELECT root_id,topic_key,by_person FROM effective`, [...base, ...pairs(map.merged)])).rows;
    const answers = (await client.query<{ root_id: string; topic_key: string; probability: number; ok: boolean }>(
      `WITH ${cycles.VALID} SELECT root_id,topic_key,probability::float8 probability,ok FROM valid WHERE ok OR probability>=$5::real`, [...base, probable])).rows;
    const corrected = new Set((await client.query<{ root_id: string; topic_key: string }>(`SELECT DISTINCT root_id,topic_key FROM signal_listening_human_edits
      WHERE workspace_id=$1 AND operation IN('remove_label','add_label')`, [access.workspace_id])).rows.map(row => `${row.root_id}|${row.topic_key}`));
    const now = (topic_key: string) => map.merged.get(topic_key) ?? topic_key, key = (root_id: string, topic_key: string) => `${root_id}|${topic_key}`;
    const best = new Map<string, number>(), below = new Map<string, { root_id: string; topic_key: string; probability: number }>();
    for (const answer of answers) {
      const topic_key = now(answer.topic_key), id = key(answer.root_id, topic_key);
      if ((best.get(id) ?? -1) < answer.probability) best.set(id, answer.probability);
      // Probable, as the map counts it: below the line and not something a person already corrected there.
      if (!answer.ok && !corrected.has(key(answer.root_id, answer.topic_key)) && !corrected.has(id)
        && (below.get(id)?.probability ?? -1) < answer.probability) below.set(id, { root_id: answer.root_id, topic_key, probability: answer.probability });
    }
    const confirmed = new Set(members.map(member => key(member.root_id, member.topic_key)));
    const rows: SignalListeningMentionTopicsV1["rows"] = [
      ...members.map(member => ({ root_id: member.root_id, topic_key: member.topic_key, level: "confirmed" as const,
        probability: best.get(key(member.root_id, member.topic_key)) ?? null, by_person: member.by_person })),
      // A mention the topic already holds is not also probable in it.
      ...[...below].filter(([id]) => !confirmed.has(id)).map(([, row]) => ({ ...row, level: "probable" as const, by_person: false }))];
    return { ...empty, cycle_id: map.cycle_id, base_map_id: map.base_map_id, approval: map.policy.approval, probable: map.policy.probable ?? null, rows };
  });
}

export type SignalListeningTopicMentionsV1 = {
  contract_version: "signal-listening-topic-mentions-v1"; workspace_id: string; topic_key: string; total: number;
  mentions: Array<{ root_id: string; text: string; url: string | null; platform: string | null; published_at: string | null;
    /** True when a person put this mention in the topic. */
    by_person: boolean }>;
};
/** Some mentions of one topic, so a person can read them and correct them. The ones a person added come first. */
export async function readSignalListeningTopicMentionsV1(access: Access & { topic_key: string; limit?: number;
  /** `probable` lists the members below the confirmation line instead of the confirmed ones. */
  level?: "confirmed" | "probable";
  /** The same period, segment and filters the map was read for. */
  period?: Period; segment?: Segment; attributes?: SignalMentionKeptFiltersV1 }): Promise<SignalListeningTopicMentionsV1> {
  const limit = access.limit ?? 30, level = access.level ?? "confirmed", when = periodFilter(access.period, 9, access.segment, access.attributes);
  if (!topicKey.test(access.topic_key) || !Number.isSafeInteger(limit) || limit < 1 || limit > 100) fail("listening_request_invalid", 422);
  return shared.transaction(access.database, async client => {
    await client.query("SET TRANSACTION READ ONLY");
    await shared.authorize(client, access, "view");
    const map = await finalMap(client, access.workspace_id);
    if (!map || map.merged.has(access.topic_key) || !map.catalog.some(topic => topic.topic_key === access.topic_key)) fail("listening_topic_unavailable", 404);
    // Only this topic and the ones folded into it are read: the whole map is not needed to show one topic.
    const keys = [access.topic_key, ...[...map.merged].filter(([, target]) => target === access.topic_key).map(([source]) => source)];
    const rows = (await client.query<SignalListeningTopicMentionsV1["mentions"][number] & { total: number }>(`WITH answered AS (
        -- Where the classifier was asked to choose between two topics for a post, that choice is the answer.
        SELECT answer.root_id,topic.topic_key,max(CASE WHEN decided.belongs IS NULL THEN answer.probability WHEN decided.belongs THEN 1::real ELSE 0::real END) probability
        FROM signal_listening_round_topics topic
        JOIN signal_listening_answers answer ON answer.question_id=topic.question_id AND answer.workspace_id=$1
        JOIN signal_mass_labeling_items item ON item.map_id=$2 AND item.workspace_id=$1 AND item.root_id=answer.root_id
          AND answer.input_sha=decode(substr(item.input_digest,8),'hex')
        LEFT JOIN signal_listening_answer_overrides decided ON decided.cycle_id=(SELECT scoped.cycle_id FROM signal_listening_rounds scoped WHERE scoped.id=$3) AND decided.question_id=topic.question_id AND decided.root_id=answer.root_id AND decided.input_sha=answer.input_sha
        WHERE topic.round_id=$3 AND topic.topic_key=ANY($5::text[]) GROUP BY 1,2),
      latest AS (SELECT DISTINCT ON (root_id,topic_key) root_id,topic_key,operation FROM signal_listening_human_edits
        WHERE workspace_id=$1 AND topic_key=ANY($5::text[]) AND operation IN('remove_label','add_label') ORDER BY root_id,topic_key,created_at DESC,id DESC),
      -- Confirmed through this topic or one folded into it. A correction made on a folded topic applies to that topic alone.
      members AS (
        SELECT answered.root_id FROM answered WHERE answered.probability>=$4::real AND (answered.topic_key=$8
          OR NOT EXISTS(SELECT 1 FROM latest WHERE latest.root_id=answered.root_id AND latest.topic_key=answered.topic_key))
        -- A mention a person added to a folded topic counts only while it is in the map being read.
        UNION SELECT latest.root_id FROM latest
        JOIN signal_mass_labeling_items item ON item.workspace_id=$1 AND item.map_id=$2 AND item.root_id=latest.root_id
        WHERE latest.topic_key<>$8 AND latest.operation='add_label'),
      classified AS (
        SELECT members.root_id FROM members WHERE $7::real IS NULL
        UNION ALL
        -- Probable: no question of the topic reaches the line, some reaches the lower one, and nobody corrected it.
        SELECT answered.root_id FROM answered WHERE $7::real IS NOT NULL GROUP BY 1
        HAVING max(answered.probability)<$4::real AND max(answered.probability)>=$7::real
          AND NOT EXISTS(SELECT 1 FROM members WHERE members.root_id=answered.root_id)
          AND NOT EXISTS(SELECT 1 FROM latest WHERE latest.root_id=answered.root_id)),
      corrections AS (SELECT root_id,operation FROM latest WHERE topic_key=$8),
      effective AS (
        SELECT root_id,false by_person FROM classified WHERE NOT EXISTS(SELECT 1 FROM corrections WHERE corrections.root_id=classified.root_id)
        UNION ALL SELECT corrections.root_id,true FROM corrections
        JOIN signal_mass_labeling_items item ON item.workspace_id=$1 AND item.map_id=$2 AND item.root_id=corrections.root_id
        WHERE corrections.operation='add_label' AND $7::real IS NULL),
      -- The few that are shown are chosen first; texts and links are read only for them.
      chosen AS MATERIALIZED (SELECT member.root_id,member.by_person,count(*) OVER()::int total FROM effective member ${when.join}
        ORDER BY member.by_person DESC,md5(member.root_id::text) LIMIT $6)
      SELECT chosen.root_id,chosen.by_person,chosen.total,left(item.text,600) text,mention.url,mention.platform,mention.published_at::text
      FROM chosen JOIN signal_mass_labeling_items item ON item.workspace_id=$1 AND item.map_id=$2 AND item.root_id=chosen.root_id
      JOIN mentions mention ON mention.workspace_id=$1 AND mention.id=chosen.root_id
      ORDER BY chosen.by_person DESC,md5(chosen.root_id::text)`,
      [access.workspace_id, map.base_map_id, map.round_id, map.policy.approval, keys, limit, level === "probable" ? map.policy.probable ?? map.policy.approval : null,
        access.topic_key, ...when.params])).rows;
    return { contract_version: "signal-listening-topic-mentions-v1", workspace_id: access.workspace_id, topic_key: access.topic_key, total: rows[0]?.total ?? 0,
      mentions: rows.map(({ total: _total, ...row }) => row) };
  });
}

export type SignalListeningHumanEditV1 = { operation: "remove_label"; topic_key: string; root_id: string }
  | { operation: "move_label"; root_id: string; from_topic_key: string; to_topic_key: string }
  | { operation: "merge_topics"; source_topic_key: string; target_topic_key: string }
  /** Marks a topic as outside the brand's subject, or takes the mark back (`outside: false`, which also brings back a
   * topic the loop read as outside). With a reason, for instance that the brief leaves it out. */
  | { operation: "set_topic_scope"; topic_key: string; outside: boolean; reason?: string }
  /** The same for every topic the map shows under a theme. */
  | { operation: "set_theme_scope"; theme_key: string; outside: boolean; reason?: string };
type Applied = SignalListeningHumanEditV1["operation"];
/**
 * Records a correction by a person: take a mention out of a topic, move it to
 * another one, or fold a topic into another. Corrections are appended; the map
 * and its numbers are read with them applied, and later discovery cycles leave
 * a merged topic as the person left it.
 */
export async function applySignalListeningHumanEditV1(access: Access & { edit: SignalListeningHumanEditV1;
  /** The key of this attempt. The same key again, after an answer that was lost, finds the correction made and adds nothing. */
  intent_key?: string }) {
  const { edit } = access, intent = access.intent_key;
  if (intent !== undefined && (typeof intent !== "string" || intent.length < 8 || intent.length > 200)) fail("listening_edit_invalid", 422);
  return shared.transaction(access.database, async client => {
    await shared.lock(client, access.workspace_id);
    await shared.authorize(client, access, "edit");
    // A correction is appended and the latest wins, so adding it twice would put it after what someone else corrected
    // in between. A repeated attempt is recognised by its key and answered with what the first one did.
    if (intent) {
      const made = (await client.query<{ applied: string | null }>(`SELECT payload->>'applied' applied FROM signal_listening_human_edits
        WHERE workspace_id=$1 AND created_by_user_id=$2 AND payload->>'intent_key'=$3 ORDER BY created_at,id LIMIT 1`, [access.workspace_id, access.actor_user_id, intent])).rows[0];
      if (made?.applied) return { applied: made.applied as Applied };
    }
    const map = await finalMap(client, access.workspace_id);
    if (!map) fail("listening_map_required");
    // Only topics the map shows today can be corrected: one that was folded into another is no longer there.
    const shown = (key: string) => topicKey.test(key) && !map.merged.has(key) && map.catalog.some(topic => topic.topic_key === key);
    const insert = (operation: string, topic_key: string, root_id: string | null, payload: Record<string, unknown>) => client.query(
      "INSERT INTO signal_listening_human_edits(workspace_id,operation,topic_key,root_id,payload,created_by_user_id) VALUES($1,$2,$3,$4,$5::jsonb,$6)",
      [access.workspace_id, operation, topic_key, root_id, JSON.stringify({ ...payload, cycle_id: map.cycle_id, applied: edit.operation, ...(intent ? { intent_key: intent } : {}) }),
        access.actor_user_id]);
    if (edit.operation === "set_topic_scope" || edit.operation === "set_theme_scope") {
      const reason = edit.reason === undefined ? null : typeof edit.reason === "string" && edit.reason.trim().length > 0 && edit.reason.length <= 400 ? edit.reason.trim() : fail("listening_edit_invalid", 422);
      if (typeof edit.outside !== "boolean") fail("listening_edit_invalid", 422);
      // A theme is marked topic by topic: the mark lives on the topic, so it follows the topic to another theme.
      const under = edit.operation === "set_topic_scope" ? (shown(edit.topic_key) ? [edit.topic_key] : [])
        : topicKey.test(edit.theme_key) ? map.catalog.filter(topic => topic.theme_key === edit.theme_key && shown(topic.topic_key)).map(topic => topic.topic_key).sort() : [];
      if (!under.length) fail("listening_edit_invalid", 422);
      // On a theme the mark touches only what it changes, so taking it back leaves the theme as it was: marking skips
      // the topics already outside, and taking the mark back only undoes what a person marked. A topic the loop read as
      // outside stays so; bringing that one back is said of the topic itself.
      const now = edit.operation === "set_theme_scope" ? await outOfSubject(client, access.workspace_id, map) : null;
      const keys = !now ? under : under.filter(key => edit.outside ? !now.has(key) : now.get(key)?.by === "person");
      for (const key of keys) await insert("set_topic_scope", key, null, { outside: edit.outside, ...(reason ? { reason } : {}), ...(edit.operation === "set_theme_scope" ? { theme_key: edit.theme_key } : {}) });
      return { applied: edit.operation, topics: keys.length };
    }
    if (edit.operation === "merge_topics") {
      // A retried click after a lost answer finds the merge done: that is a success, not an error.
      if (map.merged.get(edit.source_topic_key) === edit.target_topic_key) return { applied: "merge_topics" as const };
      if (edit.source_topic_key === edit.target_topic_key || !shown(edit.source_topic_key) || !shown(edit.target_topic_key)) fail("listening_edit_invalid", 422);
      await insert("merge_topics", edit.target_topic_key, null, { source_topic_key: edit.source_topic_key });
      return { applied: "merge_topics" as const };
    }
    if (!uuid.test(edit.root_id) || !(await client.query("SELECT 1 FROM signal_mass_labeling_items WHERE workspace_id=$1 AND map_id=$2 AND root_id=$3",
      [access.workspace_id, map.base_map_id, edit.root_id])).rows.length) fail("listening_edit_invalid", 422);
    if (edit.operation === "remove_label") {
      if (!shown(edit.topic_key)) fail("listening_edit_invalid", 422);
      await insert("remove_label", edit.topic_key, edit.root_id, {});
      return { applied: "remove_label" as const };
    }
    if (edit.from_topic_key === edit.to_topic_key || !shown(edit.from_topic_key) || !shown(edit.to_topic_key)) fail("listening_edit_invalid", 422);
    // A move is the two corrections together: out of one topic and into the other.
    await insert("remove_label", edit.from_topic_key, edit.root_id, { moved_to: edit.to_topic_key });
    await insert("add_label", edit.to_topic_key, edit.root_id, { moved_from: edit.from_topic_key });
    return { applied: "move_label" as const };
  });
}
