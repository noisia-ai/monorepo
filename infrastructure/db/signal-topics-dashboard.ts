import { dayBins } from "./signal-topic-bins";
import { publishedTopicFacts, publishedMap } from "./signal-topic-delta";
import { studyReadLimits } from "./study-read-limits";
import {mapStatusAfterAccess} from "./signal-map-status";
import { topicAmountSql as amount, topicFactStamp, requestTopicFacts } from "./signal-topic-facts";
import type { Pool } from "pg";
import { listeningWords, mapHandle } from "./signal-listening-public";
import { SignalLabelingError } from "./signal-labeling-runs";
import { signalListeningInternalsV1 as shared } from "./signal-listening-configuration";
import { signalListeningEditsInternalsV1 as edits } from "./signal-listening-edits";
import { SIGNAL_LISTENING_VALID_JOIN_SETTING_V1 } from "./signal-listening-cycle";
import { SIGNAL_LISTENING_RIGHTS_SQL_V1 } from "./signal-workspace-topics-serving";
import {
  listeningSegmentJoin,
  signalMentionKeptConditionSqlV1,
  signalMentionNamesCategoryJoinSqlV1,
  SIGNAL_MENTION_CATEGORY_FOCUS_SHOWN_V1,
} from "./signal-mention-attributes-store";

type Range = { from: string; to: string };
type Words = { en: string; es: string };
export type DashboardQuery = {
  database: Pick<Pool, "connect" | "query">;
  workspace_id: string;
  actor_user_id: string;
  timezone: string;
  range: Range | null;
  compare: Range | null;
  networks?: string[];
  countries?: string[];
  language?: string;
  author?: string;
  passing?: boolean;
  detail?: string;
  /** An explicit list restricts evidence to these public topic handles, without a directory fallback. */
  preview?: string | readonly string[];
  /** Suppress even the maintenance hint for a read-only assistant call. */
  readOnly?: boolean;
  studyLimits?: boolean;
  /** Pick the largest positive change inside the authorized snapshot. */
  previewGrowth?: boolean;
  /** Only the implicit period is anchored to the last visible civil day. */
  endAtLast?: "previous" | "year" | "fixed";
  offset?: number;
  sort?: "recent" | "engagement";
};
export type DailyVolume = { day: string; mentions: number; interactions: number };
export type Volume = {
  mentions: number;
  interactions: number;
  share: number;
  daily: DailyVolume[];
  networks: { name: string; value: number; daily: DailyVolume[] }[];
};
type Pair = { current: Volume; previous: Volume | null };
export type TopicRow = Pair & { key: string; name: Words; description: Words };
export type TopicGroup = Pair & { key: string; name: Words | null; topics: TopicRow[] };
export type TopicExcerpt = {
  /** Workspace-bound handle for an editable excerpt. Never a mention ID. */
  editKey?: string;
  text: string;
  platform: string;
  author: string | null;
  published: string;
  interactions: number;
  views?: number;
  url: string | null;
};
export type TopicDashboard = Pair & {
  map_status?:import("./signal-map-status").SignalMapStatus;
  groups: TopicGroup[];
  preview?: { topic: TopicRow; mentions: TopicExcerpt[]; more: boolean };
  editable: boolean;
  first: string | null;
  last: string | null;
  options: { networks: string[]; countries: string[]; languages: string[] };
  mentions: TopicExcerpt[];
  more: boolean;
};
function invalid(): never {
  throw new SignalLabelingError("listening_request_invalid", 422);
}
function unavailable(): never {
  throw new SignalLabelingError("listening_topic_unavailable", 404);
}
function validDate(value: string) {
  return (
    /^\d{4}-\d{2}-\d{2}$/u.test(value) &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value
  );
}
function check(q: DashboardQuery) {
  for (const window of [q.range, q.compare])
    if (window && (!validDate(window.from) || !validDate(window.to) || window.from > window.to)) invalid();
  if (!/^[A-Za-z0-9_+\-/]{1,64}$/u.test(q.timezone)) invalid();
  try {
    new Intl.DateTimeFormat("en", { timeZone: q.timezone });
  } catch {
    invalid();
  }
  if (
    (q.networks && (q.networks.length > 60 || q.networks.some((v) => !v || v.length > 100))) ||
    (q.countries && (q.countries.length > 60 || q.countries.some((v) => !/^[A-Z]{2,3}$/u.test(v)))) ||
    (q.author?.length ?? 0) > 120 ||
    (q.language?.length ?? 0) > 12 ||
    !Number.isSafeInteger(q.offset ?? 0) ||
    (q.offset ?? 0) < 0 ||
    (q.offset ?? 0) > 10000000
  )
    invalid();
}

function accumulator() {
  const byDay = new Map<string, DailyVolume>();
  const platforms = new Map<string, { value: number; days: Map<string, DailyVolume> }>();
  let count = 0,
    total = 0;
  function addDay(days: Map<string, DailyVolume>, day: string, mentions: number, interactions: number) {
    const entry = days.get(day) ?? { day, mentions: 0, interactions: 0 };
    entry.mentions += mentions;
    entry.interactions += interactions;
    days.set(day, entry);
  }
  function sorted(days: Map<string, DailyVolume>) {
    return [...days.values()].sort((a, b) => a.day.localeCompare(b.day));
  }
  return {
    add(row: Bucket, granularity: "detail" | "group" | "total" | "topic") {
      const n = Number(row.n),
        value = Number(row.amount);
      count += n;
      total += value;
      if (granularity === "topic") return;
      addDay(byDay, row.day, n, value);
      const net = platforms.get(row.platform) ?? { value: 0, days: new Map<string, DailyVolume>() };
      net.value += n;
      if (granularity === "detail") addDay(net.days, row.day, n, value);
      platforms.set(row.platform, net);
    },
    finish(population = count): Volume {
      return {
        mentions: count,
        interactions: total,
        share: population ? count / population : 0,
        daily: sorted(byDay),
        networks: [...platforms]
          .map(([name, d]) => ({ name, value: d.value, daily: sorted(d.days) }))
          .sort((a, b) => b.value - a.value || a.name.localeCompare(b.name)),
      };
    },
  };
}
type Bucket = {
  kind: "bin";
  keys: string[];
  day: string;
  platform: string;
  n: number;
  amount: string;
  now: boolean;
  prior: boolean;
};
type Result =
  | Bucket
  | { kind: "candidates"; label: string; roots: string[] }
  | {
      kind: "options";
      first: string | null;
      last: string | null;
      networks: string[] | null;
      countries: string[] | null;
      languages: string[] | null;
    }
  | {
      kind: "excerpt";
      root_id: string;
      text: string;
      platform: string;
      author: string | null;
      published: string;
      amount: string;
      views: string | null;
      url: string | null;
    };
const viewText = "replace(btrim(coalesce(nullif(m.raw_metadata->'row'->>'views',''),m.engagement->>'views')),',','')";
const views = `CASE WHEN ${viewText} ~ '^[0-9]{1,15}$' THEN (${viewText})::bigint END`;
function safeLink(url: string | null) {
  if (url)
    try {
      const parsed = new URL(url);
      if (["https:", "http:"].includes(parsed.protocol) && !parsed.username && !parsed.password)
        return parsed.href;
    } catch {
      /* no public link */
    }
  return null;
}

// One row per canonical root before summing. Identical membership sets, day and network can
// share a bucket. No texts cross the SQL boundary except the requested page with evidence rights.
function topicCut(q: DashboardQuery, cached: boolean, grouped=false) {
  const named = signalMentionNamesCategoryJoinSqlV1({ workspace: "$1", root: "item.root_id" });
  const condition = signalMentionKeptConditionSqlV1(
    {
      country: "kept.country",
      category_focus: "COALESCE(kept.category_focus,'undetermined')",
      names_category: cached ? "kept.names_category" : named.names,
    },
    {
      category_focus: [...SIGNAL_MENTION_CATEGORY_FOCUS_SHOWN_V1, ...(q.passing ? ["passing" as const] : [])],
    },
  );

  // The segment fence is identical for date bounds, facets and bins. Evaluate
  // it once even on a freshly refreshed map without usable planner statistics.
  // Keep the bind positions and the entire downstream query identical for both sources.
  const visible = grouped
    ? `input_types AS (SELECT $3::uuid,$4::real,$5::text[],$6::text[],$7::text[]),
   visible AS MATERIALIZED (
     SELECT NULL::uuid root_id,topic_keys AS keys,false evidence,NULL::timestamptz published_at,day,
       platform,country,lang,NULL::text author,amount,mentions
     FROM ${dayBins} kept WHERE ${condition}
   )`
    : cached
    ? `input_types AS (SELECT $3::uuid,$4::real,$5::text[],$6::text[],$7::text[]),
   visible AS MATERIALIZED (
     SELECT kept.root_id,topic_keys AS keys,evidence,published_at,(published_at AT TIME ZONE $8)::date AS day,
       platform,country,lang,author,amount
     FROM ${publishedTopicFacts} kept
     ${listeningSegmentJoin("kept.root_id")}
     WHERE kept.workspace_id=$1 AND kept.map_id=$2 AND metrics AND published_at IS NOT NULL
       AND ${condition}
   )`
    : `${edits.EFFECTIVE}, ${SIGNAL_LISTENING_RIGHTS_SQL_V1},
 member AS MATERIALIZED (
   SELECT root_id,array_agg(DISTINCT topic_key ORDER BY topic_key) keys
   FROM effective WHERE topic_key=ANY($7::text[]) GROUP BY root_id
 ), visible AS MATERIALIZED (
   SELECT item.root_id,coalesce(member.keys,ARRAY[]::text[]) AS keys,rights.evidence,m.published_at,
     (m.published_at AT TIME ZONE $8)::date AS day,
     COALESCE(NULLIF(btrim(m.resolved_platform),''),NULLIF(btrim(m.platform),''),'Web') platform,
     kept.country,trim(m.language::text) lang,CASE WHEN rights.evidence THEN m.source_author_label END AS author,
     ${amount} amount
   FROM signal_map_items_v1 item
   ${listeningSegmentJoin("item.root_id")}
   LEFT JOIN member ON member.root_id=item.root_id
   JOIN root_rights rights ON rights.root_id=item.root_id AND rights.metrics
   JOIN mentions m ON m.workspace_id=$1 AND m.id=item.root_id AND m.canonical_mention_id=m.id AND m.inclusion_status='included'
   LEFT JOIN signal_map_attributes_v1 kept ON kept.map_id=$2 AND kept.root_id=item.root_id
   ${named.join}
   WHERE item.workspace_id=$1 AND item.map_id=$2 AND ${condition} AND m.published_at IS NOT NULL
 )`;
  // A join to the aggregate can rescan the map per root before the first ANALYZE.
  // Use an uncorrelated scalar from a single materialized result for all four bounds.
  const bounds = q.endAtLast
    ? ", bounds AS MATERIALIZED (SELECT greatest($10::date-max(day),0) AS gap FROM visible)"
    : "";
  const shift = q.endAtLast ? "-(SELECT gap FROM bounds)" : "";
  const reference = (param: string, base: string) =>
    q.endAtLast === "year"
      ? `coalesce(((${base}::date${shift})-interval '1 year')::date,${param}::date)`
      : `${param}::date${q.endAtLast === "previous" ? shift : ""}`;
  return `WITH ${visible}${bounds}, filtered AS MATERIALIZED (
   SELECT visible.*,($9::date IS NULL OR day BETWEEN $9::date${shift} AND $10::date${shift}) AS current_period,
     ($11::date IS NOT NULL AND day BETWEEN ${reference("$11", "$9")} AND ${reference("$12", "$10")}) AS prior
   FROM visible WHERE ($13::text[] IS NULL OR platform=ANY($13)) AND ($14::text[] IS NULL OR country=ANY($14))
     AND ($15::text IS NULL OR lang=$15) AND ($16::text IS NULL OR strpos(lower(author),lower($16))>0)
 )`;
}

function statement(q: DashboardQuery, cached: boolean, grouped=false) {
  const order = q.sort === "engagement" ? "amount DESC," : "";
  return `${topicCut(q,cached,grouped)}, bins AS (
   SELECT CASE WHEN $17::text IS NULL THEN keys WHEN $17=ANY(keys) THEN ARRAY[$17] ELSE '{}'::text[] END AS keys,
     day::text AS day,platform,${grouped?"sum(mentions)":"count(*)"}::int n,sum(amount)::text amount,current_period AS now,prior
   FROM filtered WHERE current_period OR prior GROUP BY 1,2,3,6,7
 ), page AS (
   SELECT root_id,platform,author,published_at,amount FROM filtered
   WHERE $17 IS NOT NULL AND evidence AND current_period AND $17=ANY(keys)
   ORDER BY ${order} published_at DESC,root_id LIMIT 11 OFFSET $18
 ), excerpts AS (
   SELECT p.root_id,left(item.text,600) AS text,p.platform,p.author,p.published_at AS published,p.amount,m.url,${views} AS views,
     row_number() OVER (ORDER BY ${order} p.published_at DESC,p.root_id) AS position
   FROM page p
   JOIN LATERAL (SELECT text FROM signal_map_items_v1
     WHERE workspace_id=$1 AND map_id=$2 AND root_id=p.root_id OFFSET 0) item ON true
   JOIN LATERAL (SELECT * FROM mentions WHERE workspace_id=$1 AND id=p.root_id OFFSET 0) m ON true
 )
 SELECT 'options' kind,jsonb_build_object('first',min(day),'last',max(day),
   'networks',array_agg(DISTINCT platform),'countries',array_agg(DISTINCT country) FILTER(WHERE country IS NOT NULL AND country<>''),
   'languages',array_agg(DISTINCT lang) FILTER(WHERE lang IS NOT NULL AND lang<>'')) payload,0 AS position FROM visible WHERE $17 IS NULL
 UNION ALL SELECT 'bin',to_jsonb(bins),0 FROM bins
 ${
   q.preview && !q.detail
     ? `UNION ALL SELECT 'candidates',to_jsonb(c),0 FROM (
   SELECT label,(array_agg(root_id ORDER BY ${order} published_at DESC,root_id))[1:11] AS roots
   FROM filtered CROSS JOIN LATERAL unnest(keys) AS t(label)
   WHERE current_period AND evidence GROUP BY label
 ) c`
     : ""
 }
 UNION ALL SELECT 'excerpt',to_jsonb(excerpts),position FROM excerpts ORDER BY position`;
}

export async function readTopicsDashboard(q: DashboardQuery, output?: {
  group?: string;
  sink: import("./signal-workspace-topics-serving").ExportSelection;
}): Promise<TopicDashboard> {
  check(q);
  let refresh = false,
    touch: string | undefined;
  const dashboard = await shared.transaction(q.database, async (client) => {
    await client.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY");
    if (q.studyLimits) await client.query(studyReadLimits);
    await client.query("SET LOCAL jit=off");
    const caps = await shared.authorize(client, q, "view");
    const map = await edits.finalMap(client, q.workspace_id);
    const result: TopicDashboard = {
      map_status:map ? "ready" : await mapStatusAfterAccess(client,q.workspace_id),
      editable: (!q.readOnly && caps.can_edit_topics),
      first: null,
      last: null,
      groups: [],
      mentions: [],
      more: false,
      options: { networks: [], countries: [], languages: [] },
      current: accumulator().finish(),
      previous: q.compare ? accumulator().finish() : null,
    };
    if (!map) {
      if (q.detail) unavailable();
      return result;
    }
    const shown = map.catalog.filter((t) => !map.merged.has(t.topic_key));
    const key = (k: string) => mapHandle(q.workspace_id, "t", k);
    const selected = q.detail ? shown.find((t) => key(t.topic_key) === q.detail) : null;
    if (q.detail !== undefined && !selected) unavailable();
    // 0288 enforces one segment per (map, root) and a foreign key to the map items.
    // Compare before filtering by conversation, for both cached and live membership.
    const stamp = await topicFactStamp(client, q.workspace_id, map);
    const cached = stamp?.current === true;
    // Completeness is certified in the same snapshot as the aggregate.
    // Segment mutations enqueue an invalidation before they become visible.
    const grouped=!!(cached && stamp.zone && stamp.zone===q.timezone && !q.author && !q.preview && !q.detail && !output);
    const complete = grouped ? await client.query<{loops:string}>("SELECT current_setting('enable_nestloop') AS loops")
      : await client.query<{loops:string}>(`SELECT current_setting('enable_nestloop') AS loops
      FROM signal_mass_labeling_maps m
      WHERE m.workspace_id=$1 AND m.id=$2 AND m.root_count=(
        SELECT count(*) FROM signal_map_segments_v1 WHERE workspace_id=$1 AND map_id=$2
      )`, [q.workspace_id, map.base_map_id]);
    if (!complete.rows.length) throw new SignalLabelingError("workspace_topics_materialization_incomplete", 503);
    if (cached) {
      if (stamp.touch) touch = map.base_map_id;
    } else {
      refresh = stamp !== null;
      await client.query(SIGNAL_LISTENING_VALID_JOIN_SETTING_V1);
    }
    const outside = await edits.outOfSubject(client, q.workspace_id, map);
    const names = new Map(map.themes.map((t) => [t.theme_key, t.name]));
    const groups = new Map<string, TopicGroup>();
    const parent = new Map<string, string>();
    const counts = new Map<string, [ReturnType<typeof accumulator>, ReturnType<typeof accumulator>]>();
    const totals = [accumulator(), accumulator()] as const;
    const register = (id: string) => {
      counts.set(id, [accumulator(), accumulator()]);
      return { key: id, current: accumulator().finish(), previous: null };
    };
    for (const t of shown) {
      if (selected && selected !== t) continue;
      const name = t.theme_key && names.get(t.theme_key);
      const group =
        outside.get(t.topic_key)?.by ??
        (name && t.theme_key ? mapHandle(q.workspace_id, "g", t.theme_key) : "ungrouped");
      if (!groups.has(group))
        groups.set(group, {
          ...register(group),
          name: name && !outside.has(t.topic_key) ? listeningWords(name) : null,
          topics: [],
        });
      const { en, es } = t.localization;
      groups.get(group)!.topics.push({
        ...register(key(t.topic_key)),
        name: listeningWords({ es: es.name, en: en.name }),
        description: listeningWords({ es: es.definition, en: en.definition }),
      });
      parent.set(t.topic_key, group);
    }
    const handles = new Map([...parent.keys()].map((k) => [k, key(k)]));
    // Avoid a per-root index probe for the full-map segment join. Only the
    // eleven evidence lookups above need a parameterized nested loop.

    if (cached) await client.query("SET LOCAL work_mem='32MB'; SET LOCAL enable_nestloop=off");
    const values = [
        q.workspace_id,
        map.base_map_id,
        map.round_id,
        map.policy.approval,
        ...edits.pairs(map.merged),
        shown.map((t) => t.topic_key),
        q.timezone,
        q.range?.from ?? null,
        q.range?.to ?? null,
        q.compare?.from ?? null,
        q.compare?.to ?? null,
        q.networks?.length ? q.networks : null,
        q.countries?.length ? q.countries : null,
        q.language || null,
        q.author?.trim() || null,
        selected?.topic_key ?? null,
        q.offset ?? 0,
      ];
    if(output){
      const group=output.group;
      const chosen=[...parent].filter(([,g])=>!group||g===group).map(([k])=>k);
      if(group && !chosen.length)unavailable();
      await output.sink(client,map.base_map_id,`${topicCut(q,cached)}
        SELECT f.root_id,f.published_at,f.platform,i.text AS body,f.country,a.category_focus AS focus
        FROM filtered f
        JOIN signal_map_items_v1 i ON i.workspace_id=$1 AND i.map_id=$2 AND i.root_id=f.root_id
        LEFT JOIN signal_map_attributes_v1 a ON a.map_id=$2 AND a.root_id=f.root_id
        WHERE f.current_period AND f.evidence AND ($17::text[] IS NULL OR f.keys && $17)
        ORDER BY f.published_at DESC,f.root_id`,[...values.slice(0,16),group||selected?chosen:null]);
      return result;
    }
    const { rows } = await client.query<{ kind: Result["kind"]; payload: Omit<Result, "kind"> }>(
      statement(q, cached, grouped),values,
    );
    if (cached && complete.rows[0]?.loops === "on") await client.query("SET LOCAL enable_nestloop=on");
    const candidates = new Map<string, string[]>();
    const bins: Bucket[] = [];
    const excerpt = (row: Extract<Result, { kind: "excerpt" }>): TopicExcerpt => ({
      ...((!q.readOnly && caps.can_edit_topics) ? { editKey: mapHandle(q.workspace_id, "m", row.root_id) } : {}),
      text: row.text,
      platform: row.platform,
      author: row.author,
      published: row.published,
      interactions: Number(row.amount),
      ...(!Number(row.amount) && Number(row.views)>0 ? {views:Number(row.views)} : {}),
      url: safeLink(row.url),
    });
    for (const record of rows) {
      const row = { ...record.payload, kind: record.kind } as Result;
      if (row.kind === "candidates") {
        candidates.set(key(row.label), row.roots);
        continue;
      }
      if (row.kind === "options") {
        result.first = row.first;
        result.last = row.last;
        result.options = {
          networks: row.networks ?? [],
          countries: row.countries ?? [],
          languages: row.languages ?? [],
        };
        continue;
      }
      if (row.kind === "excerpt") {
        if (result.mentions.length === 10) {
          result.more = true;
          continue;
        }
        result.mentions.push(excerpt(row));
        continue;
      }
      if (q.preview && !selected) bins.push(row);
      for (const i of [0, 1] as const) {
        if (!(i ? row.prior : row.now)) continue;
        totals[i].add(row, "total");
        const unique = new Set<string>();
        for (const raw of row.keys) {
          counts.get(handles.get(raw)!)![i].add(row, selected ? "detail" : "topic");
          unique.add(parent.get(raw)!);
        }
        for (const id of unique) counts.get(id)![i].add(row, "group");
      }
    }
    result.current = totals[0].finish();
    result.previous = q.compare ? totals[1].finish() : null;
    const fill = (item: Pair & { key: string }) => {
      const [current, previous] = counts.get(item.key)!;
      item.current = current.finish(result.current.mentions);
      item.previous = result.previous ? previous.finish(result.previous.mentions) : null;
    };
    const rank = (a: Pair, b: Pair) => b.current.mentions - a.current.mentions;
    for (const group of groups.values()) {
      fill(group);
      group.topics.forEach(fill);
      group.topics.sort(rank);
    }
    const last = (id: string) => (id === "person" ? 2 : id === "loop" ? 1 : 0);
    result.groups = [...groups.values()].sort((a, b) => last(a.key) - last(b.key) || rank(a, b));
    // Resolve ties with the same catalogue order as the directory. Keep candidate IDs
    // inside this snapshot, and fetch text only for the single authorized page.
    if (q.preview && !selected) {
      const allTopics = result.groups.flatMap((g) => g.topics);
      const delta = (t: TopicRow) => t.previous ? t.current.mentions - t.previous.mentions : 0;
      const preview = q.preview;
      const topic = typeof preview !== "string"
        ? allTopics.find(t => preview.includes(t.key) && candidates.get(t.key)?.length)
        : q.previewGrowth
          ? allTopics.filter(t => delta(t)>0).sort((a,b)=>delta(b)-delta(a))[0]
          : allTopics.find(t => t.key === preview) ??
            (result.groups.find(g => g.key === preview) ?? result.groups[0])?.topics[0];
      if (topic) {
        const current = accumulator(),
          previous = accumulator();
        for (const row of bins) {
          if (!row.keys.some((raw) => handles.get(raw) === topic.key)) continue;
          if (row.now) current.add(row, "detail");
          if (row.prior) previous.add(row, "detail");
        }
        const ids = candidates.get(topic.key) ?? [];
        const page = await client.query<{ payload: Extract<Result, { kind: "excerpt" }> }>(
          `
          SELECT jsonb_build_object('root_id',p.root_id,'text',left(item.text,600),
            'platform',COALESCE(NULLIF(btrim(m.resolved_platform),''),NULLIF(btrim(m.platform),''),'Web'),
            'author',m.source_author_label,'published',m.published_at,'amount',${amount},'url',m.url,'views',${views}) AS payload
          FROM unnest($3::uuid[]) WITH ORDINALITY p(root_id,position)
          JOIN signal_map_items_v1 item ON item.workspace_id=$1 AND item.map_id=$2 AND item.root_id=p.root_id
          JOIN mentions m ON m.workspace_id=$1 AND m.id=p.root_id ORDER BY p.position`,
          [q.workspace_id, map.base_map_id, ids],
        );
        result.preview = {
          topic: {
            ...topic,
            current: current.finish(result.current.mentions),
            previous: result.previous ? previous.finish(result.previous.mentions) : null,
          },
          mentions: page.rows.slice(0, 10).map((r) => excerpt(r.payload)),
          more: page.rows.length > 10,
        };
      }
    }
    return result;
  });
  // No writes in the authorized snapshot. A failed maintenance hint cannot discard a valid answer.
  if (!q.readOnly && (refresh || touch)) {
    try {
      if (refresh) await requestTopicFacts(q.database, q.workspace_id);
      else
        await q.database.query(
          `UPDATE signal_topic_fact_states SET served_at=clock_timestamp()
        WHERE workspace_id=$1 AND ${publishedMap("signal_topic_fact_states")}=$2 AND served_at<now()-interval '1 hour'`,
          [q.workspace_id, touch],
        );
    } catch {
      console.warn("topic_facts_maintenance_unavailable");
    }
  }
  return dashboard;
}
