import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test from "node:test";
import type {Pool,PoolClient} from "pg";
import {createProcessingPolicyIdentitiesV1} from "./signal-processing-policy.fixture";
import {extendMassLabelingMapV1} from "../signal-mass-labeling-extension";

test("A15 | a proved append scores the same 100 roots without comparing whole manifests again",{
  skip:process.env.NOISIA_MFP_PG_CI!=="true",timeout:900000,
},async()=>{
  const {openDatabase}=await import(new URL("../../../scripts/dev-corpus/guard.mjs",import.meta.url).href);
  const pool:Pool=await openDatabase(),raw=await pool.connect();
  const q=raw.query.bind(raw),compared:number[]=[];
  try{
    assert.match((await q("SHOW server_version")).rows[0].server_version,/^17[.]/);
    for(const n of [100000,1000000]){
      await q("BEGIN");
      const {first,actors}=await createProcessingPolicyIdentitiesV1({database:pool,scoped:raw});
      const w=first.workspace_id,parent=randomUUID(),previous=randomUUID(),prep=randomUUID(),batch=randomUUID();
      const catalog=Array.from({length:8},(_,i)=>({topic_key:"topic_"+i,name:"Group "+i,definition:"Synthetic definition "+i}));
      await q(`SET LOCAL search_path=pg_temp,public,extensions;
        CREATE TEMP TABLE signal_workspace_features AS SELECT '${w}'::uuid workspace_id,'mass_labeling' feature;
        CREATE TEMP TABLE signal_mass_labeling_selections AS SELECT '${w}'::uuid workspace_id,'${parent}'::uuid map_id;
        CREATE TEMP TABLE signal_corpus_preparation_input_state AS SELECT '${w}'::uuid workspace_id,2::bigint input_revision;
        CREATE TEMP TABLE signal_corpus_preparation_runs AS SELECT '${w}'::uuid workspace_id,'${previous}'::uuid id,1::bigint input_revision,
          'completed' status,null::timestamptz policy_valid_until,now() completed_at,null::uuid previous_run_id,
          '{"eligible_roots":${n},"total_roots":${n}}'::jsonb counts,'[]'::jsonb accepted_imports;
        INSERT INTO signal_corpus_preparation_runs SELECT '${w}','${prep}',2,'completed',null,now(),'${previous}',
          '{"eligible_roots":${n+100},"new_roots":100,"reused_roots":${n},"removed_roots":0,"changed_roots":0}',
          '[{"import_batch_id":"${batch}"}]';
        CREATE TEMP TABLE signal_mass_labeling_maps AS SELECT '${parent}'::uuid id,'${w}'::uuid workspace_id,gen_random_uuid() source_engine_execution_id,
          '${previous}'::uuid preparation_run_id,1::bigint input_revision,'profile' embedding_config_digest,'sha256:'||repeat('a',64) map_digest,
          'context' entity_context_digest,gen_random_uuid() assignments_artifact_id,'a' assignments_digest,'${JSON.stringify(catalog)}'::jsonb catalog,
          ${n}::int root_count,gen_random_uuid() created_by_user_id,NULL::uuid consolidation_artifact_id,NULL::text consolidation_digest,
          NULL::uuid extends_map_id,NULL::uuid family_map_id,NULL::jsonb extension,now() created_at;
        CREATE TEMP TABLE signal_mass_labeling_topics AS SELECT '${w}'::uuid workspace_id,'${parent}'::uuid map_id,'topic_'||k topic_key,
          'd' definition_digest,'[]'::jsonb group_ids,array_fill(1::real,ARRAY[1024])::vector(1024) centroid FROM generate_series(0,7) k;
        CREATE TEMP TABLE signal_mass_labeling_product_estimates(workspace_id uuid,map_id uuid PRIMARY KEY,root_count int,input_characters bigint);
        CREATE TEMP TABLE signal_mass_labeling_items(LIKE public.signal_mass_labeling_items INCLUDING ALL);
        CREATE TEMP TABLE signal_mass_labeling_results(LIKE public.signal_mass_labeling_results INCLUDING ALL);
        CREATE TEMP TABLE signal_mass_labeling_study_interest_results(LIKE public.signal_mass_labeling_study_interest_results INCLUDING ALL);
        CREATE TEMP TABLE signal_mass_labeling_overrides(LIKE public.signal_mass_labeling_overrides INCLUDING ALL);
        CREATE TEMP TABLE signal_mass_labeling_localizations(LIKE public.signal_mass_labeling_localizations INCLUDING ALL);
        CREATE TEMP TABLE signal_mass_labeling_root_segments(LIKE public.signal_mass_labeling_root_segments INCLUDING ALL);
        CREATE TEMP TABLE signal_mass_labeling_topic_probabilities(LIKE public.signal_mass_labeling_topic_probabilities INCLUDING ALL);
        CREATE TEMP TABLE signal_corpus_preparation_items AS SELECT '${w}'::uuid workspace_id,'${prep}'::uuid run_id,md5(i::text)::uuid root_id,
          'eligible' disposition,'sha256:'||repeat(md5(i::text),2) fingerprint,'one' asset_sha256,'policy' chunk_policy_version,i
          FROM generate_series(1,${n+100}) i;
      CREATE TEMP VIEW signal_corpus_manifest_v1 AS SELECT * FROM signal_corpus_preparation_items;
        CREATE UNIQUE INDEX ON signal_corpus_preparation_items(run_id,root_id);
        INSERT INTO signal_mass_labeling_items SELECT workspace_id,'${parent}',root_id,i,fingerprint,fingerprint,0,fingerprint,'synthetic','[1]'
          FROM signal_corpus_preparation_items WHERE i<=${n};
        INSERT INTO signal_mass_labeling_results(workspace_id,map_id,root_id,run_id,call_id,status,probabilities)
          SELECT workspace_id,map_id,root_id,'${previous}',root_id,'labeled','{}' FROM signal_mass_labeling_items;
        CREATE TEMP TABLE signal_corpus_text_assets AS SELECT '${w}'::uuid workspace_id,'one' text_sha256,'policy' chunk_policy_version,
          'synthetic' full_text,'{"chunks":[{"start":0,"end":9,"sha256":"one"}]}'::jsonb chunks;
        CREATE TEMP TABLE signal_workspace_chunk_embeddings AS SELECT '${w}'::uuid workspace_id,'profile' config_digest,
          'one' chunk_sha256,array_fill(1::real,ARRAY[1024])::vector(1024) embedding;
        CREATE TEMP TABLE signal_mention_import_memberships AS SELECT workspace_id,'${batch}'::uuid import_batch_id,root_id mention_id
          FROM signal_corpus_preparation_items WHERE i>${n};
        CREATE TEMP TABLE mentions AS SELECT workspace_id,mention_id id,mention_id canonical_mention_id FROM signal_mention_import_memberships;
        ANALYZE pg_temp.signal_mass_labeling_items; ANALYZE pg_temp.signal_mass_labeling_results; ANALYZE pg_temp.signal_corpus_preparation_items;
        SELECT 1`);
      await q("ALTER TABLE pg_temp.signal_corpus_preparation_runs ADD COLUMN manifest_sources uuid[]");
      await q("UPDATE pg_temp.signal_corpus_preparation_runs SET manifest_sources=ARRAY[previous_run_id] WHERE previous_run_id IS NOT NULL");
      await q("CREATE TEMP TABLE signal_map_layers(LIKE public.signal_map_layers INCLUDING ALL)");
      for(const name of ["sources","pins","items","results","probabilities","segments"]){
        await q("SET LOCAL search_path=pg_catalog");
        const view=(await q("SELECT pg_get_viewdef($1::regclass,false) sql",["public.signal_map_"+name+"_v1"])).rows[0].sql;
        await q("SET LOCAL search_path=pg_temp,public,extensions");
        await q("CREATE TEMP VIEW signal_map_"+name+"_v1 AS "+view.replaceAll("public.","pg_temp."));
      }
      await q("SAVEPOINT baseline");
      async function extend(fast:boolean) {
        let compare=0,copy=0;
        const query=async(sql:string,params:unknown[])=>{
          if(/^(BEGIN|COMMIT|ROLLBACK|SET LOCAL search_path)/.test(sql))return q("SELECT 1");
          if(sql.includes("FULL JOIN old USING(root_id)"))compare++;
          const start=performance.now();
          const answer=await q(sql,params);
          if(sql.startsWith("INSERT INTO signal_mass_labeling_items(")||sql.includes("INSERT INTO signal_mass_labeling_results("))copy+=performance.now()-start;
          return answer;
        };
        const database={query,connect:async()=>({query,release(){}})} as unknown as Pool;
        const start=performance.now();
        const out=await extendMassLabelingMapV1({workspace_id:w,actor_user_id:actors.internal,database,
          parts:{context:async()=>({digest:"context"})}});
        console.log("A15 extension",JSON.stringify({n,fast,total:Math.round(performance.now()-start),physical:Math.round(copy),compare}));
        assert.equal(out.extension.new,100);
        assert.equal(out.extension.classification.pending,100);
        assert.equal(out.root_count,n+100);
        const rows=(await q(`SELECT root_id,input_digest,root_fingerprint,ordinal,candidates FROM signal_map_items_v1
          WHERE map_id=$1 AND ordinal<=100 ORDER BY ordinal`,[out.map_id])).rows;
        assert.equal(rows.length,100);
        // Compare complete multisets in both directions. A left join from
        // the child would not detect a missing inherited row or a duplicate.
        const diff=await q(`WITH old_items AS MATERIALIZED (
            SELECT root_id,ordinal+100 AS ordinal,input_digest,root_fingerprint,chunk_index,chunk_sha256,text,candidates
              FROM signal_map_items_v1 WHERE map_id=$1
          ), new_items AS MATERIALIZED (
            SELECT root_id,ordinal,input_digest,root_fingerprint,chunk_index,chunk_sha256,text,candidates
              FROM signal_map_items_v1 WHERE map_id=$2 AND ordinal>100
          ), prior AS MATERIALIZED (
            SELECT root_id,call_id,run_id,status,probabilities,error_code,created_at FROM signal_map_results_v1 WHERE map_id=$1
          ), carried AS MATERIALIZED (
            SELECT root_id,call_id,run_id,status,probabilities,error_code,created_at FROM signal_map_results_v1 WHERE map_id=$2
          )
          SELECT 1 FROM ((TABLE old_items EXCEPT ALL TABLE new_items) UNION ALL (TABLE new_items EXCEPT ALL TABLE old_items)) i
          UNION ALL SELECT 1 FROM ((TABLE prior EXCEPT ALL TABLE carried) UNION ALL (TABLE carried EXCEPT ALL TABLE prior)) r
          LIMIT 1`,[parent,out.map_id]);
        assert.equal(diff.rowCount,0);
        if(fast)compared.push(compare);
        return {rows,extension:out.extension};
      }
      await q("UPDATE signal_corpus_preparation_runs SET previous_run_id=NULL");
      const expected=await extend(false);
      await q("ROLLBACK TO SAVEPOINT baseline");
      assert.deepEqual(await extend(true),expected);
      await q("ROLLBACK");
    }
    assert.deepEqual(compared,[0,0]);
  }finally{await q("ROLLBACK");raw.release();await pool.end();}
});
