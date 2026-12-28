import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {randomUUID} from "node:crypto";
import {readFile} from "node:fs/promises";
import test from "node:test";
import pg from "pg";
import {prepareMassLabelingMapScoresV1,insertMassLabelingMapItemsV1} from "../signal-mass-labeling-map-sql";
import {analyzeExtensionV1,stageFamilyPageV1} from "../signal-mass-labeling-extension";

test("P3 | copy versus private family pages, cold statistics and crash recovery",{
  skip:process.env.NOISIA_MFP_PG_CI!=="true",timeout:600000
},async()=>{
  const url=new URL(process.env.DATABASE_URL!);
  assert.equal(url.hostname,"127.0.0.1");
  assert.equal(url.pathname,"/noisia_mfp_ci");
  const schema="family_"+randomUUID().replaceAll("-","");
  const client=new pg.Client({connectionString:url.href});
  await client.connect();
  const q=client.query.bind(client);
  const workspace=randomUUID(),parent=randomUUID(),prep=randomUUID(),copy=randomUUID(),target=randomUUID();
  const input={workspace_id:workspace,parent_id:parent,preparation_id:prep,target_id:target,first_ordinal:10001,page_size:5000};
  const tables=["items","results","root_segments","topic_probabilities","study_interest_results","family_pages"];
  try{
    await q(`CREATE SCHEMA ${schema}; SET search_path=${schema},public,extensions; SET statement_timeout='28s'`);
    // Keep physical layout, indexes, generated columns and checks. Isolate the
    // family read path from unrelated imports, scoring, payment and triggers.
    for(const name of tables)await q(`CREATE TABLE signal_mass_labeling_${name}
      (LIKE public.signal_mass_labeling_${name} INCLUDING ALL) WITH (autovacuum_enabled=false)`);
    await q(`CREATE TABLE signal_mass_labeling_maps(workspace_id uuid,id uuid PRIMARY KEY,root_count int,extends_map_id uuid,preparation_run_id uuid);
      CREATE TABLE signal_corpus_preparation_items(workspace_id uuid,run_id uuid,root_id uuid PRIMARY KEY,disposition text,fingerprint text);
      CREATE VIEW signal_corpus_manifest_v1 AS SELECT * FROM signal_corpus_preparation_items;
      INSERT INTO signal_mass_labeling_maps VALUES('${workspace}','${parent}',100000,null,null)`);
    const ddl=await readFile(new URL("./0404_signal_family_pages.sql",import.meta.url),"utf8");
    await q(ddl.slice(ddl.indexOf("CREATE VIEW"),ddl.indexOf("REVOKE ALL ON FUNCTION"))
      .replaceAll("search_path=public,extensions,pg_temp","search_path="+schema+",public,extensions,pg_temp"));
    await q(`CREATE TABLE population AS SELECT n,md5(n::text)::uuid root_id,
      'sha256:'||repeat(md5(n::text),2) digest FROM generate_series(1,110000) n;
      INSERT INTO signal_corpus_preparation_items SELECT '${workspace}','${prep}',root_id,'eligible',digest FROM population`);
    await q(`CREATE TABLE signal_mass_labeling_topics(map_id uuid,topic_key text,centroid vector(1024));
      CREATE TABLE signal_mass_labeling_product_estimates(workspace_id uuid,map_id uuid PRIMARY KEY,root_count int,input_characters bigint);
      INSERT INTO signal_mass_labeling_topics SELECT id,'topic_'||k,array_fill(1::real,ARRAY[1024])::vector
      FROM unnest(ARRAY['${copy}'::uuid,'${target}'::uuid]) id CROSS JOIN generate_series(0,69) k`);
    const catalog=Array.from({length:70},(_,k)=>({topic_key:"topic_"+k,name:"Group "+k,definition:"Synthetic definition "+k}));
    const write=async(id:string,base:boolean)=>{
      const where=base?"n<=100000":"n>100000";
      if(!base){
        await q(`CREATE TEMP TABLE mass_chunks ON COMMIT DROP AS SELECT root_id,digest fingerprint,
          'synthetic'::text full_text,0 chunk_index,digest chunk_sha256,0 start_offset,9 end_offset,
          array_fill(1::real,ARRAY[1024])::vector(1024) embedding FROM population WHERE n>100000;
          CREATE UNIQUE INDEX ON mass_chunks(root_id,chunk_index); ANALYZE mass_chunks`);
        await prepareMassLabelingMapScoresV1(client,id);
        await insertMassLabelingMapItemsV1(client,{workspace_id:workspace,map_id:id,catalog,map_digest:"sha256:"+"1".repeat(64),expected_roots:10000});
      }else await q(`INSERT INTO signal_mass_labeling_items SELECT '${workspace}','${id}',root_id,n-${base?0:100000},
        digest,digest,0,digest,'synthetic '||n,'[1,2,3,4,5,6,7,8]'::jsonb FROM population WHERE ${where}`);
      await q(`INSERT INTO signal_mass_labeling_root_segments(workspace_id,map_id,root_id,hashtag_only,promotion_probability,candidate_count)
        SELECT '${workspace}','${id}',root_id,false,${base?"0.2":"null"},8 FROM population WHERE ${where}`);
      if(!base){
        await q(`INSERT INTO signal_mass_labeling_topic_probabilities
          SELECT workspace_id,map_id,root_id,c.value->>'topic_key',c.ordinality-1,null
          FROM signal_mass_labeling_items CROSS JOIN LATERAL jsonb_array_elements(candidates) WITH ORDINALITY c
          WHERE map_id=$1`,[id]);
      }else await q(`INSERT INTO signal_mass_labeling_topic_probabilities SELECT '${workspace}','${id}',root_id,'topic_'||k,k,${base?"0.8":"null"}
        FROM population CROSS JOIN generate_series(0,7) k WHERE ${where}`);
    };
    await write(parent,true);
    await q(`INSERT INTO signal_mass_labeling_results SELECT '${workspace}','${parent}',root_id,gen_random_uuid(),
        gen_random_uuid(),'labeled','{}',null,now() FROM population WHERE n<=100000;
      INSERT INTO signal_mass_labeling_study_interest_results SELECT '${workspace}','${parent}','intent',digest,root_id,
        digest,0.8,digest,digest,'{}',gen_random_uuid(),now() FROM population WHERE n<=100000`);
    const size=async()=>Number((await q(`SELECT sum(pg_total_relation_size(oid)) bytes FROM pg_class
      WHERE relnamespace='${schema}'::regnamespace AND relkind='r'`)).rows[0].bytes);
    for(const id of [copy,target]){
      const before=await size(),start=performance.now();
      let longest=0,written=0;
      const measure=async(work:()=>Promise<void>)=>{
        const t=performance.now();
        await q("BEGIN");await work();
        written+=Number((await q(`SELECT sum(n_tup_ins+n_tup_upd+n_tup_del) n
          FROM pg_stat_xact_user_tables WHERE schemaname=$1`,[schema])).rows[0].n);
        await q("COMMIT");
        longest=Math.max(longest,performance.now()-t);
      };
      if(id===target){
        // Abruptly terminate a separate Node process after one durable page,
        // while its second page is still uncommitted.
        const child=spawn(process.execPath,["--import","tsx","--input-type=module","-e",`
          import pg from 'pg';
          import {stageFamilyPageV1} from './signal-mass-labeling-extension.ts';
          const c=new pg.Client({connectionString:process.env.DATABASE_URL});
          await c.connect();await c.query('SET search_path=${schema},public,extensions');
          await stageFamilyPageV1(c,${JSON.stringify(input)});
          await c.query('BEGIN');await stageFamilyPageV1(c,${JSON.stringify(input)});
          process.kill(process.pid,'SIGKILL');
        `],{cwd:new URL("../",import.meta.url),stdio:"inherit"});
        await new Promise<void>((resolve,reject)=>{
          const timer=setTimeout(()=>{child.kill("SIGKILL");reject(new Error("family benchmark timeout"));},60000);
          child.once("exit",()=>clearTimeout(timer));
          child.once("error",error=>{clearTimeout(timer);reject(error);});
          child.once("exit",(_,signal)=>signal==="SIGKILL"?resolve():reject(new Error("unexpected benchmark child exit")));
        });
        assert.equal((await q("SELECT count(*)::int n FROM signal_mass_labeling_family_pages")).rows[0].n,1);
        assert.equal((await q("SELECT 1 FROM signal_family_slots_v1 LIMIT 1")).rowCount,0);
        written++;
        let done=false;
        while(!done)await measure(async()=>{
          const page=await stageFamilyPageV1(client,input);
          done=page.done;
          if(done)assert.equal(page.next_offset,110000);
        });
      }
      await measure(async()=>{
        await q(`INSERT INTO signal_mass_labeling_maps VALUES('${workspace}','${id}',110000,'${parent}','${prep}')`);
        await write(id,false);
        if(id===copy)for(const table of tables.slice(0,5)){
          const name="signal_mass_labeling_"+table;
          const columns=(await q(`SELECT attname FROM pg_attribute WHERE attrelid=$1::regclass AND attnum>0
            AND NOT attisdropped AND attgenerated='' ORDER BY attnum`,[name])).rows.map(r=>String(r.attname));
          const select=columns.map(c=>c==="map_id"?"$1":c==="ordinal"?"ordinal+10000":c);
          await q(`INSERT INTO ${name}(${columns}) SELECT ${select} FROM ${name} WHERE map_id=$2`,[id,parent]);
        }
      });
      await measure(async()=>{
        await q("ANALYZE signal_mass_labeling_family_pages; ANALYZE signal_mass_labeling_items; ANALYZE signal_mass_labeling_maps");
        await analyzeExtensionV1(client);
      });
      const pending=(await q(`SELECT count(*)::int n FROM signal_family_items_v1 i WHERE i.workspace_id=$1 AND i.map_id=$2
        AND NOT EXISTS(SELECT FROM signal_family_results_v1 r WHERE r.workspace_id=i.workspace_id AND r.map_id=i.map_id AND r.root_id=i.root_id)`,
        [workspace,id])).rows[0].n;
      const ms=Math.round(performance.now()-start),bytes=await size()-before;
      console.log("P3",id===copy?"copy":"reference",JSON.stringify({ms,bytes,written,longest:Math.round(longest),pending}));
      assert.equal(pending,10000);
      assert.ok(written>=100000);
      if(id===target)assert.ok(ms<=180000&&bytes<=150000000&&written<=150000&&longest<=30000);
    }
    const point=await q(`SELECT source_id,ordinal FROM signal_family_slot_v1($1,$2,md5('91731')::uuid)`,[workspace,target]);
    assert.deepEqual(point.rows,[{source_id:parent,ordinal:101731}]);
    await q("SET statement_timeout='90s'");
    for(const view of ["items","results","segments","probabilities","interests"]){
      const diff=await q(`WITH old_rows AS (SELECT to_jsonb(t)-'map_id'-'source_id' v FROM signal_family_${view}_v1 t WHERE map_id=$1),
        new_rows AS (SELECT to_jsonb(t)-'map_id'-'source_id' v FROM signal_family_${view}_v1 t WHERE map_id=$2)
        (TABLE old_rows EXCEPT ALL TABLE new_rows) UNION ALL (TABLE new_rows EXCEPT ALL TABLE old_rows) LIMIT 1`,[copy,target]);
      assert.equal(diff.rowCount,0,view);
    }
  }finally{
    await q("ROLLBACK");await q(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);await client.end();
  }
});
