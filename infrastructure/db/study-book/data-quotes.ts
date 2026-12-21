import { containsQuote, quoteText } from "./quote-text";
import { scoped, requireMap, type Database,type StudyScope } from "./data-scope";
import { answerCut, type Direction, type Motive } from "./data-study";

type Original = {root:string; text:string; network:string; url:string; date:string; country:string|null;
  writer:string|null; direction:Direction; pos:number};
export function readQuotes(database:Database,s:StudyScope,m:Motive,country?:string,direction?:Direction) {
  return scoped(database,s,async (db,ctx)=>{
    const map = await requireMap(db,s,ctx);
    const params:unknown[] = [s.workspace,map,m.key,
      JSON.stringify(m.verbatims.map((v,pos)=>({...v,pos,literal:quoteText(v.quote)}))),ctx.timezone];
    const cut = await answerCut(db,s,v=>"$"+params.push(v),true);
    const sql = `
      SELECT i.pos,original.id root,i.quote AS text,original.platform network,original.url,
        (original.published_at AT TIME ZONE $5)::date::text AS date,attr.country,
        original.source_author_label writer,${cut.direction} AS direction,
        CASE WHEN strpos(original.text_clean,'&')>0 THEN original.text_clean END AS source
      FROM jsonb_to_recordset($4::jsonb) i(pos int, quote text, literal text, platform text, url text, published_at timestamptz)
      JOIN mentions original ON original.workspace_id=$1 AND original.url=i.url AND original.platform=i.platform
        AND original.published_at=i.published_at AND original.id=original.canonical_mention_id
      JOIN signal_mass_labeling_items item ON item.workspace_id=$1 AND item.map_id=$2 AND item.root_id=original.id
      JOIN signal_studio_roots r ON r.workspace_id=$1 AND r.root_id=item.root_id
      LEFT JOIN signal_mass_labeling_root_attributes attr ON attr.workspace_id=$1 AND attr.map_id=$2 AND attr.root_id=item.root_id
      ${cut.joins}
      WHERE r.metrics AND r.llm AND r.evidence AND r.text_valid AND item.text=original.text_clean
        AND i.literal<>'' AND (strpos(original.text_clean,i.literal)>0 OR strpos(original.text_clean,'&')>0)
        AND motive.motive_key=$3 AND ${cut.where} ORDER BY i.pos`;
    const result=await db.query<Original & {source:string|null}>(sql,params);
    // Plain originals matched in SQL. For encoded originals verify the decoded
    // text before checking uniqueness. A filter cannot disambiguate a source.
    const unique=new Map<number,Original|null>();
    for (const {source,...row} of result.rows) {
      if (source!==null && !containsQuote(source,row.text)) continue;
      unique.set(row.pos,unique.has(row.pos)?null:row);
    }
    const verified=[...unique.values()].filter((row):row is Original=>row!==null);
    const rows=verified.filter(row=>(!country || row.country===country) &&
      (!direction || row.direction===direction)).slice(0,12);
    return {rows,filteredEmpty:!rows.length && !!verified.length};
  });
}
