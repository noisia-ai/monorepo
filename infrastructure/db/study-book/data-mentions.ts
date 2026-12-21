import { loadSignalWorkspaceMentionsV1, readMentionCut, type SignalWorkspaceMentionsArgsV1 } from "../signal-workspace-topics-serving";
import { lexicalSql,queryMode } from "../mention-search";
import { focusLabels, voiceCut, type Filters } from "./data-corpus";
import { authorizeStudyScope, requireMap, scoped, unsupported, deny, type StudyScope, type Database } from "./data-scope";
import { answerCut, type Direction } from "./data-study";
import { digest } from "./data-refs";

export type Search = Filters & {texto?:string; orden:"fecha"|"engagement"|"probabilidad"; limite:number;
  cursor?:string; topic?:string; motive?:string; direccion?:Direction; marca?:string};
type Hit = { root:string; text:string; date:string; network:string; writer:string|null; url:string|null;
  country:string|null; source:string|null; focus:string; direction:Direction|null; interactions:number|null; views:number|null };

// No native cursor leaves the server. A page is valid only for this reader,
// filter set and population, even when two workspaces have the same volume.
export function mentionPage(s:StudyScope,f:Search,population:string) {
  if (!Number.isInteger(f.limite) || f.limite<1 || f.limite>50) unsupported("limite");
  const {cursor,...filters} = f;
  const hash = (n:number)=>digest([population,s.organization,s.workspace,s.brand,s.actor,s.study,filters,n]).slice(0,24);
  const offset = cursor===undefined ? 0 : Number(cursor.split(".")[0]);
  if (!Number.isSafeInteger(offset) || offset<0 || offset>=10000 ||
    cursor!==undefined && cursor!==offset+"."+hash(offset)) unsupported("cursor");
  const next=offset+f.limite;
  return {offset,next:next<10000 ? next+"."+hash(next) : undefined};
}

export async function readMentions(database:Database,s:StudyScope,f:Search) {
  const timezone = await scoped(database,s,async (_,ctx)=>ctx.timezone);
  const args:SignalWorkspaceMentionsArgsV1 = {
    database,studyLimits:true,workspace_id:s.workspace,actor_user_id:s.actor,timezone,imported_fallback:true,with_attributes:true,
    date_from:f.periodo.from,date_to:f.periodo.to,platforms:f.red ? [f.red] : [],language:f.idioma,
    countries:f.pais ? [f.pais] : undefined,category_focus:focusLabels(f.foco),topic:f.topic,limit:1,
  };
  // Both passes verify the same native population and evidence rights.
  // mentionPage also binds the cursor to the text and study-only filters.
  const page = await loadSignalWorkspaceMentionsV1(args);
  if (!page || page.workspace_id!==s.workspace || !page.is_current) deny();
  if (!page.mention_attributes?.current || !page.filters.category_focus) unsupported(f.pais ? "pais" : "foco");
  const studyFilter = !!(f.motive || f.direccion || f.marca || f.orden==="probabilidad");
  if (studyFilter && !s.study || f.marca && f.marca!=="cliente") unsupported(f.marca ? "marca" : f.motive ? "motivo" : f.direccion ? "direccion" : "orden");
  const {offset,next}=mentionPage(s,f,page.scope_digest);
  let hits:Hit[]|undefined;
  await readMentionCut({...args,rootKeysOnly:true,expected_scope_digest:page.scope_digest,known_collected:page.collected_version},async (db,map,sql,params)=>{
    const ctx = await authorizeStudyScope(db,s);
    if (!map || await requireMap(db,s,ctx)!==map) deny();
    const bind = (v:unknown)=>"$"+params.push(v);
    const voice = await voiceCut(db,s,map,f.voz,bind);
    const study = studyFilter ? await answerCut(db,s,bind,!!f.motive) : null;
    const rank = f.orden==="fecha" ? "m.published_at" : f.orden==="engagement" ? "r.interactions" : study!.probability;
    // Resolve lexical candidates once, before sorting. Never truncate them
    // until all evidence, voice and study checks have been applied.
    const text=f.texto?.trim();
    const matches=text ? `, matching AS MATERIALIZED (
      SELECT m.id FROM mentions m WHERE m.workspace_id=$1 AND
        (${lexicalSql(queryMode(text),params.push(text)).match})
    )` : "";
    const result = await db.query<Hit>(`WITH visible AS (${sql})${matches}
      SELECT hit.root_id AS root,left(m.text_clean,2000) AS text,m.url,m.source_author_label writer,
        (m.published_at AT TIME ZONE ${bind(timezone)})::date::text AS date,hit.platform network,attr.country,
        attr.country_source AS source,attr.category_focus AS focus,r.interactions::float8,r.views::float8,
        ${study?.direction ?? "NULL::text"} AS direction
      FROM visible hit JOIN mentions m ON m.workspace_id=$1 AND m.id=hit.root_id AND m.id=m.canonical_mention_id
      ${text ? "JOIN matching ON matching.id=hit.root_id" : ""}
      JOIN signal_mass_labeling_items item ON item.workspace_id=$1 AND item.map_id=${bind(map)} AND item.root_id=hit.root_id
      JOIN signal_mass_labeling_root_attributes attr ON attr.map_id=item.map_id AND attr.root_id=item.root_id AND attr.workspace_id=$1
      JOIN signal_studio_roots r ON r.workspace_id=$1 AND r.root_id=item.root_id
      ${voice.join} ${study?.joins ?? ""}
      WHERE r.metrics AND r.llm AND r.evidence AND r.text_valid AND item.text=m.text_clean AND m.published_at IS NOT NULL
        AND ${voice.where} AND ${study?.where ?? "true"}
        ${f.marca ? "AND target.choice='own_brand'" : ""}
        ${f.motive ? "AND motive.motive_key="+bind(f.motive) : ""}
        ${f.direccion ? "AND ("+study!.direction+")="+bind(f.direccion) : ""}
      ORDER BY ${rank} DESC NULLS LAST,m.published_at DESC,hit.root_id
      LIMIT ${bind(f.limite+1)} OFFSET ${bind(offset)}`,params);
    hits = result.rows;
  });
  if (!hits) deny();
  return {items:hits.slice(0,f.limite),...(hits.length>f.limite && next ? {cursor:next} : {})};
}
