import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test from "node:test";
import pg from "pg";
import {prepareWorkspaceCorpusTextChunksV1 as prepare} from "@noisia/query-engine";
import * as store from "../signal-workspace-corpus-preparation";

test("P4 | first dispatch and sealed snapshot chunking",{
  skip:process.env.NOISIA_MFP_PG_CI!=="true",timeout:600_000
},async()=>{
  const url=new URL(process.env.DATABASE_URL!);
  assert.equal(url.hostname,"127.0.0.1");
  assert.equal(url.pathname,"/noisia_mfp_ci");
  const database=new pg.Pool({connectionString:url.href,max:1,idleTimeoutMillis:0});
  const workspace=randomUUID(),actor=randomUUID(),token=randomUUID();
  try{
    await database.query(`
      CREATE TEMP TABLE signal_corpus_preparation_input_state(LIKE public.signal_corpus_preparation_input_state INCLUDING ALL);
      CREATE TEMP TABLE signal_corpus_preparation_runs(LIKE public.signal_corpus_preparation_runs INCLUDING ALL);
      CREATE TEMP TABLE signal_corpus_preparation_items(LIKE public.signal_corpus_preparation_items INCLUDING ALL);
      CREATE TEMP TABLE signal_corpus_text_assets(LIKE public.signal_corpus_text_assets INCLUDING ALL);
      CREATE TEMP TABLE import_batches(id uuid,workspace_id uuid,created_at timestamptz,status text,imported_by_user_id uuid);
      CREATE TEMP TABLE users(id uuid,status text,user_type text,primary_role text,organization_id uuid);
      CREATE TEMP TABLE signal_workspaces(id uuid,status text,organization_id uuid,brand_id uuid);
      CREATE TEMP TABLE brands(id uuid,status text,organization_id uuid);
      INSERT INTO brands VALUES('${workspace}','active',null);
      INSERT INTO signal_workspaces VALUES('${workspace}','active',null,'${workspace}');
      INSERT INTO users VALUES('${actor}','active','noisia_internal','analyst',null);
      INSERT INTO import_batches VALUES(gen_random_uuid(),'${workspace}',now(),'completed','${actor}');
      INSERT INTO signal_corpus_preparation_input_state(workspace_id) VALUES('${workspace}');`);
    const clock=performance.now();
    assert.equal(await store.scheduleSignalWorkspaceCorpusPreparationV1({database}),0);
    await new Promise(resolve=>setTimeout(resolve,3200));
    assert.equal(await store.scheduleSignalWorkspaceCorpusPreparationV1({database}),1);
    const run=(await database.query("SELECT id,status FROM signal_corpus_preparation_runs")).rows[0];
    assert.equal(run.status,"queued");
    const queued=Math.round(performance.now()-clock);
    console.log("P4 queued_ms",queued);
    assert.ok(queued<=10000);
    for(const mode of ["before","after"]){
      await database.query("TRUNCATE pg_temp.signal_corpus_preparation_items,pg_temp.signal_corpus_text_assets");
      for(const fresh of [100000,0,1000]){
        if(fresh)await database.query(`WITH bodies AS (
          SELECT 'synthetic '||n::text body FROM generate_series(${fresh===1000?100001:1},${fresh===1000?101000:100000}) n
        ), assets AS (
          INSERT INTO signal_corpus_text_assets(workspace_id,text_sha256,chunk_policy_version,full_text)
          SELECT '${workspace}','sha256:'||encode(sha256(convert_to(body,'UTF8')),'hex'),'corpus-text-chunks-v1',body FROM bodies
          RETURNING *
        ) INSERT INTO signal_corpus_preparation_items(workspace_id,run_id,root_id,asset_sha256,disposition,root_metadata,provenance,fingerprint)
          SELECT workspace_id,'${run.id}',gen_random_uuid(),text_sha256,'eligible','{}','[]',text_sha256 FROM assets`);
        await database.query("ANALYZE signal_corpus_preparation_items; ANALYZE signal_corpus_text_assets");
        const total=fresh===1000?101000:100000;
        await database.query(`UPDATE signal_corpus_preparation_runs SET status='running',phase='chunking',input_revision=1,
          snapshot_at=now(),execution_token=$1,execution_expires_at=now()+interval '120 seconds',cursor_root_id=null,
          counts=$2`,[token,{processed_roots:0,total_roots:total,chunk_count:0}]);
        let lease:store.SignalWorkspaceCorpusPreparationLeaseV1={workspace_id:workspace,run_id:run.id,execution_token:token,cursor:null,phase:"chunking"};
        let pages=0,prepared=0;
        const start=performance.now();
        for(;;){
          pages++;
          if(mode==="after"){
            const step=await store.advanceCorpusPreparationV1({database,lease,prepare});
            lease=step.lease; prepared+=step.prepared;
            if(step.done)break;
          }else{
            const page=await store.readSignalWorkspaceCorpusPreparationPageV1({database,lease,limit:100});
            if(!page.items.length)break;
            const rows=page.items.some(i=>!i.asset_ready)?await store.readSignalWorkspaceCorpusPreparationAssetsV1({database,lease,page}):[];
            prepared+=rows.length;
            lease=await store.commitSignalWorkspaceCorpusPreparationPageV1({database,lease,page,
              assets:rows.map(r=>({text_sha256:r.text_sha256,chunks:prepare(r.text,r.text_sha256)}))});
            if(page.done)break;
          }
        }
        assert.equal((await store.finishSignalWorkspaceCorpusPreparationV1({database,lease})).status,"completed");
        const ms=Math.round(performance.now()-start);
        console.log("P4",mode,{fresh,ms,pages,prepared});
        assert.equal(prepared,fresh);
        assert.equal((await database.query("SELECT counts FROM signal_corpus_preparation_runs")).rows[0].counts.chunk_count,total);
        if(mode==="after")assert.ok(ms<= (fresh===0?20000:fresh===1000?30000:180000));
      }
    }
  }finally{await database.end();}
});
