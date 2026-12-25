import assert from "node:assert/strict";
import test from "node:test";
import pg from "pg";
import {SIGNAL_AUTOMATIC_PROCESSING_CANDIDATES_SQL_V1 as candidates} from "../signal-automatic-processing";

test("A15 | continuous loads finish the sealed revision, publish its listening, then coalesce newer additions", {
  skip:process.env.NOISIA_MFP_PG_CI!=="true",
},async()=>{
  const url=new URL(process.env.DATABASE_URL!);
  assert.equal(url.hostname,"127.0.0.1");
  assert.equal(url.pathname,"/noisia_mfp_ci");
  const db=new pg.Client({connectionString:url.href});
  await db.connect();
  try{
    const q=db.query.bind(db);
    assert.match((await q("SHOW server_version")).rows[0].server_version,/^17[.]/);
    await q(`SET search_path=pg_temp,pg_catalog;
      CREATE TEMP TABLE ids AS SELECT gen_random_uuid() w,gen_random_uuid() base,gen_random_uuid() child,gen_random_uuid() prep,gen_random_uuid() latest;
      CREATE TEMP TABLE signal_mass_labeling_selections AS SELECT w workspace_id,base map_id FROM ids;
      CREATE TEMP TABLE signal_mass_labeling_maps AS SELECT w workspace_id,base id,NULL::uuid family_map_id,NULL::uuid extends_map_id,
        1::bigint input_revision,'profile' embedding_config_digest,now() created_at FROM ids;
      CREATE TEMP TABLE signal_corpus_preparation_input_state AS SELECT w workspace_id,9::bigint input_revision,1::bigint append_from,9::bigint append_through,now() updated_at FROM ids;
      CREATE TEMP TABLE signal_automatic_processing_switches(workspace_id uuid,enabled boolean);
      CREATE TEMP TABLE signal_automatic_processing_turns(workspace_id uuid,looked_at timestamptz);
      CREATE TEMP TABLE signal_automatic_processing_steps AS SELECT w workspace_id,'vectors' step,prep::text target,gen_random_uuid() reference_id,
        'requested' outcome,gen_random_uuid() actor_user_id FROM ids;
      CREATE TEMP TABLE signal_corpus_preparation_runs AS SELECT w workspace_id,prep id,2::bigint input_revision,'completed' status,
        NULL::timestamptz policy_valid_until,now() completed_at FROM ids;
      CREATE TEMP TABLE signal_workspace_features AS SELECT w workspace_id,'mass_labeling' feature FROM ids;
      CREATE TEMP TABLE signal_mass_labeling_extension_requests(workspace_id uuid,input_revision bigint,status text);
      CREATE TEMP TABLE signal_listening_cycles(workspace_id uuid,base_map_id uuid,status text);
      CREATE TEMP TABLE signal_listening_runs(workspace_id uuid,kind text,plan jsonb);
    `);
    const next=async()=> (await q(candidates,[4])).rows.map(r=>[r.input_revision,r.load_waits]);
    assert.deepEqual(await next(),[["2",true]],"do not drop a run when seven imports arrive");
    await q("INSERT INTO signal_corpus_preparation_runs SELECT w,latest,9,'completed',NULL,now() FROM ids");
    assert.deepEqual(await next(),[["2",true]],"already requested work first");
    await q("UPDATE signal_corpus_preparation_input_state SET append_from=4");
    assert.deepEqual(await next(),[["9",true]],"a withdrawal breaks the interval");
    await q(`UPDATE signal_corpus_preparation_input_state SET append_from=1;
      INSERT INTO signal_mass_labeling_maps SELECT w,child,base,base,2,'profile',now() FROM ids;
      UPDATE signal_mass_labeling_selections SET map_id=(SELECT child FROM ids);
      INSERT INTO signal_automatic_processing_steps SELECT w,'extension','2',gen_random_uuid(),'requested',gen_random_uuid() FROM ids`);
    assert.deepEqual(await next(),[["2",false]],"finish listening for the selected child");
    await q("INSERT INTO signal_listening_cycles SELECT w,child,'completed' FROM ids");
    assert.deepEqual(await next(),[["9",true]],"a completed cycle also finishes the selected child");
    await q("DELETE FROM pg_temp.signal_listening_cycles");
    await q("INSERT INTO signal_listening_runs SELECT w,'listening',jsonb_build_object('map_id',child) FROM ids");
    assert.deepEqual(await next(),[["9",true]]);
    await q("UPDATE signal_corpus_preparation_runs SET policy_valid_until=now()-interval '1 day'");
    assert.deepEqual(await next(),[]);
  }finally{await db.end();}
});
