import type {PoolClient} from "pg";
import type {SignalMentionAttributeCountsV1} from "./signal-mention-attributes";

type Client=Pick<PoolClient,"query">;
type Counts=Pick<SignalMentionAttributeCountsV1,"mentions"|"countries"|"country_sources"|"category_focus"|"focus_asked">;
type Row={country:string|null;country_source:keyof Counts["country_sources"]|null;category_focus:keyof Counts["category_focus"]};

// Mark the snapshot BEFORE resolving the questions. A writer committing
// during the refresh will still be in the following refresh's input set.
export const attributeCheckpointSql = `SELECT pg_current_snapshot()::text snapshot,
  to_regclass('signal_root_changes') IS NOT NULL AND EXISTS(SELECT FROM pg_attribute
    WHERE attrelid='signal_mass_labeling_attribute_states'::regclass AND attname='attribute_snapshot' AND NOT attisdropped) ready`;

export async function attributeDelta(client:Client,workspace:string,map:string,digest:string) {
  const baseline=(await client.query<Counts & {snapshot:string}>(`SELECT s.mentions,s.countries,s.country_sources,s.category_focus,
      s.attribute_snapshot::text snapshot FROM signal_mass_labeling_attribute_states s
    JOIN signal_mass_labeling_maps m ON m.workspace_id=s.workspace_id AND m.id=s.map_id AND m.root_count=s.mentions
    WHERE s.workspace_id=$1 AND s.map_id=$2 AND s.sources_digest=$3 AND s.attribute_snapshot IS NOT NULL`,
    [workspace,map,digest])).rows[0];
  if (!baseline) return inheritAttributes(client,workspace,map,digest);
  const changes=await client.query<{root_id:string}>(`SELECT d.root_id FROM signal_root_changes d
    JOIN signal_mass_labeling_items i ON i.workspace_id=d.workspace_id AND i.map_id=$2 AND i.root_id=d.root_id
    WHERE d.workspace_id=$1 AND d.kind IN ('mention','input','answer')
      AND d.writing_xid>=pg_snapshot_xmin($3::pg_snapshot) AND NOT pg_visible_in_snapshot(d.writing_xid,$3::pg_snapshot)
    LIMIT 4097`,[workspace,map,baseline.snapshot]);
  if(changes.rows.length>4096) return;
  const roots=[...new Set(changes.rows.map(row=>row.root_id))];
  const read=async()=> (await client.query<Row>(`SELECT country,country_source,category_focus FROM signal_mass_labeling_root_attributes
    WHERE workspace_id=$1 AND map_id=$2 AND root_id=ANY($3::uuid[])`,[workspace,map,roots])).rows;
  const previous=await read();
  if(previous.length!==roots.length)return;
  return {roots,inherited:false, async counts() {
    const next=await read();
    if(next.length!==roots.length)throw new Error("mention_attributes_incomplete");
    return adjustedAttributeCounts(baseline,previous,next);
  }};
}

// 0307 is read by (map_id, root_id), including for historical maps.
// Carry the old physical rows intact, but never run country and focus
// resolution or a histogram aggregation over those rows a second time.
async function inheritAttributes(client: Client,workspace:string,map:string,digest:string) {
  const parent=(await client.query<{id:string;added:number}>(`
    SELECT p.id,m.root_count-p.root_count added
    FROM signal_mass_labeling_maps m JOIN signal_mass_labeling_maps p
      ON p.workspace_id=m.workspace_id AND p.id=m.extends_map_id
    WHERE m.workspace_id=$1 AND m.id=$2 AND (m.extension->>'changed')::int=0
      AND (m.extension->>'retired')::int=0 AND (m.extension->>'copied')::int=p.root_count
      AND (m.extension->>'new')::int=m.root_count-p.root_count AND m.root_count-p.root_count BETWEEN 1 AND 4096
      AND NOT EXISTS(SELECT FROM signal_mass_labeling_attribute_states WHERE map_id=$2)
      AND NOT EXISTS(SELECT FROM signal_mass_labeling_root_attributes WHERE map_id=$2)`,[workspace,map])).rows[0];
  if(!parent)return;
  await client.query("SELECT pg_advisory_xact_lock(hashtextextended('mfp-mention-attributes:'||$1,0))",[parent.id]);
  const base=(await client.query<Counts & {snapshot:string}>(`
    SELECT s.mentions,s.countries,s.country_sources,s.category_focus,s.attribute_snapshot::text snapshot
    FROM signal_mass_labeling_attribute_states s JOIN signal_mass_labeling_maps m
      ON m.workspace_id=s.workspace_id AND m.id=s.map_id AND m.root_count=s.mentions
    WHERE s.workspace_id=$1 AND s.map_id=$2 AND s.sources_digest=$3 AND s.attribute_snapshot IS NOT NULL`,
    [workspace,parent.id,digest])).rows[0];
  if(!base)return;
  const rows=(await client.query<{root_id:string;ordinal:number}>(`
    WITH changed AS MATERIALIZED (
      SELECT root_id FROM signal_root_changes WHERE workspace_id=$1 AND kind IN ('mention','input','answer')
        AND writing_xid>=pg_snapshot_xmin($3::pg_snapshot) AND NOT pg_visible_in_snapshot(writing_xid,$3::pg_snapshot)
        LIMIT 4097
    )
    SELECT root_id,ordinal FROM signal_mass_labeling_items WHERE workspace_id=$1 AND map_id=$2 AND ordinal<=$4
    UNION SELECT i.root_id,i.ordinal FROM changed d JOIN signal_mass_labeling_items i
      ON i.workspace_id=$1 AND i.map_id=$2 AND i.root_id=d.root_id
    UNION SELECT NULL::uuid,NULL::int WHERE (SELECT count(*) FROM changed)>4096`,
    [workspace,map,base.snapshot,parent.added])).rows;
  if(rows.some(r=>!r.root_id)||rows.length>4096||rows.filter(r=>r.ordinal<=parent.added).length!==parent.added)return;
  const roots=rows.map(r=>r.root_id);
  const read=async(id:string)=>(await client.query<Row>(`
    SELECT country,country_source,category_focus FROM signal_mass_labeling_root_attributes
    WHERE workspace_id=$1 AND map_id=$2 AND root_id=ANY($3::uuid[])`,[workspace,id,roots])).rows;
  const previous=await read(parent.id);
  if(previous.length!==roots.length-parent.added)return;
  const copied=await client.query(`
    INSERT INTO signal_mass_labeling_root_attributes(workspace_id,map_id,root_id,country,country_source,category_focus,category_focus_probability)
    SELECT workspace_id,$2,root_id,country,country_source,category_focus,category_focus_probability
    FROM signal_mass_labeling_root_attributes WHERE workspace_id=$1 AND map_id=$3`,[workspace,map,parent.id]);
  if(copied.rowCount!==base.mentions) throw new Error("mention_attributes_incomplete");
  return {roots,inherited:true,async counts(){
    const next=await read(map);
    if(next.length!==roots.length)throw new Error("mention_attributes_incomplete");
    return adjustedAttributeCounts(base,previous,next);
  }};
}

// A histogram stores the three marginals, not the joint distribution.
// Apply signed observations instead of scanning the whole map to regroup.
export function adjustedAttributeCounts(base:Counts,previous:Row[],next:Row[]): Counts {
  const countries=new Map(base.countries.map(c=>[c.country,c.mentions]));
  const country_sources={...base.country_sources},category_focus={...base.category_focus};
  const add=(r:Row,sign:number)=>{
    countries.set(r.country,(countries.get(r.country)??0)+sign);
    country_sources[r.country_source??"none"]+=sign;
    category_focus[r.category_focus]+=sign;
  };
  for(const row of previous)add(row,-1);
  for(const row of next)add(row,1);
  const mentions=base.mentions-previous.length+next.length;
  for(const values of [[...countries.values()],Object.values(country_sources),Object.values(category_focus)]) {
    if(values.some(v=>!Number.isSafeInteger(v)||v<0)||values.reduce((a,b)=>a+b,0)!==mentions)
      throw new Error("mention_attributes_inconsistent_counts");
  }
  return {mentions,country_sources,category_focus,focus_asked:category_focus.undetermined<mentions,
    countries:[...countries].filter(([,n])=>n>0).map(([country,mentions])=>({country,mentions}))
      .sort((a,b)=>b.mentions-a.mentions||String(a.country).localeCompare(String(b.country)))};
}
