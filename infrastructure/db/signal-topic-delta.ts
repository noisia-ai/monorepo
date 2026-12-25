import type { PoolClient } from "pg";

type Client = Pick<PoolClient, "query">;
type Dependencies = { zone?:string; published: string; shape: string; imports: Record<string, unknown> };
type Prior = { map_id: string; dependencies: Dependencies | null; snapshot: string | null;
  edits_digest: string; source_digest: string; parent: string | null; extension: {new:number;changed:number;retired:number;copied:number}|null; root_count:number };

// 0317 has one physical slot per workspace. Readers see only the map
// published in the same transaction as the facts. Keep the FK to the slot
// stable across additions instead of rewriting the key of every fact.
export const publishedMap = (alias: string) =>
  `coalesce((to_jsonb(${alias})->'dependencies'->>'published')::uuid,${alias}.map_id)`;
export const publishedTopicFacts = `(WITH publication AS MATERIALIZED (
    SELECT workspace_id,map_id,${publishedMap("s")} published FROM signal_topic_fact_states s WHERE workspace_id=$1
  ) SELECT f.workspace_id,p.published map_id,f.root_id,f.topic_keys,f.metrics,f.evidence,
    f.published_at,f.platform,f.country,f.lang,f.author,f.amount,f.category_focus,f.names_category
    FROM publication p JOIN signal_topic_facts f USING(workspace_id,map_id))`;

// Only a direct additive extension or a correction on the same map may
// retain roots. Changing a policy, a question, a merge, the lexicon's
// empty-set default, or a previously authorized import forces a clean cut.
export async function topicDelta(client: Client, workspace:string, map:string, shape:string, edits:string, rights:string) {
  if (!(await client.query(`SELECT to_regclass('signal_root_changes') IS NOT NULL AND EXISTS (
    SELECT FROM pg_attribute WHERE attrelid='signal_mass_labeling_items'::regclass AND attname='ordinal' AND NOT attisdropped
  ) AND EXISTS (
    SELECT FROM pg_attribute WHERE attrelid='signal_topic_fact_states'::regclass AND attname='fact_snapshot' AND NOT attisdropped
  ) ready`)).rows[0]?.ready) return;
  const cut = (await client.query<Prior>(`SELECT s.map_id,s.dependencies,s.fact_snapshot::text snapshot,s.edits_digest,s.source_digest,
      (to_jsonb(m)->>'extends_map_id')::uuid parent,to_jsonb(m)->'extension' AS extension,m.root_count
    FROM signal_mass_labeling_maps m LEFT JOIN signal_topic_fact_states s ON s.workspace_id=m.workspace_id
    WHERE m.workspace_id=$1 AND m.id=$2`,[workspace,map])).rows[0];
  const imports = (await client.query(`WITH ${rights}
    SELECT coalesce(jsonb_object_agg(id,jsonb_build_array(data_source_id,metrics,evidence)),'{}'::jsonb) AS grants
    FROM authorized_imports`,[workspace])).rows[0].grants as Record<string,unknown>;
  const dependencies:Dependencies={published:map,shape,imports};
  const full={dependencies, roots:null, slot:map};
  const old=cut?.dependencies;
  if(!old || !cut.snapshot || cut.source_digest==="evicted" || old.shape!==shape || cut.edits_digest!==edits) return full;
  let prefix=0;
  if(old.published!==map) {
    const ext=cut.extension;
    if(cut.parent!==old.published || !ext || ext.retired!==0 || ext.changed!==0
      || ext.copied+ext.new!==cut.root_count || ext.new>4096) return full;
    prefix=ext.new;
  }
  if(Object.keys(old.imports).some(id=>JSON.stringify(old.imports[id])!==JSON.stringify(imports[id]))) return full;
  const added=Object.keys(imports).filter(id=>!(id in old.imports));
  const dirty=await client.query<{root_id:string}>(`WITH touched AS MATERIALIZED (
      SELECT root_id FROM signal_root_changes WHERE workspace_id=$1
        AND kind=ANY(ARRAY['mention','answer','input','membership','fact'])
        AND writing_xid>=pg_snapshot_xmin($3::pg_snapshot) AND NOT pg_visible_in_snapshot(writing_xid,$3::pg_snapshot)
      UNION ALL SELECT root_id FROM signal_mass_labeling_items WHERE workspace_id=$1 AND map_id=$2 AND ordinal<=$4
      UNION ALL SELECT mention_id FROM signal_mention_import_memberships WHERE workspace_id=$1 AND import_batch_id=ANY($5::uuid[])
      LIMIT 8193
    ) SELECT root_id FROM touched UNION ALL
      SELECT m.canonical_mention_id FROM touched t JOIN mentions m ON m.id=t.root_id AND m.workspace_id=$1
      WHERE m.canonical_mention_id IS DISTINCT FROM m.id AND m.canonical_mention_id IS NOT NULL`,
    [workspace,map,cut.snapshot,prefix,added]);
  if(dirty.rows.length>8192) return full;
  return {dependencies,previousZone:old.zone,slot:cut.map_id,roots:[...new Set(dirty.rows.map(r=>r.root_id))]};
}
