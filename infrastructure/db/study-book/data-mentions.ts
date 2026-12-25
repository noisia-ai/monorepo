import { requireDescendant } from "./study-map";
import { readMentionCut } from "../signal-workspace-topics-serving";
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

type Stratum = "red"|"mes"|"pais"|"idioma"|"foco"|"direccion";

// At most n strata can contribute, and at most n roots from each. Keep only
// UUIDs in each group. The lateral top-n and the final round-robin never sort
// the full set of excerpts. All strata, including singletons, enter the draw.
export function sampleSelection(seed:string,limit:string) {
  return `SELECT pick.root_id,pick.turn,g.tie
    FROM (SELECT array_agg(root_id) roots,md5(stratum::text || ${seed}::text) tie
          FROM eligible GROUP BY stratum ORDER BY tie LIMIT ${limit}) g
    CROSS JOIN LATERAL unnest(ARRAY(
      SELECT id FROM unnest(g.roots) id
      ORDER BY md5(id::text || ${seed}::text),id LIMIT ${limit}
    )) WITH ORDINALITY pick(root_id,turn)
    ORDER BY pick.turn,g.tie,pick.root_id LIMIT ${limit}`;
}

export async function readSample(database:Database,s:StudyScope,f:Filters & {estrato:Stratum;n:number}) {
  if (!s.study || !s.team) deny();
  const {n,estrato,...filters}=f;
  if (!Number.isInteger(n) || n<1 || n>60) unsupported("limite");
  const page=await queryMentions(database,s,{...filters,orden:"fecha",limite:n},estrato);
  return page.items;
}

export function readMentions(database:Database,s:StudyScope,f:Search) {
  return queryMentions(database,s,f);
}

async function queryMentions(database:Database,s:StudyScope,f:Search,stratum?:Stratum) {
  const {timezone,map:base,measurement} = await scoped(database,s,async (_,ctx)=>ctx);
  const args:Parameters<typeof readMentionCut>[0] = {
    studyMap:s.study ? async(db,current)=>{
      const ctx=await authorizeStudyScope(db,s);
      const pinned=await requireMap(db,s,ctx);
      if(current!==ctx.currentMap)await requireDescendant(db,s.workspace,pinned,current);
      if(base!==pinned || measurement!==ctx.measurement) deny();
      return pinned;
    } : undefined,
    database,studyLimits:true,workspace_id:s.workspace,actor_user_id:s.actor,timezone,imported_fallback:true,with_attributes:true,
    date_from:f.periodo.from,date_to:f.periodo.to,platforms:f.red ? [f.red] : [],language:f.idioma,
    countries:f.pais ? [f.pais] : undefined,category_focus:focusLabels(f.foco),topic:f.topic,limit:1,
  };
  // Both passes verify the same native population and evidence rights.
  // mentionPage also binds the cursor to the text and study-only filters.
  const page = await readMentionCut(args);
  if (!page || page.workspace_id!==s.workspace || !page.is_current) deny();
  if (!page.mention_attributes?.current || !page.filters.category_focus) unsupported(f.pais ? "pais" : "foco");
  const studyFilter = !!(stratum==="direccion" || f.motive || f.direccion || f.marca || f.orden==="probabilidad");
  if (studyFilter && !s.study || f.marca && f.marca!=="cliente") unsupported(f.marca ? "marca" : f.motive ? "motivo" : f.direccion ? "direccion" : "orden");
  const {offset,next}=stratum ? {offset:0,next:undefined} : mentionPage(s,f,s.study && base ? base : page.scope_digest);
  let hits:Hit[]|undefined;
  await readMentionCut({...args,rootKeysOnly:true,expected_scope_digest:page.scope_digest,known_collected:page.collected_version},async (db,map,sql,params)=>{
    if (!map || (s.study ? base : await requireMap(db,s,await authorizeStudyScope(db,s)))!==map) deny();
    const bind = (v:unknown)=>"$"+params.push(v);
    const voice = await voiceCut(db,s,map,f.voz,bind);
    const study = studyFilter ? await answerCut(db,{...s,study:measurement??s.study},bind,!!f.motive) : null;
    const rank = f.orden==="fecha" ? "m.published_at" : f.orden==="engagement" ? "r.interactions" : study!.probability;
    // Isolate the period's GIN search from the canonical-id equality. Pushing
    // that equality into the scan makes Postgres underestimate matches and
    // tokenize every row instead. Keep the visible cut and rights authoritative.
    const text=f.texto?.trim();
    const predicate=text ? lexicalSql(queryMode(text),params.push(text)).match : "";
    const frontSize=128;
    const frontIds="ANY(ARRAY(SELECT root_id FROM front))";
    const mentions=(front:boolean)=>text ? `(SELECT m.id,m.workspace_id,m.canonical_mention_id,m.published_at,m.text_clean,m.url,m.source_author_label
      FROM mentions m WHERE m.workspace_id=$1 ${front ? `AND m.id=${frontIds}` : ""}
        AND m.published_at>=($3::date::timestamp AT TIME ZONE $5::text)
        AND m.published_at<(($4::date+1)::timestamp AT TIME ZONE $5::text)
        AND (${predicate}) OFFSET 0)` : "mentions";
    const date=`(m.published_at AT TIME ZONE ${bind(timezone)})`;
    // The cut carries root keys only: country comes from the map's own attribute.
    const select=`hit.platform AS network,attr.country,attr.country_source AS source,
      attr.category_focus AS focus,r.interactions::float8,r.views::float8,${study?.direction ?? "NULL::text"} AS direction`;
    const mapParam=bind(map);
    const population=(front=false)=>`FROM ${front ? "front" : "visible"} hit JOIN ${mentions(front)} m ON m.workspace_id=$1 AND m.id=hit.root_id AND m.id=m.canonical_mention_id
      JOIN signal_mass_labeling_items item ON item.workspace_id=$1 AND item.map_id=${mapParam} AND item.root_id=hit.root_id
      JOIN signal_mass_labeling_root_attributes attr ON attr.map_id=item.map_id AND attr.root_id=item.root_id AND attr.workspace_id=$1
      JOIN signal_studio_roots r ON r.workspace_id=$1 AND r.root_id=item.root_id
      ${voice.join} ${study?.joins ?? ""}
      WHERE r.metrics AND r.llm AND r.evidence AND r.text_valid AND item.text=m.text_clean AND m.published_at IS NOT NULL
        ${front && f.orden==="engagement" ? `AND ((SELECT count(*)<${frontSize} FROM front)
          OR hit.interactions>(SELECT min(interactions) FROM front))` : ""}
        ${front ? `AND item.root_id=${frontIds} AND attr.root_id=${frontIds} AND r.root_id=${frontIds} AND v.root_id=${frontIds}` : ""}
        AND ${voice.where} AND ${study?.where ?? "true"}
        ${f.marca ? "AND target.choice='own_brand'" : ""}
        ${f.motive ? "AND motive.motive_key="+bind(f.motive) : ""}
        ${f.direccion ? "AND ("+study!.direction+")="+bind(f.direccion) : ""}`;
    const detail=`left(m.text_clean,2000) AS text,m.url,m.source_author_label writer,${date}::date::text AS date`;
    let query:string;
    if (stratum) {
      const group={red:"hit.platform",mes:`to_char(${date},'YYYY-MM')`,pais:"attr.country",
        idioma:"r.lang",foco:"attr.category_focus",direccion:study?.direction}[stratum];
      if (!group) unsupported("corte");
      query=`WITH visible AS (${sql}), eligible AS MATERIALIZED (
        SELECT hit.root_id,${select},${group} AS stratum ${population()}
      ), chosen AS (${sampleSelection(bind(s.study),bind(f.limite))})
      SELECT e.root_id AS root,e.network,e.country,e.source,e.focus,e.interactions,e.views,e.direction,${detail}
      FROM chosen c JOIN eligible e USING(root_id) JOIN mentions m ON m.workspace_id=$1 AND m.id=c.root_id
      ORDER BY c.turn,c.tie,c.root_id`;
    } else {
      const limit=bind(f.limite+1),skip=bind(offset);
      const ranked=f.orden==="fecha" ? `
        SELECT h.root_id,h.platform FROM visible h
        JOIN mentions s ON s.workspace_id=$1 AND s.id=h.root_id
        WHERE s.published_at IS NOT NULL
        ORDER BY s.published_at DESC,h.root_id` : `
        SELECT h.root_id,h.platform,s.interactions FROM visible h
        JOIN signal_studio_roots s ON s.workspace_id=$1 AND s.root_id=h.root_id
        WHERE s.metrics AND s.llm AND s.evidence AND s.text_valid
        ORDER BY s.interactions DESC NULLS LAST`;
      const search=(front=false)=>`WITH visible AS (${sql})${front ? `, front AS MATERIALIZED (${ranked} LIMIT ${frontSize})` : ""}
        SELECT hit.root_id AS root,${select},${detail} ${population(front)}
        ORDER BY ${rank} DESC NULLS LAST,m.published_at DESC,hit.root_id
        LIMIT ${limit} OFFSET ${skip}`;
      // Only a full page plus its cursor witness strictly above the boundary
      // is conclusive. A tie, a sparse term or a deep cursor can require the
      // complete indexed search in the same authorized snapshot.
      if (text && !study && offset+f.limite<frontSize) {
        const first=await db.query<Hit>(search(true),params);
        if (first.rows.length>f.limite) {
          hits=first.rows;
          return;
        }
      }
      // Keep the GIN bitmap exact on a large cut without changing the
      // connection defaults or the study's statement timeout.
      if (text) await db.query("SET LOCAL work_mem='16MB'");
      query=search();
    }
    const result=await db.query<Hit>(query,params);
    hits = result.rows;
  });
  if (!hits) deny();
  return {items:hits.slice(0,f.limite),...(hits.length>f.limite && next ? {cursor:next} : {})};
}
