import { scoped, requireMap, type Database,type StudyScope } from "./data-scope";
import { answerCut, type Direction, type Motive } from "./data-study";

type Original = {root:string; text:string; network:string; url:string; date:string; country:string|null;
  writer:string|null; direction:Direction; pos:number};
export function readQuotes(database:Database,s:StudyScope,m:Motive,country?:string,direction?:Direction) {
  return scoped(database,s,async (db,ctx)=>{
    const map = await requireMap(db,s,ctx);
    const params:unknown[] = [s.workspace,map,m.key,country ?? null,direction ?? null,
      JSON.stringify(m.verbatims.map((v,pos)=>({...v,pos}))),ctx.timezone];
    const cut = await answerCut(db,s,v=>"$"+params.push(v),true);
    const sql = `WITH originals AS (
      SELECT i.pos,original.id root,i.quote AS text,original.platform network,original.url,
        (original.published_at AT TIME ZONE $7)::date::text AS date,attr.country,
        original.source_author_label writer,${cut.direction} AS direction,count(*) OVER(PARTITION BY i.pos) matches
      FROM jsonb_to_recordset($6::jsonb) i(pos int, quote text, platform text, url text, published_at timestamptz)
      JOIN mentions original ON original.workspace_id=$1 AND original.url=i.url AND original.platform=i.platform
        AND original.published_at=i.published_at AND original.id=original.canonical_mention_id
      JOIN signal_mass_labeling_items item ON item.workspace_id=$1 AND item.map_id=$2 AND item.root_id=original.id
      JOIN signal_studio_roots r ON r.workspace_id=$1 AND r.root_id=item.root_id
      LEFT JOIN signal_mass_labeling_root_attributes attr ON attr.workspace_id=$1 AND attr.map_id=$2 AND attr.root_id=item.root_id
      ${cut.joins}
      WHERE r.metrics AND r.llm AND r.evidence AND r.text_valid AND item.text=original.text_clean
        AND i.quote<>'' AND strpos(original.text_clean,i.quote)>0 AND motive.motive_key=$3 AND ${cut.where}
    ) SELECT * FROM originals WHERE matches=1 AND ($4::text IS NULL OR country=$4)
      AND ($5::text IS NULL OR direction=$5) ORDER BY pos LIMIT 12`;
    const {rows}=await db.query<Original>(sql,params);
    // Compare only against verified originals in the same authorized snapshot.
    if (rows.length || !(country || direction)) return {rows,filteredEmpty:false};
    const unfiltered=[...params];
    unfiltered[3]=unfiltered[4]=null;
    const check=await db.query(`SELECT 1 FROM (${sql}) verified LIMIT 1`,unfiltered);
    return {rows,filteredEmpty:check.rows.length>0};
  });
}
