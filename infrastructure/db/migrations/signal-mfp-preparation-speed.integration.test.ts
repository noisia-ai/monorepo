import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test from "node:test";
import pg from "pg";
import {massLabelingProductCiTargetV1} from "./signal-mass-labeling-product-database.synthetic.fixture";
import {prepareWorkspaceCorpusTextChunksV1 as prepare} from "@noisia/query-engine";
import * as store from "../signal-workspace-corpus-preparation";

test("P4 | first dispatch, snapshot and chunking",{
  skip:process.env.NOISIA_MFP_PG_CI!=="true",timeout:600_000
},async()=>{
  const url=massLabelingProductCiTargetV1(process.env);
  const database=new pg.Pool({connectionString:url.href,max:1,idleTimeoutMillis:0});
  const workspace=randomUUID(),actor=randomUUID();
  try{
    // Explicit pg_temp first: the migrated database can put public ahead
    // of temporary tables. Missing fixtures must fail, never hit real tables.
    await database.query("SET search_path TO pg_temp,pg_catalog");
    await database.query(`
      CREATE TEMP TABLE signal_corpus_preparation_input_state(LIKE public.signal_corpus_preparation_input_state INCLUDING ALL);
      CREATE TEMP TABLE signal_corpus_preparation_runs(LIKE public.signal_corpus_preparation_runs INCLUDING ALL);
      CREATE TEMP TABLE signal_corpus_preparation_items(LIKE public.signal_corpus_preparation_items INCLUDING ALL);
      CREATE TEMP VIEW signal_corpus_manifest_v1 AS SELECT * FROM signal_corpus_preparation_items;
      CREATE TEMP TABLE signal_corpus_text_assets(LIKE public.signal_corpus_text_assets INCLUDING ALL);
      CREATE TEMP TABLE import_batches(id uuid,workspace_id uuid,created_at timestamptz,status text,imported_by_user_id uuid,
        processing_started_at timestamptz,updated_at timestamptz,completed_at timestamptz);
      CREATE TEMP TABLE users(id uuid,status text,user_type text,primary_role text,organization_id uuid);
      CREATE TEMP TABLE signal_workspaces(id uuid,status text,organization_id uuid,brand_id uuid);
      CREATE TEMP TABLE brands(id uuid,status text,organization_id uuid);
      CREATE TEMP TABLE organizations(id uuid,status text);
      CREATE TEMP TABLE user_brand_access(id uuid,user_id uuid,brand_id uuid,revoked_at timestamptz,access_level text);
      INSERT INTO organizations VALUES('${workspace}','active');
      INSERT INTO brands(id,status,organization_id) VALUES('${workspace}','active','${workspace}');
      INSERT INTO signal_workspaces(id,status,organization_id,brand_id) VALUES('${workspace}','active','${workspace}','${workspace}');
      INSERT INTO users(id,status,user_type,primary_role,organization_id) VALUES('${actor}','active','noisia_internal','analyst','${workspace}');
      INSERT INTO import_batches VALUES(gen_random_uuid(),'${workspace}',now()-interval '4 months','completed','${actor}',NULL,now(),now()-interval '4 months');
      INSERT INTO signal_corpus_preparation_input_state(workspace_id) VALUES('${workspace}');`);
    assert.equal((await database.query("SELECT 'brands'::regclass='pg_temp.brands'::regclass AS isolated")).rows[0].isolated,true);
    const clock=performance.now();
    assert.equal(await store.scheduleSignalWorkspaceCorpusPreparationV1({database}),0);
    await new Promise(resolve=>setTimeout(resolve,3200));
    for(let tick=0;tick<3;tick++){
      assert.equal(await store.scheduleSignalWorkspaceCorpusPreparationV1({database}),0,"old completed inputs stay dormant even when updated");
    }
    assert.equal((await database.query("SELECT count(*) FROM signal_corpus_preparation_runs")).rows[0].count,"0");
    // Legacy CSV closes without completed_at. Its newer effective date must
    // win over the explicit old completion even though it was created earlier.
    await database.query("UPDATE import_batches SET imported_by_user_id=NULL");
    await database.query(`INSERT INTO import_batches VALUES(gen_random_uuid(),$1,now()-interval '5 months',
      'completed',$2,NULL,now(),NULL)`,[workspace,actor]);
    const stuck=randomUUID();
    await database.query(`INSERT INTO import_batches VALUES($1,$2,now()-interval '2 hours','processing',$3,
      now()-interval '1 hour',now())`,[stuck,workspace,randomUUID()]);
    assert.equal(await store.scheduleSignalWorkspaceCorpusPreparationV1({database}),0,"recent progress coalesces the import");
    await database.query("UPDATE import_batches SET updated_at=now()-interval '31 minutes' WHERE id=$1",[stuck]);
    assert.equal(await store.scheduleSignalWorkspaceCorpusPreparationV1({database}),0,"25-minute closure has 20 minutes of margin");
    await database.query("UPDATE import_batches SET updated_at=now()-interval '46 minutes' WHERE id=$1",[stuck]);
    assert.equal(await store.scheduleSignalWorkspaceCorpusPreparationV1({database}),1,"legacy completion wins despite a stale load");
    assert.equal(await store.scheduleSignalWorkspaceCorpusPreparationV1({database}),0,"only one active preparation");
    assert.equal((await database.query("SELECT status FROM import_batches WHERE id=$1",[stuck])).rows[0].status,"processing");
    assert.equal((await database.query("SELECT actor_user_id FROM signal_corpus_preparation_runs")).rows[0].actor_user_id,actor);
    const run=(await database.query("SELECT id,status FROM signal_corpus_preparation_runs")).rows[0];
    assert.equal(run.status,"queued");
    const queued=Math.round(performance.now()-clock);
    console.log("P4 queued_ms",queued);
    assert.ok(queued<=10000);
    await database.query(`
      ALTER TABLE signal_workspaces ADD COLUMN metadata jsonb;
      DROP TABLE pg_temp.import_batches;
      CREATE TEMP TABLE import_batches (
        id uuid PRIMARY KEY,workspace_id uuid,data_source_id uuid,status text,record_count integer,
        included_count integer,excluded_count integer,duplicate_count integer,
        provider_observation_projection_state text,provider_observation_count bigint,source_file_hash text,acquisition_slot_id uuid,acquisition_plan_digest text,acquisition_slot_digest text,capture_timezone text,capture_period_start timestamptz,capture_period_end timestamptz,created_at timestamptz,imported_by_user_id uuid
      );
      CREATE TEMP TABLE mentions (
        id uuid PRIMARY KEY,workspace_id uuid,canonical_mention_id uuid,inclusion_status text,text_clean text,exclusion_reason text,published_at timestamptz,language text,country text,platform text,url text
      );
      CREATE INDEX ON mentions(workspace_id,id);
      CREATE TEMP TABLE signal_mention_import_memberships (
        workspace_id uuid,import_batch_id uuid,data_source_id uuid,mention_id uuid
      );
      CREATE INDEX ON signal_mention_import_memberships(import_batch_id,mention_id);
      CREATE TEMP TABLE signal_provider_mention_observations (
        id uuid,workspace_id uuid,import_batch_id uuid,data_source_id uuid,mention_id uuid
      );
      CREATE TEMP TABLE data_sources (id uuid,workspace_id uuid,status text);
      CREATE TEMP TABLE signal_provenance_policy_bindings (
        id uuid,workspace_id uuid,data_source_id uuid,import_batch_id uuid,status text,
        effective_from timestamptz,effective_to timestamptz,binding_version integer,
        retention_policy_id uuid,licensing_policy_id uuid
      );
      CREATE TEMP TABLE signal_retention_policies (
        id uuid,workspace_id uuid,status text,effective_from timestamptz,effective_to timestamptz,
        retention_state text,retention_mode text,retain_until timestamptz
      );
      CREATE TEMP TABLE signal_licensing_policies (
        id uuid,workspace_id uuid,status text,effective_from timestamptz,effective_to timestamptz
      );
      CREATE TEMP TABLE signal_licensing_policy_usages (
        workspace_id uuid,licensing_policy_id uuid,usage_purpose text,decision text
      );
      CREATE TEMP TABLE signal_mention_attributions (
        workspace_id uuid,mention_id uuid,import_batch_id uuid,data_source_id uuid,
        id uuid,scope text,entity_type text,entity_id uuid,policy_version text,model_version text,attribution_basis text,is_current boolean,review_status text,eligibility_status text
      );

      INSERT INTO data_sources VALUES('${workspace}','${workspace}','active');
      INSERT INTO signal_retention_policies VALUES('${workspace}','${workspace}','active',now()-interval '1 day',NULL,'allowed','indefinite',NULL);
      INSERT INTO signal_licensing_policies VALUES('${workspace}','${workspace}','active',now()-interval '1 day',NULL);
      INSERT INTO signal_licensing_policy_usages VALUES('${workspace}','${workspace}','llm-processing','allowed');
      INSERT INTO signal_provenance_policy_bindings VALUES('${workspace}','${workspace}','${workspace}',null,'active',
        now()-interval '1 day',null,1,'${workspace}','${workspace}');`);
    for(const mode of ["before","after"]){
      await database.query(`TRUNCATE pg_temp.signal_corpus_preparation_items,pg_temp.signal_corpus_text_assets,
        pg_temp.mentions,pg_temp.signal_mention_import_memberships,pg_temp.import_batches,pg_temp.signal_corpus_preparation_runs`);
      for(const fresh of [100000,0,1000]){
        const batch=randomUUID();
        if(fresh)await database.query(`
          INSERT INTO import_batches(id,workspace_id,data_source_id,status,record_count,included_count,excluded_count,
            duplicate_count,provider_observation_projection_state,provider_observation_count,created_at,imported_by_user_id)
            VALUES('${batch}','${workspace}','${workspace}','completed',${fresh},${fresh},0,0,'ready',0,now(),'${actor}');
          WITH added AS (
            INSERT INTO mentions(id,workspace_id,canonical_mention_id,inclusion_status,text_clean)
            SELECT md5(n::text)::uuid,'${workspace}',md5(n::text)::uuid,'included','synthetic '||n
              FROM generate_series(${fresh===1000?100001:1},${fresh===1000?101000:100000}) n RETURNING id
          ) INSERT INTO signal_mention_import_memberships SELECT '${workspace}','${batch}','${workspace}',id FROM added;
          ANALYZE mentions; ANALYZE signal_mention_import_memberships; ANALYZE import_batches`);
        const total=fresh===1000?101000:100000;
        const runId=randomUUID();
        await database.query(`INSERT INTO signal_corpus_preparation_runs(id,workspace_id,actor_user_id,worker_job_id)
          VALUES($1,$2,$3,$4)`,[runId,workspace,actor,runId]);
        let pages=0,prepared=0;
        const start=performance.now();
        const claim=await store.claimSignalWorkspaceCorpusPreparationRunV1({database,run_id:runId,worker_job_id:runId});
        assert.ok(claim);
        let lease=await store.snapshotSignalWorkspaceCorpusPreparationV1({database,lease:claim});
        const snapshot=Math.round(performance.now()-start);
        if(mode==="after"&&fresh===100000){
          // This pool has a single connection. A competing owner takes over
          // after the read, before the old worker can commit any chunk.
          let preparedOutside=false;
          const competing={query:database.query.bind(database),connect:async()=>{
            if(preparedOutside){
              const renewed=await database.query(`SELECT execution_expires_at>clock_timestamp()+interval '5 minutes' extended
                FROM signal_corpus_preparation_runs WHERE id=$1`,[runId]);
              assert.equal(renewed.rows[0].extended,true);
              await database.query("UPDATE signal_corpus_preparation_runs SET execution_token=gen_random_uuid() WHERE id=$1",[runId]);
            }
            return database.connect();
          }};
          await assert.rejects(store.advanceCorpusPreparationV1({database:competing,lease,limit:1,prepare:(text,hash)=>{
            assert.equal(database.idleCount,1);
            preparedOutside=true;
            return prepare(text,hash);
          }}),/corpus_preparation_lease_lost/);
          assert.ok(preparedOutside);
          assert.equal((await database.query("SELECT 1 FROM signal_corpus_text_assets WHERE chunks IS NOT NULL LIMIT 1")).rowCount,0);
          await database.query("UPDATE signal_corpus_preparation_runs SET execution_token=$2 WHERE id=$1",[runId,lease.execution_token]);
        }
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
        console.log("P4",mode,JSON.stringify({fresh,ms,snapshot,pages,prepared}));
        assert.equal(prepared,fresh);
        assert.equal((await database.query("SELECT counts FROM signal_corpus_preparation_runs WHERE id=$1",[runId])).rows[0].counts.chunk_count,total);
        if(mode==="after")assert.ok(ms<= (fresh===0?20000:fresh===1000?30000:180000));
      }
    }
  }finally{await database.end();}
});
