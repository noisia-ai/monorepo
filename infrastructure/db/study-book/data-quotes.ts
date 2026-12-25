import { containsQuote, quoteText } from "./quote-text";
import { scoped, requireMap, type Database,type StudyScope } from "./data-scope";
import { answerCut, type Direction, type Motive } from "./data-study";

type Original = {root:string; text:string; network:string; url:string; date:string; country:string|null;
  writer:string|null; direction:Direction; pos:number; language_fallback?:boolean};

// Order before LIMIT. Existing studies retain their original order and reference digests.
export function quotePreferenceSql(preference: Awaited<ReturnType<typeof answerCut>>["preference"], params: unknown[]) {
  if (!preference) return { column: "", order: "" };
  const lang = "$"+params.push(preference.language);
  const countries = "$"+params.push(preference.countries);
  return {
    column: `, lower(split_part(replace(trim(original.language),'_','-'),'-',1)) IS DISTINCT FROM ${lang}::text AS language_fallback`,
    order: `language_fallback, coalesce(attr.country=ANY(${countries}::text[]),false) DESC,`
  };
}
export function readQuotes(database:Database,s:StudyScope,m:Motive,country?:string,direction?:Direction) {
  return scoped(database,s,async (db,ctx)=>{
    const map = await requireMap(db,s,ctx);
    const params:unknown[] = [s.workspace,map,m.key,
      JSON.stringify(m.verbatims.map((v,pos)=>({...v,pos,literal:quoteText(v.quote)}))),ctx.timezone];
    const cut = await answerCut(db,s,v=>"$"+params.push(v),true);
    const preference=quotePreferenceSql(cut.preference,params);
    const sql = `
      SELECT i.pos,original.id root,i.quote AS text,original.platform network,original.url,
        (original.published_at AT TIME ZONE $5)::date::text AS date,attr.country,
        original.source_author_label writer,${cut.direction} AS direction${preference.column},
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
        AND motive.motive_key=$3 AND ${cut.where} ORDER BY ${preference.order} i.pos`;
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

// Story voices are whole original mentions, not excerpts of the model's top
// verbatims. Apply the study's target, market, lexicon and membership first.
export function readShortQuotes(database: Database, s: StudyScope, m: Motive,
  period: {from:string;to:string}, country?:string, direction?:Direction) {
  return scoped(database,s,async (db,ctx)=>{
    const map=await requireMap(db,s,ctx);
    const params:unknown[]=[s.workspace,map,m.key,ctx.timezone,period.from,period.to,country ?? null,direction ?? null];
    const cut=await answerCut(db,s,v=>"$"+params.push(v),true);
    const preference=quotePreferenceSql(cut.preference,params);
    const result=await db.query<Original>(`
      SELECT original.id root,original.text_clean AS text,original.platform network,original.url,
        (original.published_at AT TIME ZONE $4)::date::text AS date,attr.country,
        original.source_author_label writer,${cut.direction} AS direction${preference.column}
      FROM signal_mass_labeling_items item
      JOIN mentions original ON original.workspace_id=item.workspace_id AND original.id=item.root_id
        AND original.id=original.canonical_mention_id AND item.text=original.text_clean
      JOIN signal_studio_roots r ON r.workspace_id=item.workspace_id AND r.root_id=item.root_id
      LEFT JOIN signal_mass_labeling_root_attributes attr ON attr.workspace_id=item.workspace_id
        AND attr.map_id=item.map_id AND attr.root_id=item.root_id
      ${cut.joins}
      WHERE item.workspace_id=$1 AND item.map_id=$2 AND motive.motive_key=$3 AND ${cut.where}
        AND r.metrics AND r.llm AND r.evidence AND r.text_valid
        AND (original.published_at AT TIME ZONE $4)::date BETWEEN $5::date AND $6::date
        AND ($7::text IS NULL OR attr.country=$7) AND ($8::text IS NULL OR (${cut.direction})=$8)
        AND original.url ~* '^https?://[^[:space:]]+$' AND length(original.platform) BETWEEN 1 AND 30
        AND length(btrim(original.text_clean)) BETWEEN 1 AND 260
        AND length(regexp_replace(btrim(original.text_clean),'[\u{10000}-\u{10FFFF}]','xx','g'))<=260
        AND original.text_clean !~* '(@[[:alnum:]_.]+|https?://|www[.])'
      ORDER BY ${preference.order} membership.probability DESC,original.published_at DESC,original.id LIMIT 12`,params);
    const rows=result.rows.filter(row=>quoteText(row.text).length>0 && quoteText(row.text).length<=260)
      .map((row,pos)=>({...row,pos}));
    return {rows,filteredEmpty:false};
  });
}
