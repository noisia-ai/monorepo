import type { PoolClient } from "pg";
import { listeningSegmentJoin, signalMentionKeptConditionSqlV1, SIGNAL_MENTION_CATEGORY_FOCUS_SHOWN_V1 } from "../signal-mention-attributes-store";
import { requireMap, scoped, unsupported, type Database, type StudyScope } from "./data-scope";

export type Period = {from:string;to:string};
export type Filters = {periodo:Period; red?:string; idioma?:string; pais?:string; foco?:"todo"|"trata"|"de_paso"; voz?:string};
// The map stores the result of signalMentionCountrySqlV1 for this root.
// Keep unplaced roots when the reader has no country filter.
export const mapAttributesJoin=`LEFT JOIN signal_mass_labeling_root_attributes attr
  ON attr.workspace_id=item.workspace_id AND attr.map_id=item.map_id AND attr.root_id=item.root_id`;
// Studio's classifications follow the latest load. On an older map use
// its own segment and category labels, retaining the live rights join.
export function conversationCut(historical:boolean) {
  return historical ? {
    join:listeningSegmentJoin("item.root_id"), where:"true", focus:"coalesce(attr.category_focus,'undetermined')",
  } : {join:"",where:"r.conversation_segment='conversation'",focus:"r.category_focus"};
}

export function previous(period: Period): Period {
  const day = 86400000, start = Date.parse(period.from);
  const date = (ms:number)=>new Date(ms).toISOString().slice(0,10);
  return {from:date(start-(Date.parse(period.to)-start)-day),to:date(start-day)};
}
export const focusLabels = (focus:Filters["foco"]) => focus==="de_paso" ? ["passing" as const] :
  [...SIGNAL_MENTION_CATEGORY_FOCUS_SHOWN_V1,...(focus==="todo" ? ["passing" as const] : [])];

// Prefer answers for the current input. Do not silently broaden an explicit filter
// on workspaces that predate both voice readers.
export async function voiceCut(db: PoolClient,s: StudyScope,map:string,voice:string|undefined,bind:(v:unknown)=>string) {
  const ids = await db.query<{id:string}>(`SELECT q.id FROM signal_listening_questions q
    WHERE q.workspace_id=$1 AND q.label='voice' AND q.kind='choice' AND EXISTS (
      SELECT FROM signal_listening_answers a JOIN signal_mass_labeling_items i
        ON i.workspace_id=a.workspace_id AND i.root_id=a.root_id AND i.map_id=$2
      WHERE a.workspace_id=$1 AND a.question_id=q.id AND a.input_sha=decode(substr(i.input_digest,8),'hex')
        AND a.choice IS NOT NULL) ORDER BY q.id DESC LIMIT 1`,[s.workspace,map]);
  const question = ids.rows[0];
  if (!question && !(await db.query(`SELECT FROM signal_mention_facets_current_v1
    WHERE workspace_id=$1 AND facets#>>'{voice,value}' IS NOT NULL LIMIT 1`,[s.workspace])).rowCount) unsupported("voz");
  const join = question ? `JOIN signal_listening_answers v ON v.workspace_id=item.workspace_id
    AND v.question_id=${bind(question.id)} AND v.root_id=item.root_id AND v.input_sha=decode(substr(item.input_digest,8),'hex')` :
    "JOIN signal_mention_facets_current_v1 v ON v.workspace_id=item.workspace_id AND v.root_id=item.root_id";
  const value = question ? "v.choice" : "v.facets#>>'{voice,value}'";
  if (voice && !["individual","media","brand_official","retail_promo","creator","institution","unknown"].includes(voice)) unsupported("voz");
  return {join,where:voice ? `${value}=${bind(voice)}` : `${value} NOT IN ('media','brand_official','press','official')`};
}

type Group = "nada"|"mes"|"semana"|"red"|"pais"|"consulta";
export type Bucket = {key:string; mentions:number; anterior:number};
export function readCorpus(database:Database,s:StudyScope,f:Filters,group:Group) {
  return scoped(database,s,async (db,ctx)=>{
    const map = await requireMap(db,s,ctx);
    const params:unknown[] = [s.workspace,map,ctx.timezone,f.periodo.from,f.periodo.to,previous(f.periodo).from,
      f.red ?? null,f.idioma ?? null,f.pais ?? null];
    const voice = await voiceCut(db,s,map,f.voz,v=>"$"+params.push(v));
    const conversation=conversationCut(ctx.currentMap!==map);
    const focus = signalMentionKeptConditionSqlV1({country:"attr.country",category_focus:conversation.focus,
      names_category:"r.names_category"},{category_focus:focusLabels(f.foco)});
    const key = {nada:"'total'::text",mes:"to_char(day,'YYYY-MM')",semana:"to_char(day,'IYYY-\"W\"IW')",
      pais:"coalesce(country,'ND')",red:"network",consulta:"coalesce(source,'sin_consulta')"}[group];
    if (!key) unsupported("agrupar_por");
    // One row per canonical root per query. A query can occur on several copies of a post.
    const byQuery = group==="consulta";
    const rows = await db.query<Bucket>(`WITH collected AS (
      SELECT r.root_id, (r.published_at AT TIME ZONE $3)::date d,attr.country country,
        coalesce(nullif(trim(r.platform),''),'Web') network
      FROM signal_studio_roots r JOIN signal_mass_labeling_items item USING(workspace_id,root_id)
      ${mapAttributesJoin} ${conversation.join} ${voice.join} WHERE r.workspace_id=$1 AND item.map_id=$2 AND r.metrics AND r.llm
        AND ${conversation.where} AND ${voice.where} AND ${focus ?? "true"}
        AND r.published_at>=($6::date::timestamp AT TIME ZONE $3)
        AND r.published_at<(($5::date+1)::timestamp AT TIME ZONE $3)
        AND ($7::text IS NULL OR lower(r.platform)=lower($7)) AND ($8::text IS NULL OR r.lang=$8)
        AND ($9::text IS NULL OR attr.country=$9)
    ), aligned AS (
      SELECT c.*,d>=$4::date present,CASE WHEN d<$4 THEN d+($4::date-$6::date) ELSE d END AS day
        ${byQuery ? ",q.source" : ""} FROM collected c
      ${byQuery ? `LEFT JOIN LATERAL (SELECT DISTINCT coalesce(a.query_iteration_id,a.query_pack_id,a.import_batch_id)::text source
         FROM mentions m JOIN mention_query_sources a ON a.mention_id=m.id
         WHERE m.workspace_id=$1 AND m.canonical_mention_id=c.root_id) q ON true` : ""}
    ) SELECT ${key} AS key,count(DISTINCT root_id) FILTER(WHERE present)::int mentions,
        count(DISTINCT root_id) FILTER(WHERE NOT present)::int anterior FROM aligned GROUP BY 1 ORDER BY 1 LIMIT 201`,params);
    return !rows.rows.length && group==="nada" ? [{key:"total",mentions:0,anterior:0}] : rows.rows;
  });
}
