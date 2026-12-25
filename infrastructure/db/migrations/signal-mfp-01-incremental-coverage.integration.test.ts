import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import pg from "pg";
import { SIGNAL_WORKSPACE_EMBEDDING_PROFILE_V1 as profile } from "@noisia/query-engine";
import { beginLegacyFixtureV1 } from "./signal-mfp-legacy-workspace.synthetic.fixture";
import { syntheticImportedWorkspaceFixtureV1 } from "./signal-client-workspace-entry.synthetic.fixture";
import { quoteSignalWorkspaceEmbeddingsStoreV1 } from "../signal-workspace-embeddings-management";

test("A15 | quote and reservation skip the covered assets of the previous receipt",{
  skip:process.env.NOISIA_MFP_PG_CI!=="true", timeout:600_000,
},async()=>{
  const url=new URL(process.env.DATABASE_URL!);
  assert.equal(url.hostname,"127.0.0.1");
  assert.equal(url.pathname,"/noisia_mfp_ci");
  const pool=new pg.Pool({connectionString:url.href});
  const client=await pool.connect();
  const scans:number[]=[];
  try{
    const {transaction:tx}=await beginLegacyFixtureV1(client);
    const {access,workspace_id:w}=await syntheticImportedWorkspaceFixtureV1(tx);
    const {stageEmbeddingGaps}=await import("../signal-embedding-gaps");
    const q=client.query.bind(client);
    await q("SET LOCAL search_path=pg_temp,public,extensions");
    for(const n of [100_000,1_000_000]){
      const parent=randomUUID(),child=randomUUID(),batch=randomUUID(),run=randomUUID();
      await q(`SAVEPOINT warm;
        CREATE TEMP TABLE signal_corpus_preparation_input_state AS SELECT '${w}'::uuid workspace_id,2::bigint input_revision;
        CREATE TEMP TABLE signal_corpus_preparation_runs AS SELECT '${w}'::uuid workspace_id,'${parent}'::uuid id,
          NULL::uuid previous_run_id,'completed' status,1::bigint input_revision,NULL::timestamptz policy_valid_until,
          '${profile.chunk_policy_version}' chunk_policy_version,now() completed_at,'[]'::jsonb accepted_imports,
          '{"total_roots":${n},"eligible_roots":${n}}'::jsonb counts;
        INSERT INTO signal_corpus_preparation_runs SELECT '${w}','${child}','${parent}','completed',2,NULL,
          '${profile.chunk_policy_version}',now(),'[{"import_batch_id":"${batch}"}]',
          '{"eligible_roots":${n+100},"total_roots":${n+100},"changed_roots":0,"removed_roots":0,"reused_roots":${n},"new_roots":100}';
        CREATE TEMP TABLE signal_workspace_embedding_runs AS SELECT '${w}'::uuid workspace_id,gen_random_uuid() id,
          '${parent}'::uuid preparation_run_id,'completed' status,1::bigint input_revision,'corpus' input_contract,
          '${profile.config_digest}' config_digest,NULL::uuid actor_user_id,NULL::text error_code,now() created_at,0::bigint hard_cap_micro_usd,
          '{"eligible_roots":${n},"completed_roots":${n},"total_chunk_references":${n},"total_asset_chunks":${n},
            "processed_chunk_references":${n},"processed_asset_chunks":${n}}'::jsonb counts;
        CREATE TEMP TABLE signal_corpus_preparation_items AS SELECT '${w}'::uuid workspace_id,run_id,
          md5(i::text)::uuid root_id,md5(i::text) asset_sha256,'eligible' disposition
          FROM (VALUES('${parent}'::uuid,${n}),('${child}'::uuid,${n+100})) runs(run_id,num),LATERAL generate_series(1,num) i;
      CREATE TEMP VIEW signal_corpus_manifest_v1 AS SELECT * FROM signal_corpus_preparation_items;
        CREATE UNIQUE INDEX ON signal_corpus_preparation_items(run_id,root_id);
        CREATE INDEX ON signal_corpus_preparation_items(run_id,asset_sha256) WHERE disposition='eligible';
        CREATE TEMP TABLE signal_corpus_text_assets AS SELECT '${w}'::uuid workspace_id,md5(i::text) text_sha256,
          '${profile.chunk_policy_version}' chunk_policy_version,'synthetic' full_text,
          jsonb_build_object('chunks',jsonb_build_array(jsonb_build_object('sha256',md5(i::text),'start',0,'end',9))) chunks
          FROM generate_series(1,${n+100}) i;
        CREATE UNIQUE INDEX ON signal_corpus_text_assets(workspace_id,text_sha256,chunk_policy_version);
        CREATE TEMP TABLE signal_workspace_chunk_embeddings AS SELECT '${w}'::uuid workspace_id,
          '${profile.config_digest}' config_digest,md5(i::text) chunk_sha256 FROM generate_series(1,${n}) i;
        CREATE UNIQUE INDEX ON signal_workspace_chunk_embeddings(workspace_id,config_digest,chunk_sha256);
        CREATE TEMP TABLE signal_embedding_gaps(LIKE public.signal_embedding_gaps INCLUDING ALL);
        CREATE TEMP TABLE signal_mention_import_memberships AS SELECT '${w}'::uuid workspace_id,'${batch}'::uuid import_batch_id,
          md5(i::text)::uuid mention_id FROM generate_series(${n+1},${n+100}) i;
        CREATE TEMP TABLE mentions AS SELECT workspace_id,mention_id id,mention_id canonical_mention_id FROM signal_mention_import_memberships;
        ANALYZE pg_temp.signal_corpus_preparation_items; ANALYZE pg_temp.signal_corpus_text_assets;
        ANALYZE pg_temp.signal_workspace_chunk_embeddings; ANALYZE pg_temp.mentions;
        ANALYZE pg_temp.signal_mention_import_memberships; ANALYZE pg_temp.signal_corpus_preparation_runs;
        SET LOCAL jit=off; SAVEPOINT measured`);
      const measure=async(fast:boolean)=>{
        if(!fast)await q("UPDATE pg_temp.signal_corpus_preparation_runs SET previous_run_id=NULL");
        // The normal public quote still authorizes the synthetic actor.
        const start=performance.now();
        const quote=await quoteSignalWorkspaceEmbeddingsStoreV1({...access,database:client as unknown as pg.Pool,profile});
        const quoted=Math.round(performance.now()-start);
        const gaps=await stageEmbeddingGaps(client,run,quote);
        const staged=Math.round(performance.now()-start)-quoted;
        assert.deepEqual(gaps,{chunks:100,roots:100,refs:100});
        assert.equal(quote.total_chunk_references,n+100);
        assert.equal(quote.cached_asset_chunks,n);
        assert.equal(quote.missing_asset_chunks,100);
        const rows=(await q("SELECT asset_sha256,chunk_index,root_count FROM pg_temp.signal_embedding_gaps ORDER BY 1")).rows;
        // Table counters include both the quote and the work-list admission.
        const scanned=Number((await q("SELECT seq_tup_read+idx_tup_fetch n FROM pg_stat_xact_user_tables WHERE relid='pg_temp.signal_corpus_text_assets'::regclass")).rows[0].n);
        return {quoted,staged,scanned,receipt:{digest:quote.quote_digest,rows}};
      };
      const baseline=await measure(false);
      await q("ROLLBACK TO SAVEPOINT measured");
      const saved=Number((await q("SELECT seq_tup_read+idx_tup_fetch n FROM pg_stat_xact_user_tables WHERE relid='pg_temp.signal_corpus_text_assets'::regclass")).rows[0].n);
      const after=await measure(true);
      assert.deepEqual(after.receipt,baseline.receipt);
      const visited=after.scanned-saved;
      console.log("A15 coverage",JSON.stringify({n,full:[baseline.quoted,baseline.staged],delta:[after.quoted,after.staged],visited}));
      scans.push(visited);
      await q("ROLLBACK TO SAVEPOINT warm");
    }
    assert.ok(scans.every(v=>v>=200&&v<=400),JSON.stringify(scans));
  }finally{await client.query("ROLLBACK");client.release();await pool.end();}
});
