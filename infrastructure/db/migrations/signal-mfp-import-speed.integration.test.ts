import assert from "node:assert/strict";
import {fork} from "node:child_process";
import {fileURLToPath} from "node:url";
import test from "node:test";
import pg from "pg";
import {createMassLabelingProductDatabaseFixtureV1,massLabelingProductCiTargetV1} from "./signal-mass-labeling-product-database.synthetic.fixture";
import {seed,processingBatch} from "./signal-import-finalization.synthetic.fixture";
import {createSignalSentioneCsvIngester} from "../sentione-csv-ingest";
import {completeWorkspaceImport} from "../../../services/workers/src/workers/workspace-import-completion";
import {createWorkspaceImportDatabase,workspaceCsvTuning} from "../../../services/workers/src/workers/workspace-import-database";
import {refreshWorkspaceImportStatisticsV1} from "../../../services/workers/src/workers/workspace-import-statistics";

const {chunkSize}=workspaceCsvTuning;
type Job={workspace:string;source:string;id:string;job:string;name:string;count:number};
function csv(name:string,count:number){
  const rows=["id;text;date;platform"];
  for(let i=0;i<count;i++){
    const n=i%100===98?i-1:i;
    rows.push(`${name}-${n};Synthetic observation about tea leaves from sample ${name} number ${n}.;2026-08-01T12:00:00Z;web`);
  }
  return rows.join("\r\n")+"\r\n";
}
async function run(database:pg.Pool,job:Job,crash=false){
  const content=csv(job.name,job.count);
  const worker=createWorkspaceImportDatabase(database);
  const ingester=createSignalSentioneCsvIngester(worker);
  const start=performance.now();
  const verified=await ingester.inspectSentioneCsvStream({stream:new Blob([content]).stream()});
  assert.equal(verified.validationError,null);
  const scope={workspaceId:job.workspace,dataSourceId:job.source,importBatchId:job.id};
  let processedBytes=0,progressRecords=0;
  const parsed=await ingester.ingestSentioneCsvStream({...scope,sourceFileName:job.name+".csv",
    stream:new Blob([content]).stream(),tuning:workspaceCsvTuning,
    async onProgress(stats,bytes){
      processedBytes=bytes;progressRecords=stats.record_count;
      if(crash&&progressRecords>=6000)process.kill(process.pid,"SIGKILL");
    }});
  assert.deepEqual(parsed.stats,{record_count:job.count,included_count:job.count*0.99,excluded_count:0,duplicate_count:job.count/100});
  const end=performance.now();
  const receipt=await completeWorkspaceImport(worker,{...scope,workerJobId:job.job,fileHash:parsed.fileHash,
    verifiedHash:verified.fileHash,verifiedBytes:verified.sizeBytes,expectedBytes:Buffer.byteLength(content),
    processedBytes,progressRecords,stats:parsed.stats});
  assert.equal(receipt.rows[0]?.accepted,true);
  const closed=performance.now();
  await refreshWorkspaceImportStatisticsV1(worker,job.id);
  const done=performance.now();
  const metrics={count:job.count,chunkSize,chunks:parsed.metrics.chunk_count,duplicates:parsed.stats.duplicate_count,
    resumed:parsed.metrics.classification.resumed_before_attempt,ingest:end-start,close:closed-end,analyze:done-closed,total:done-start};
  console.log("P5_BENCH",JSON.stringify(metrics));
  return metrics;
}
async function child(){
  const target=massLabelingProductCiTargetV1(process.env);
  const name=process.env.P5_DATABASE!;
  assert.match(name,/^noisia_mfp_ci_product_[a-f0-9]{32}$/u);
  target.pathname="/"+name;
  const pool=new pg.Pool({connectionString:target.href});
  try{await run(pool,JSON.parse(process.env.P5_JOB!),true);}finally{await pool.end();}
}
if(process.env.P5_JOB)child().catch(e=>{console.error(e);process.exitCode=1;});
else test("Import throughput, trigger profile and duplicate-safe process restart",{skip:process.env.NOISIA_MFP_PG_CI!=="true",timeout:480000},async()=>{
  const {database,cleanup}=await createMassLabelingProductDatabaseFixtureV1();
  const setup=await database.connect();
  try{
    const fixture=await seed(setup);
    async function prepare(name:string,count:number){
      const batch=await processingBatch(setup,fixture,csv(name,count),name+".csv");
      return {workspace:fixture.workspace,source:fixture.source,name,count,...batch};
    }
    const small=await prepare("small",1000);
    await setup.query("BEGIN");
    try{
      const profile=await setup.query(`EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON)
        INSERT INTO mentions(id,workspace_id,data_source_id,source_file_id,canonical_mention_id,
          provider_record_id,external_id,source_system,text_hash,text_clean,text_length,published_at,platform,inclusion_status,quality_score)
        SELECT id,$1,$2,$3,id,'profile-'||id,id::text,'listening_csv',encode(sha256(convert_to(id::text,'UTF8')),'hex'),
          repeat('synthetic content ',10)||n,180,'2026-08-01T12:00:00Z'::timestamptz,'web','included',7
        FROM (SELECT gen_random_uuid() id,n FROM generate_series(1,1000) n) roots ON CONFLICT DO NOTHING`,
        [small.workspace,small.source,small.id]);
      const plan=profile.rows[0]["QUERY PLAN"][0];
      console.log("P5_EXPLAIN",JSON.stringify({ms:plan["Execution Time"],hits:plan.Plan["Shared Hit Blocks"],
        reads:plan.Plan["Shared Read Blocks"],triggers:plan.Triggers}));
    }finally{await setup.query("ROLLBACK");}
    await run(database,small);
    // One transaction, multiple statements. The same watermark must receive
    // all removals/additions exactly once, even for mixed transitions.
    await setup.query("BEGIN");
    try {
      const {population_id,ids}= (await setup.query(`SELECT population_id,(array_agg(id ORDER BY id))[1:4] ids
        FROM signal_population_memberships WHERE workspace_id=$1 AND membership_status='included' AND removed_at IS NULL
        GROUP BY population_id HAVING count(*)>=4 LIMIT 1`,[small.workspace])).rows[0]!;
      await setup.query(`INSERT INTO signal_data_watermarks(workspace_id,population_id,source_key,
        corpus_revision,accepted_at,materialized_at) VALUES($1,$2,'fixture:import',0,now(),now())`,[small.workspace,population_id]);
      await setup.query("UPDATE signal_population_memberships SET removed_at=now() WHERE id=ANY($1::uuid[])",[ids.slice(0,2)]);
      await setup.query(`UPDATE signal_population_memberships SET removed_at=CASE WHEN removed_at IS NULL THEN now() END
        WHERE id=ANY($1::uuid[])`,[ids]);
      await setup.query("DELETE FROM signal_population_memberships WHERE id=ANY($1::uuid[])",[ids]);
      assert.deepEqual((await setup.query(`SELECT scope->'eligible_added_count' added,scope->'eligible_removed_count' removed,
        scope->'deleted_count' deleted,affected_from=affected_through same_day FROM signal_data_invalidations
        WHERE population_id=$1 AND source_key='operational-population-membership' AND scope->>'deleted_count'='2'`,
        [population_id])).rows,[{added:2,removed:6,deleted:2,same_day:true}]);
    } finally {await setup.query("ROLLBACK");}
    const restart=await prepare("restart",12000);
    const processUnderTest=fork(fileURLToPath(import.meta.url),[],{execArgv:["--import","tsx"],
      env:{...process.env,P5_DATABASE:database.options.database,P5_JOB:JSON.stringify(restart)}});
    const signal=await new Promise((resolve,reject)=>{
      const deadline=setTimeout(()=>{processUnderTest.kill("SIGKILL");reject(Error("restart_timeout"));},90000);
      processUnderTest.once("error",err=>{clearTimeout(deadline);reject(err);});
      processUnderTest.once("exit",(_,sig)=>{clearTimeout(deadline);resolve(sig);});
    });
    assert.equal(signal,"SIGKILL");
    const resumed=await run(database,restart);
    assert.ok(resumed.resumed>0);
    assert.equal((await setup.query("SELECT count(*)::int n FROM mentions WHERE source_file_id=$1",[restart.id])).rows[0].n,11880);
    database.on("connect",client=>{ void client.query("SET track_functions='pl'; SET statement_timeout='150s'"); });
    const clients=await Promise.all([database.connect(),database.connect(),database.connect()]);
    for(const client of clients){await client.query("SET track_functions='pl'; SET statement_timeout='150s'");client.release();}
    const large=await prepare("large",100000);
    const result=await run(database,large);
    await setup.query("SELECT pg_sleep(1.1)");
    console.log("P5_FUNCTIONS",JSON.stringify((await setup.query("SELECT funcname,calls,total_time,self_time FROM pg_stat_user_functions ORDER BY self_time DESC LIMIT 12")).rows));
    const profile=await setup.query("SELECT calls,total_time FROM pg_stat_user_functions WHERE funcname='invalidate_signal_population_membership_change'");
    console.log("P5_MEMBERSHIP",JSON.stringify(profile.rows));
    assert.ok(Number(profile.rows[0]?.calls)>0 && Number(profile.rows[0]?.calls)<1000);
    await setup.query("BEGIN");
    try {
      const other=await setup.query(`EXPLAIN (ANALYZE,FORMAT JSON)
        UPDATE mentions SET sentiment_score=CASE WHEN sentiment_score=0.5 THEN 0 ELSE 0.5 END WHERE source_file_id=$1`,[large.id]);
      const plan=other.rows[0]["QUERY PLAN"][0];
      const projection=plan.Triggers.find((trigger:Record<string,string>)=>trigger["Trigger Name"]==="mass_labeling_serving_text");
      assert.equal(projection?.Calls,1);
      assert.ok(Number.isFinite(projection.Time));
      const rows=plan.Plan.Plans[0]["Actual Rows"];
      assert.ok(rows>=99000 && rows<=100000);
      assert.equal(rows,(await setup.query("SELECT count(*)::int n FROM mentions WHERE source_file_id=$1",[large.id])).rows[0].n);
      console.log("P5_OTHER_COLUMN",JSON.stringify({rows,ms:plan["Execution Time"],statement_ms:projection.Time,triggers:plan.Triggers}));
    } finally {await setup.query("ROLLBACK");}
    // Same 0353 lookup before and after the index, without changing the
    // public table or the other suites. Roll both edits back to the same row.
    await setup.query("BEGIN");
    try {
      const index=await setup.query(`SELECT indisvalid,pg_get_indexdef(indexrelid) ddl FROM pg_index
        WHERE indexrelid='public.signal_import_segments_by_root'::regclass
        AND indrelid='public.signal_mass_labeling_root_segments'::regclass`);
      assert.equal(index.rows[0]?.indisvalid,true);
      assert.match(index.rows[0].ddl,/btree \(workspace_id, root_id\)/);
      await setup.query(`CREATE TEMP TABLE projection_profile
        (LIKE public.signal_mass_labeling_root_segments INCLUDING GENERATED INCLUDING CONSTRAINTS, PRIMARY KEY(map_id,root_id));
        INSERT INTO projection_profile(workspace_id,map_id,root_id,hashtag_only,candidate_count)
        SELECT md5('workspace')::uuid,md5('map')::uuid,md5(n::text)::uuid,false,1 FROM generate_series(1,100000) n;
        ANALYZE projection_profile`);
      const edit=async()=>{
        await setup.query("SAVEPOINT profile_edit");
        const report=await setup.query(`EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON)
          UPDATE projection_profile SET hashtag_only=signal_mass_labeling_r13_hashtags_v1('#synthetic')
          WHERE workspace_id=md5('workspace')::uuid AND root_id=md5('55000')::uuid RETURNING root_id`);
        await setup.query("ROLLBACK TO SAVEPOINT profile_edit");
        const plan=report.rows[0]["QUERY PLAN"][0];
        assert.equal(plan.Plan["Actual Rows"],1);
        return {ms:plan["Execution Time"],buffers:plan.Plan["Local Hit Blocks"]+plan.Plan["Local Read Blocks"],
          index:plan.Plan.Plans[0]["Index Name"]};
      };
      const before=await edit();
      await setup.query("CREATE INDEX profile_by_root ON projection_profile(workspace_id,root_id)");
      const after=await edit();
      console.log("P5_ROOT_INDEX",JSON.stringify({before,after}));
      assert.equal(after.index,"profile_by_root");
      assert.ok(after.buffers<before.buffers);
    }finally{await setup.query("ROLLBACK");}
    assert.ok(result.total<180_000,`Import including closure took ${result.total} ms`);
  }finally{setup.release();await cleanup();}
});
