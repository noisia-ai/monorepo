import { publishedTopicFacts } from "../signal-topic-delta";
import type { Pool, PoolClient } from "pg";
import { readTopicsDashboard } from "../signal-topics-dashboard";
import { signalListeningEditsInternalsV1 as edits } from "../signal-listening-edits";
import { mapHandle } from "../signal-listening-public";
import { SIGNAL_LISTENING_VALID_JOIN_SETTING_V1 } from "../signal-listening-cycle";
import { topicFactStamp } from "../signal-topic-facts";
import { signalMentionKeptConditionSqlV1 } from "../signal-mention-attributes-store";
import { conversationCut, focusLabels, voiceCut, previous, type Filters } from "./data-corpus";
import { requireMap, scoped, unsupported, type StudyScope, type Database } from "./data-scope";

// The editorial map resolves merge chains to their final surviving key.
export async function topicIndexOnMap(client:PoolClient,s:StudyScope,mapId:string) {
  const map=await edits.finalMap(client,s.workspace,mapId);
  if (!map || map.base_map_id!==mapId) unsupported("topico");
  const active=map.catalog.filter(t=>!map.merged.has(t.topic_key)).map((t,i)=>({
    key:"t"+String(i+1).padStart(2,"0"), raw:t.topic_key, handle:mapHandle(s.workspace,"t",t.topic_key),
    original:t.localization.original.name,es:t.localization.es.name,en:t.localization.en.name,
  }));
  return {active,merged:map.merged};
}
export function studyTopicIndex(database:Database,s:StudyScope) {
  return scoped(database,s,async (client,ctx)=>topicIndexOnMap(client,s,await requireMap(client,s,ctx)));
}
export async function topicDirectory(database:Database,s:StudyScope) {
  return (await studyTopicIndex(database,s)).active;
}
export async function readTopics(database:Pick<Pool,"connect"|"query">,s:StudyScope,f:Filters) {
  const directory = await topicDirectory(database,s);
  const timezone = await scoped(database,s,async (_,ctx)=>ctx.timezone);
  const board = s.study ? null : await readTopicsDashboard({database,workspace_id:s.workspace,actor_user_id:s.actor,timezone,
    range:f.periodo,compare:previous(f.periodo),networks:f.red ? [f.red] : undefined,
    countries:f.pais ? [f.pais] : undefined,passing:f.foco==="todo",language:f.idioma,readOnly:true,studyLimits:true});
  if (board && board.map_status!=="ready") unsupported("topico");
  const audience=await scoped(database,s,async (client,ctx)=>{
    const mapId=await requireMap(client,s,ctx);
    const map=await edits.finalMap(client,s.workspace,mapId);
    if (!map || map.base_map_id!==mapId) unsupported("topico");
    const historical=ctx.currentMap!==mapId;
    if (!historical && !(await topicFactStamp(client,s.workspace,map))?.current) unsupported("topico");
    const params:unknown[]=[s.workspace,map.base_map_id,timezone,f.periodo.from,f.periodo.to,
      previous(f.periodo).from,f.red ?? null,f.pais ?? null,f.idioma ?? null];
    // Facts are replaced on extension. Reconstruct the same effective memberships
    // from the reviewed round and the original item digests, including human edits.
    const conversation=conversationCut(historical);
    let facts=`(SELECT * FROM ${publishedTopicFacts} AS published WHERE metrics)`;
    if (historical) {
      await client.query(SIGNAL_LISTENING_VALID_JOIN_SETTING_V1);
      params.push(map.round_id,map.policy.approval,...edits.pairs(map.merged));
      const effective=edits.EFFECTIVE.replace(/\$([3-6])\b/gu,(_,n)=>"$"+(Number(n)+7));
      facts=`(WITH ${effective}, member AS (
        SELECT root_id,array_agg(DISTINCT topic_key) keys FROM effective GROUP BY root_id)
        SELECT i.workspace_id,i.map_id,i.root_id,coalesce(member.keys,'{}'::text[]) topic_keys,
          m.published_at,coalesce(nullif(btrim(m.resolved_platform),''),nullif(btrim(m.platform),''),'Web') platform,
          trim(m.language::text) lang,a.country,coalesce(a.category_focus,'undetermined') category_focus
        FROM signal_mass_labeling_items i JOIN mentions m ON m.workspace_id=i.workspace_id
          AND m.id=i.root_id AND m.canonical_mention_id=m.id AND m.inclusion_status='included'
        LEFT JOIN signal_mass_labeling_root_attributes a ON a.map_id=i.map_id AND a.root_id=i.root_id
        LEFT JOIN member ON member.root_id=i.root_id WHERE i.workspace_id=$1 AND i.map_id=$2)`;
    }
    const voice=await voiceCut(client,s,map.base_map_id,f.voz,v=>"$"+params.push(v));
    const focus=signalMentionKeptConditionSqlV1({country:"f.country",category_focus:"f.category_focus",
      names_category:historical ? "r.names_category" : "f.names_category"},{category_focus:focusLabels(f.foco)});
    const result=await client.query<{key:string|null;day:string;network:string;n:number;current_period:boolean}>(`WITH population AS (
      SELECT f.topic_keys,(f.published_at AT TIME ZONE $3)::date AS day,f.platform
      FROM ${facts} f JOIN signal_studio_roots r USING(workspace_id,root_id)
      JOIN signal_mass_labeling_items item USING(workspace_id,map_id,root_id)
      ${conversation.join} ${voice.join}
      WHERE f.workspace_id=$1 AND f.map_id=$2 AND r.metrics AND r.llm
        AND ${conversation.where} AND ${voice.where} AND ${focus ?? "true"}
        AND f.published_at>=($6::date::timestamp AT TIME ZONE $3)
        AND f.published_at<(($5::date+1)::timestamp AT TIME ZONE $3)
        AND ($7::text IS NULL OR lower(f.platform)=lower($7)) AND ($8::text IS NULL OR f.country=$8)
        AND ($9::text IS NULL OR f.lang=$9)
    ) SELECT k.key,day::text AS day,platform network,count(*)::int n,day>=$4::date current_period
      FROM population CROSS JOIN LATERAL unnest(array_append(topic_keys,NULL::text)) k(key)
      GROUP BY k.key,day,platform ORDER BY day,platform,k.key`,params);
    const periods=[0,0];
    const bins=new Map<string,{now:number;before:number;days:Map<string,number>;networks:Map<string,number>}>();
    for (const {key,day,network,n,current_period} of result.rows) {
      if (key===null) {
        const slot=current_period?0:1;
        periods[slot]=periods[slot]!+n;
        continue;
      }
      const bucket=bins.get(key) ?? {now:0,before:0,days:new Map<string,number>(),networks:new Map<string,number>()};
      if (current_period) {
        bucket.now+=n;
        bucket.days.set(day,(bucket.days.get(day) ?? 0)+n);
        bucket.networks.set(network,(bucket.networks.get(network) ?? 0)+n);
      } else bucket.before+=n;
      bins.set(key,bucket);
    }
    return {periods,bins};
  });
  const order=board ? board.groups.flatMap(g=>g.topics).map(t=>directory.find(d=>d.handle===t.key)) : directory;
  return order.map(topic=>{
    if (!topic) unsupported("topico");
    const bucket=audience.bins.get(topic.raw);
    const mentions=bucket?.now ?? 0,prior=bucket?.before ?? 0;
    const current={mentions,share:mentions/(audience.periods[0] || 1),
      daily:Array.from(bucket?.days ?? [],([day,mentions])=>({day,mentions})),
      networks:Array.from(bucket?.networks ?? [],([name,value])=>({name,value}))};
    return {topic,current,previous:{mentions:prior}};
  });
}
