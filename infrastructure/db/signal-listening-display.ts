import { publishedTopicFacts } from "./signal-topic-delta";
import {mapStatusAfterAccess} from "./signal-map-status";
import { topicFactStamp } from "./signal-topic-facts";
import type { Pool, PoolClient } from "pg";
import { mapHandle, listeningWords } from "./signal-listening-public";
import { SIGNAL_LISTENING_RIGHTS_SQL_V1 as displayRights } from "./signal-workspace-topics-serving";
import { SignalLabelingError } from "./signal-labeling-runs";
import { signalListeningInternalsV1 as shared } from "./signal-listening-configuration";
import { SIGNAL_LISTENING_VALID_JOIN_SETTING_V1 } from "./signal-listening-cycle";
import { signalMentionKeptFilterJoinSqlV1, type SignalMentionKeptFiltersV1 } from "./signal-mention-attributes-store";
import { signalListeningEditsInternalsV1, readSignalListeningUnderFloorV1, applySignalListeningHumanEditV1,
  type SignalListeningMapV1, type SignalListeningHumanEditV1, type SignalListeningTopicMentionsV1 } from "./signal-listening-edits";
export { listeningMapForReaderV1 } from "./signal-listening-public";

const { finalMap, EFFECTIVE, pairs, outOfSubject } = signalListeningEditsInternalsV1;
type FinalMap = NonNullable<Awaited<ReturnType<typeof finalMap>>>;
type Queryable = Pick<PoolClient, "query">;
type Access = { database: Pick<Pool, "connect" | "query">; workspace_id: string; actor_user_id: string };
function fail(code: string, status = 409): never { throw new SignalLabelingError(code, status); }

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

const metrics = `JOIN root_rights allowed ON allowed.root_id=member.root_id AND allowed.metrics
  JOIN mentions visible ON visible.id=member.root_id AND visible.workspace_id=$1
    AND visible.canonical_mention_id=visible.id AND visible.inclusion_status='included'`;

/** The map of the last finished discovery cycle: themes, their topics and how many mentions each holds after people's corrections. */
export async function readSignalDisplayMapV1(access: Access & {
  team: boolean;
  /** Counts only mentions published in this period (dates of the given time zone). Without it, all of them. */
  period?: Period;
  /** Counts only mentions of this segment of the conversation. Without it, all of them. */
  segment?: Segment;
  /** Counts only mentions of these countries and with these labels of «about the category». Without it, every country,
   * and every label but «in passing» and «another sense»: what the other pages show by default. */
  attributes?: SignalMentionKeptFiltersV1 }): Promise<SignalListeningMapV1> {
  const counted = periodFilter(access.period, 7, access.segment, access.attributes), probablyCounted = periodFilter(access.period, 8, access.segment, access.attributes);
  return shared.transaction(access.database, async client => {
    await client.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY");
    // Every read below joins the answers of the whole map: see the note on the setting.
    await client.query(SIGNAL_LISTENING_VALID_JOIN_SETTING_V1);
    await client.query("SET LOCAL jit=off");
    const caps = await shared.authorize(client, access, "view");
    const empty: SignalListeningMapV1 = { contract_version: "signal-listening-map-v1", workspace_id: access.workspace_id, cycle_id: null, round: null, completed_at: null,
      can_edit: caps.can_edit_topics, themes: [] };
    const map = await finalMap(client, access.workspace_id);
    if (!map) return {...empty,map_status:await mapStatusAfterAccess(client,access.workspace_id)};
    const volumes = new Map((await client.query<{ topic_key: string; mentions: number }>(`WITH ${EFFECTIVE}, ${displayRights}
      SELECT member.topic_key,count(*)::int mentions FROM effective member ${metrics} ${counted.join} GROUP BY 1`,
      [access.workspace_id, map.base_map_id, map.round_id, map.policy.approval, ...pairs(map.merged), ...counted.params])).rows.map(row => [row.topic_key, row.mentions]));
    // Probable: below the confirmation line, not a member of the topic, and not something a person already corrected there.
    const probable = new Map(!access.team || map.policy.probable === undefined ? [] : (await client.query<{ topic_key: string; mentions: number }>(`WITH ${EFFECTIVE}, ${displayRights}
      SELECT COALESCE(merged.target,member.topic_key) topic_key,count(DISTINCT member.root_id)::int mentions FROM valid member LEFT JOIN merged ON merged.source=member.topic_key
      ${metrics} ${probablyCounted.join}
      WHERE NOT member.ok AND member.probability>=$7::real
        AND NOT EXISTS(SELECT 1 FROM effective WHERE effective.root_id=member.root_id AND effective.topic_key=COALESCE(merged.target,member.topic_key))
        AND NOT EXISTS(SELECT 1 FROM latest WHERE latest.root_id=member.root_id AND latest.topic_key IN(member.topic_key,COALESCE(merged.target,member.topic_key))) GROUP BY 1`,
      [access.workspace_id, map.base_map_id, map.round_id, map.policy.approval, ...pairs(map.merged), map.policy.probable, ...probablyCounted.params])).rows
      .map(row => [row.topic_key, row.mentions]));
    const under = await readSignalListeningUnderFloorV1(client, map, { can_edit_topics: access.team && caps.can_edit_topics }), outside = await outOfSubject(client, access.workspace_id, map);
    const names = new Map(map.themes.map(item => [item.theme_key, item.name]));
    const grouped = new Map<string | null, SignalListeningMapV1["themes"][number]>();
    for (const topic of map.catalog) {
      if (map.merged.has(topic.topic_key)) continue;
      const theme_key = topic.theme_key !== null && names.has(topic.theme_key) ? topic.theme_key : null;
      if (!grouped.has(theme_key)) grouped.set(theme_key, { theme_key, name: theme_key === null ? null : names.get(theme_key)!, topics: [] });
      const { original, en, es } = topic.localization;
      grouped.get(theme_key)!.topics.push({ topic_key: topic.topic_key, name: { original: original.name, en: en.name, es: es.name },
        definition: { original: original.definition, en: en.definition, es: es.definition }, domain: topic.domain, mentions: volumes.get(topic.topic_key) ?? 0,
        out_of_subject: outside.get(topic.topic_key) ?? null,
        probable_mentions: probable.get(topic.topic_key) ?? 0,
        merged_from: [...map.merged].filter(([, target]) => target === topic.topic_key).map(([source]) => source).sort(),
        ...(under.has(topic.topic_key) ? { under_floor: { judged: under.get(topic.topic_key)!.judged, yes: under.get(topic.topic_key)!.yes,
          measured_in_round: under.get(topic.topic_key)!.measured_in_round } } : {}) });
    }
    const total = (item: SignalListeningMapV1["themes"][number]) => item.topics.reduce((sum, topic) => sum + topic.mentions, 0);
    const themes = [...grouped.values()].map(item => ({ ...item, topics: item.topics.sort((a, b) => b.mentions - a.mentions || a.topic_key.localeCompare(b.topic_key)) }))
      .sort((a, b) => Number(a.theme_key === null) - Number(b.theme_key === null) || total(b) - total(a));
    return { ...empty,map_status:"ready" as const, cycle_id: map.cycle_id, round: map.round_no, completed_at: map.completed_at, themes };
  });
}

export async function readSignalDisplayMentionsV1(access: Access & {
  topic_key: string; offset?: number; level?: "confirmed" | "probable";
  period?: Period; segment?: Segment; attributes?: SignalMentionKeptFiltersV1;
}): Promise<Pick<SignalListeningTopicMentionsV1, "total" | "mentions"> & { name: { en: string; es: string } }> {
  const offset = access.offset ?? 0;
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > 10_000_000) fail("listening_request_invalid", 422);
  const when = periodFilter(access.period, 10, access.segment, access.attributes);
  return shared.transaction(access.database, async client => {
    await client.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY");
    await client.query(SIGNAL_LISTENING_VALID_JOIN_SETTING_V1);
    await client.query("SET LOCAL jit=off");
    await shared.authorize(client, access, "view");
    const map = await finalMap(client, access.workspace_id);
    const topic = map?.catalog.find(item => mapHandle(access.workspace_id, "t", item.topic_key) === access.topic_key);
    if (!map || !topic || map.merged.has(topic.topic_key)) fail("listening_topic_unavailable", 404);
    const rows = (await client.query<SignalListeningTopicMentionsV1["mentions"][number] & { total: number }>(`
      WITH ${EFFECTIVE}, ${displayRights}, members AS (
        SELECT root_id,by_person FROM effective WHERE topic_key=$7 AND $8::real IS NULL
        UNION
        SELECT member.root_id,false FROM valid member LEFT JOIN merged ON merged.source=member.topic_key
        WHERE NOT member.ok AND member.probability>=$8::real AND COALESCE(merged.target,member.topic_key)=$7
          AND NOT EXISTS(SELECT 1 FROM effective WHERE effective.root_id=member.root_id AND effective.topic_key=$7)
          AND NOT EXISTS(SELECT 1 FROM latest WHERE latest.root_id=member.root_id AND latest.topic_key IN(member.topic_key,$7))),
      chosen AS MATERIALIZED (
        SELECT member.root_id,member.by_person,count(*) OVER()::int total FROM members member ${metrics} ${when.join}
        WHERE allowed.evidence ORDER BY member.by_person DESC,md5(member.root_id::text) LIMIT 30 OFFSET $9)
      SELECT chosen.root_id,chosen.by_person,chosen.total,left(item.text,600) text,mention.url,mention.platform,mention.published_at::text
      FROM chosen JOIN signal_mass_labeling_items item ON item.workspace_id=$1 AND item.map_id=$2 AND item.root_id=chosen.root_id
      JOIN mentions mention ON mention.workspace_id=$1 AND mention.id=chosen.root_id
      ORDER BY chosen.by_person DESC,md5(chosen.root_id::text)`,
      [access.workspace_id, map.base_map_id, map.round_id, map.policy.approval, ...pairs(map.merged), topic.topic_key,
        access.level === "probable" ? map.policy.probable ?? map.policy.approval : null, offset, ...when.params])).rows;
    return { name: listeningWords({ en: topic.localization.en.name, es: topic.localization.es.name }), total: rows[0]?.total ?? 0,
      mentions: rows.map(({ total: _total, ...row }) => ({ ...row, root_id: mapHandle(access.workspace_id, "m", row.root_id) })) };
  });
}

/** Resolve only references the editor can read. The existing writer takes the workspace lock, authorizes
 * the actor again and checks the current catalog and workspace before appending a correction. */
export async function applySignalDisplayEditV1(access: Access & { edit: SignalListeningHumanEditV1; intent_key?: string }) {
  const result = await shared.transaction(access.database, async client => {
    await client.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const caps = await shared.authorize(client, access, "view");
    if (!caps.can_edit_topics) fail("listening_forbidden", 403);
    if (access.intent_key) {
      const existing = (await client.query<{ applied: string }>(`SELECT payload->>'applied' applied FROM signal_listening_human_edits
        WHERE workspace_id=$1 AND created_by_user_id=$2 AND payload->>'intent_key'=$3 LIMIT 1`,
        [access.workspace_id, access.actor_user_id, access.intent_key])).rows[0];
      if (existing?.applied) return { applied: existing.applied };
    }
    const map = await finalMap(client, access.workspace_id);
    if (!map) fail("listening_map_required");
    return resolveEdit(client, access.workspace_id, map, access.edit);
  });
  if ("applied" in result) return result;
  return applySignalListeningHumanEditV1({ ...access, edit: result });
}

async function resolveEdit(client: Queryable, workspace: string, map: FinalMap, edit: SignalListeningHumanEditV1): Promise<SignalListeningHumanEditV1> {
  const topic = (ref: string) => map.catalog.find(item => mapHandle(workspace, "t", item.topic_key) === ref)?.topic_key ?? fail("listening_edit_invalid", 422);
  switch (edit.operation) {
    case "set_theme_scope":
      return { ...edit, theme_key: map.themes.find(item => mapHandle(workspace, "g", item.theme_key) === edit.theme_key)?.theme_key ?? fail("listening_edit_invalid", 422) };
    case "set_topic_scope": return { ...edit, topic_key: topic(edit.topic_key) };
    case "merge_topics": return { ...edit, source_topic_key: topic(edit.source_topic_key), target_topic_key: topic(edit.target_topic_key) };
    default: {
      const from = topic(edit.operation === "move_label" ? edit.from_topic_key : edit.topic_key);
      if ((await topicFactStamp(client, workspace, map))?.current) {
        const match = await client.query<{root_id:string}>(`SELECT root_id FROM ${publishedTopicFacts} AS published
          WHERE workspace_id=$1 AND map_id=$2 AND metrics AND evidence AND $3=ANY(topic_keys)
          AND 'm'||left(encode(sha256(convert_to($1::uuid::text||':m:'||root_id::text,'UTF8')),'hex'),32)=$4`,
          [workspace,map.base_map_id,from,edit.root_id]);
        const root_id = match.rows[0]?.root_id;
        if (!root_id) fail("listening_edit_invalid",422);
        return edit.operation === "move_label" ? { ...edit, root_id, from_topic_key:from, to_topic_key:topic(edit.to_topic_key) }
          : { ...edit, root_id, topic_key:from };
      }
      await client.query(SIGNAL_LISTENING_VALID_JOIN_SETTING_V1);
      await client.query("SET LOCAL jit=off");
      const root_id = (await client.query<{ root_id: string }>(`WITH ${EFFECTIVE}, ${displayRights}
        SELECT member.root_id FROM effective member ${metrics}
        WHERE allowed.evidence AND member.topic_key=$7
          AND 'm'||left(encode(sha256(convert_to($1::uuid::text||':m:'||member.root_id::text,'UTF8')),'hex'),32)=$8`,
        [workspace, map.base_map_id, map.round_id, map.policy.approval, ...pairs(map.merged), from, edit.root_id])).rows[0]?.root_id;
      if (!root_id) fail("listening_edit_invalid", 422);
      return edit.operation === "move_label" ? { ...edit, root_id, from_topic_key: from, to_topic_key: topic(edit.to_topic_key) }
        : { ...edit, root_id, topic_key: from };
    }
  }
}

export type SignalTopicDetailStatsV1 = {
  total: number; shareOfMap: number | null;
  daily: Array<{ date: string; value: number }>;
  platforms: Array<{ label: string; value: number }>;
};

/** One cut for all three numbers, the series and the platform distribution. Count each visible root once,
 * even if it appears under several topics. The denominator includes the two excluded groups. */
export async function readSignalTopicDetailStatsV1(access: Access & { detail: string;
  period?: Period; segment?: Segment; attributes?: SignalMentionKeptFiltersV1 }): Promise<SignalTopicDetailStatsV1> {
  const when = periodFilter(access.period, 10, access.segment, access.attributes);
  return shared.transaction(access.database, async client => {
    await client.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY");
    await client.query(SIGNAL_LISTENING_VALID_JOIN_SETTING_V1);
    await client.query("SET LOCAL jit=off");
    await shared.authorize(client, access, "view");
    const map = await finalMap(client, access.workspace_id);
    if (!map) return { total: 0, shareOfMap: null, daily: [], platforms: [] };
    const shown = map.catalog.filter(item => !map.merged.has(item.topic_key));
    const outside = access.detail.startsWith("t") ? null : await outOfSubject(client, access.workspace_id, map);
    const selected = shown.filter(item => {
      if (!outside) return mapHandle(access.workspace_id, "t", item.topic_key) === access.detail;
      const by = outside.get(item.topic_key)?.by;
      if (by) return by === access.detail;
      return item.theme_key && map.themes.some(theme => theme.theme_key === item.theme_key)
        ? mapHandle(access.workspace_id, "g", item.theme_key) === access.detail : access.detail === "ungrouped";
    });
    if (!selected.length && !["loop", "person"].includes(access.detail)) fail("listening_topic_unavailable", 404);
    const rows = (await client.query<{ kind: number; civil_date: string | null; platform: string | null; amount: number; population: number }>(`
      WITH ${EFFECTIVE}, ${displayRights}, eligible AS MATERIALIZED (
        SELECT member.root_id, bool_or(member.topic_key=ANY($7::text[])) selected,
          (visible.published_at AT TIME ZONE $8::text)::date AS civil_date,
          COALESCE(NULLIF(trim(visible.resolved_platform::text),''),NULLIF(trim(visible.platform::text),''),'') platform
        FROM effective member ${metrics} ${when.join}
        WHERE member.topic_key=ANY($9::text[])
        GROUP BY 1,3,4)
      SELECT grouping(civil_date,platform) AS kind,civil_date::text AS civil_date,platform,count(*) FILTER (WHERE selected)::int amount,count(*)::int population
      FROM eligible GROUP BY GROUPING SETS ((),(civil_date),(platform))`,
      [access.workspace_id, map.base_map_id, map.round_id, map.policy.approval, ...pairs(map.merged), selected.map(item => item.topic_key),
        access.period?.timezone ?? "UTC", shown.map(item => item.topic_key), ...when.params])).rows;
    const counts = rows.find(row => row.kind === 3)!;
    return { total: counts.amount, shareOfMap: counts.population ? counts.amount / counts.population : null,
      daily: rows.flatMap(row => row.kind === 1 && row.civil_date && row.amount ? [{ date: row.civil_date, value: row.amount }] : [])
        .sort((a, b) => a.date.localeCompare(b.date)),
      platforms: rows.flatMap(row => row.kind === 2 && row.amount ? [{ label: row.platform ?? "", value: row.amount }] : [])
        .sort((a, b) => b.value - a.value || a.label.localeCompare(b.label)) };
  });
}
