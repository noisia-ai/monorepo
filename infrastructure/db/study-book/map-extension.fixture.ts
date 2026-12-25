import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { requestTopicFacts } from "../signal-topic-facts";

// Start with the classified fixture's 204 roots. Hold the last 44 back until
// the second chapter. Only fixture construction reuses synthetic run receipts.
export async function mapExtension(client:PoolClient,workspace:string,refresh:()=>Promise<void>) {
  const a=randomUUID(),middle=randomUUID(),c=randomUUID(),sibling=randomUUID();
  const {mp:b}= (await client.query("SELECT mp FROM cuts WHERE w=$1",[workspace])).rows[0];
  async function fixture(work:()=>Promise<void>){
    await client.query("BEGIN");
    try{
      await client.query("SET LOCAL session_replication_role=replica");
      await work();
      await client.query("COMMIT");
    }catch(error){await client.query("ROLLBACK");throw error}
  }
  await fixture(async()=>{
    for (const [id,parent] of [[a,null],[middle,a],[c,null],[sibling,a]]) {
      await client.query(`INSERT INTO signal_mass_labeling_maps
        SELECT (jsonb_populate_record(NULL::signal_mass_labeling_maps,to_jsonb(m)||jsonb_build_object(
          'id',$2::uuid,'input_revision',m.input_revision+$4::int,'root_count',160,'map_digest','sha256:'||md5($2::uuid::text)||md5($2::uuid::text),
          'family_map_id',$3::uuid,'extends_map_id',$3::uuid,'extension',CASE WHEN $3 IS NOT NULL THEN '{}'::jsonb END))).*
        FROM signal_mass_labeling_maps m WHERE id=$1`,[b,id,parent,id===sibling?1:0]);
    }
    await client.query(`UPDATE signal_mass_labeling_maps SET family_map_id=$2,extends_map_id=$3,extension='{}'
      WHERE id=$1`,[b,a,middle]);
    await client.query(`INSERT INTO signal_mass_labeling_root_segments(workspace_id,map_id,root_id,hashtag_only,promotion_probability,candidate_count)
      SELECT w,$2,root,n%29=0,CASE WHEN n%11=0 THEN .9 ELSE .1 END,8 FROM labeled WHERE w=$1 AND n<=160`,[workspace,a]);
    for(const table of ["items","root_attributes","topic_probabilities","results","topics","attribute_states"]){
      const name="signal_mass_labeling_"+table;
      const subset=["topics","attribute_states"].includes(table)?"":"AND root_id IN (SELECT root FROM labeled WHERE w=$3 AND n<=160)";
      await client.query(`INSERT INTO ${name} SELECT (jsonb_populate_record(NULL::${name},
        to_jsonb(t)||jsonb_build_object('map_id',$2::uuid))).* FROM ${name} t WHERE map_id=$1 ${subset}`,
        subset?[b,a,workspace]:[b,a]);
    }
    // The extension reclassified a root already on A.
    await client.query(`UPDATE signal_mass_labeling_root_attributes SET category_focus='passing' WHERE map_id=$1
      AND root_id=(SELECT root FROM labeled WHERE w=$2 AND n=1)`,[b,workspace]);
  });
  async function select(map:string,classified?:()=>Promise<void>){
    await fixture(async()=>{
      for (const table of ["runs","selections"]) await client.query(
        `UPDATE signal_mass_labeling_${table} SET map_id=$2 WHERE workspace_id=$1`,[workspace,map]);
    });
    await client.query("INSERT INTO signal_studio_pending(workspace_id) VALUES($1)",[workspace]);
    await requestTopicFacts(client,workspace);
    await classified?.();
    await refresh();
  }
  await select(a);
  async function laterProjection(){
    const id=randomUUID();
    await fixture(async()=>{
      await client.query(`INSERT INTO signal_mass_labeling_maps
        SELECT (jsonb_populate_record(NULL::signal_mass_labeling_maps,to_jsonb(m)||jsonb_build_object(
          'id',$2::uuid,'input_revision',m.input_revision+1,'map_digest','sha256:'||md5($2::uuid::text)||md5($2::uuid::text),
          'extends_map_id',$1::uuid))).* FROM signal_mass_labeling_maps m WHERE id=$1`,[b,id]);
    });
    return id;
  }
  const setLicense=(allowed:boolean)=>fixture(async()=>{
    const changed=await client.query(`UPDATE signal_licensing_policy_usages SET decision=$2
      WHERE workspace_id=$1 AND usage_purpose='llm-processing'`,[workspace,allowed?"allowed":"prohibited"]);
    if(!changed.rowCount)throw Error("missing synthetic policy");
  });
  return {a,b,c,middle,sibling,setLicense,laterProjection,extend:(classified?:()=>Promise<void>)=>select(b,classified),project:(id:string)=>client.query(
    "UPDATE signal_studio_maps SET map_id=$2 WHERE workspace_id=$1",[workspace,id])};
}
