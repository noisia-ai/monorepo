import test from "node:test";
import assert from "node:assert/strict";
import {syntheticFirstBuild} from "./signal-first-build.synthetic.fixture";

const options={skip:process.env.NOISIA_MFP_PG_CI!=="true",timeout:120000};
test("a closed import wakes the first build and freezes 5000 answers without publishing",options,async()=>{
  const rows=await syntheticFirstBuild(5000);
  console.log("FIRST_BUILD",JSON.stringify(rows));
  assert.deepEqual(rows.map(t=>t.stage),["import","preparation","vectors","map","classification","listening","study"]);
  assert.ok(rows.reduce((s,t)=>s+t.idle,0)<=15);
});
test("a failed stage never admits a downstream request or another attempt",options,async()=>{
  assert.deepEqual((await syntheticFirstBuild(5,"vectors")).map(t=>t.stage),["import","preparation","vectors"]);
});

test("a different workspace can start while the only long worker is occupied",options,async()=>{
  assert.equal(process.env.GITHUB_ACTIONS,"true");
  const {execFileSync}=await import("node:child_process");
  const docker=(...args:string[])=>execFileSync("docker",args,{encoding:"utf8",timeout:60000}).trim();
  const container=docker("run","--rm","-d","-p","127.0.0.1::6379","mirror.gcr.io/library/redis:7-alpine");
  try{
    const port=Number(docker("port",container,"6379/tcp").split(":").pop());
    assert.ok(Number.isInteger(port) && port>0);
    const {measureShortJob}=await import(new URL("../../../services/workers/src/queues/data-os-lanes.synthetic.ts",import.meta.url).href);
    await measureShortJob(port);
  }finally{docker("rm","-f",container);}
});

import {randomUUID} from "node:crypto";
import {advanceFirstBuild,dispatchStop,readBuildPause,resumeFirstBuild,type FirstBuildDispatch} from "../signal-first-build";
import {ceiling} from "../signal-first-build-dispatch";
import {mapStatusAfterAccess} from "../signal-map-status";
import {signalMfpLegacyWorkspaceFixtureV1} from "./signal-mfp-legacy-workspace.synthetic.fixture";
import {firstBuildImport} from "./signal-first-build.synthetic.fixture";
import {seed} from "./signal-import-finalization.synthetic.fixture";

test("only the first completed import starts a build and a missing clock yields to the next workspace",options,async()=>{
  const f=await signalMfpLegacyWorkspaceFixtureV1();
  try {
    const old=await seed(f.scoped),missing=await seed(f.scoped),fresh=await seed(f.scoped);
    await firstBuildImport(f,old,1);
    for(const owner of [old,missing,fresh])await f.query(`INSERT INTO signal_workspace_features(workspace_id,feature,enabled_by)
      VALUES($1,'mass_labeling',$2) ON CONFLICT DO NOTHING`,[owner.workspace,owner.actor]);
    await firstBuildImport(f,old,2);
    assert.equal((await f.query("SELECT 1 FROM signal_first_builds WHERE workspace_id=$1",[old.workspace])).rows.length,0);
    await f.query(`INSERT INTO signal_first_builds(workspace_id,batch_id,actor_user_id,stage,run_id,due_at)
      VALUES($1,gen_random_uuid(),$2,'preparation',gen_random_uuid(),now()-interval '1 hour')`,[missing.workspace,missing.actor]);
    const first=await firstBuildImport(f,fresh,3);
    const run=randomUUID();
    const dispatch:FirstBuildDispatch=async()=>({run_id:run});
    assert.equal((await advanceFirstBuild(f.database,dispatch))?.waiting,true);
    assert.equal((await advanceFirstBuild(f.database,dispatch))?.stage,"preparation");
    const later=await firstBuildImport(f,fresh,4);
    const state=(await f.query("SELECT batch_id,next_batch_id,run_id FROM signal_first_builds WHERE workspace_id=$1",[fresh.workspace])).rows[0];
    assert.deepEqual(state,{batch_id:first,next_batch_id:later,run_id:run});
    await f.query(`INSERT INTO signal_pipeline_stage_timings(workspace_id,run_id,stage,status)
      VALUES($1,$2,'preparation','running')`,[fresh.workspace,run]);
    await f.query("UPDATE signal_first_builds SET since=clock_timestamp()-interval '3 hours' WHERE workspace_id=$1",[fresh.workspace]);
    assert.equal((await advanceFirstBuild(f.database,dispatch))?.stopped,"expired");
    assert.equal(await mapStatusAfterAccess(f.database,fresh.workspace),"stopped");
    assert.equal(await resumeFirstBuild(f.database,fresh.workspace,randomUUID()),false);
    assert.equal(await resumeFirstBuild(f.database,fresh.workspace,fresh.actor),true);
    assert.equal(await readBuildPause(f.database,fresh.workspace),null);
    await f.query("UPDATE signal_pipeline_stage_timings SET status='cap_reached',finished_at=clock_timestamp() WHERE workspace_id=$1 AND run_id=$2",[fresh.workspace,run]);
    assert.equal((await advanceFirstBuild(f.database,dispatch))?.stopped,"ceiling");
    await f.query("UPDATE signal_pipeline_stage_timings SET status='running',finished_at=NULL WHERE workspace_id=$1 AND run_id=$2",[fresh.workspace,run]);
    assert.equal(await readBuildPause(f.database,fresh.workspace),null);
    assert.equal((await f.query(`SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated')
      AND has_function_privilege(rolname,'public.signal_first_build_wake()','EXECUTE')`)).rows.length,0);
  } finally {await f.cleanup();}
});

test("dispatch backoff, receipt replay, explicit listening permission and zero estimates",options,async()=>{
  const f=await signalMfpLegacyWorkspaceFixtureV1();
  try {
    const owner=await seed(f.scoped);
    const {workspace,actor,organization}=owner;
    await f.query("INSERT INTO signal_workspace_features(workspace_id,feature,enabled_by) VALUES($1,'mass_labeling',$2) ON CONFLICT DO NOTHING",[workspace,actor]);
    await firstBuildImport(f,owner,5);
    const again=()=>f.query("UPDATE signal_first_builds SET due_at=clock_timestamp() WHERE workspace_id=$1",[workspace]);
    const keys=new Set<string>();
    for(const error of ["listening_run_active","first_build_stage_unavailable","lease_expired","57014"]){
      const result=await advanceFirstBuild(f.database,async request=>{keys.add(request.idempotency_key);throw new Error(error);});
      assert.ok(result?.waiting);
      const receipt=(await f.query(`SELECT stopped,attempts,extract(epoch FROM due_at-clock_timestamp())::float8 delay
        FROM signal_first_builds WHERE workspace_id=$1`,[workspace])).rows[0]!;
      assert.equal(receipt.stopped,null);
      assert.ok(receipt.delay>2**(receipt.attempts-1)-1);
      await again();
    }
    const run=randomUUID();
    const dispatch:FirstBuildDispatch=async request=>{keys.add(request.idempotency_key);return {run_id:run};};
    const broken={connect:f.database.connect,query:(sql:string,args:unknown[])=>{
      if(sql.includes("SET stage=$3,run_id=$4")) throw new Error("automatic_action_not_allowed");
      return f.query(sql,args);
    }} as unknown as typeof f.database;
    assert.equal((await advanceFirstBuild(broken,dispatch))?.waiting,true);
    await again();
    assert.equal((await advanceFirstBuild(f.database,dispatch))?.stage,"preparation");
    assert.equal(keys.size,1);
    const policy=randomUUID();
    await f.query(`INSERT INTO signal_processing_policy_versions(id,organization_id,version,valid_from,valid_until,
      budget_timezone,daily_cap_micro_usd,created_by_user_id) VALUES($1,$2,1,now(),now()+interval '1 day','UTC',1000000,$3)`,
      [policy,organization,actor]);
    await f.query(`INSERT INTO signal_processing_policy_actions(policy_version_id,action,kind,provider,model,
      configuration,configuration_digest,max_execution_micro_usd,automatic_allowed)
      SELECT $1,action,'provider','typesafe','jev-1.13.0','{}',signal_semantic_context_digest_json_v2('{}'::jsonb),90000,automatic
      FROM (VALUES('mass_labeling_jev',true),('listening_jev',false)) AS flags(action,automatic)`,[policy]);
    await f.query("UPDATE signal_processing_policy_versions SET status='active' WHERE id=$1",[policy]);
    assert.equal((await ceiling(f.database,workspace,"mass_labeling_jev",0)).cap,90000);
    await assert.rejects(ceiling(f.database,workspace,"listening_jev",0),/automatic_action_not_allowed/);
    await assert.rejects(ceiling(f.database,workspace,"mass_labeling_jev",90001),/automatic_cap_insufficient/);
    // Run the installed 0283/0380 guard against an isolated tuple, including its
    // actor, policy, lease and idempotency constraints. Never enqueue a real job.
    await f.query(`CREATE TEMP TABLE synthetic_admission AS SELECT * FROM signal_processing_admissions WITH NO DATA;
      CREATE TRIGGER test_automatic BEFORE INSERT ON synthetic_admission FOR EACH ROW
      EXECUTE FUNCTION public.guard_signal_mass_labeling_admission_v1()`);
    await f.query(`UPDATE signal_first_builds SET stage='map',lease=gen_random_uuid(),
      lease_until=now()+interval '5 minutes',dispatch_key='first-build-synthetic' WHERE workspace_id=$1`,[workspace]);
    const check=(key:string)=>f.query(`INSERT INTO synthetic_admission(workspace_id,actor_user_id,policy_version_id,
      action,automatic,provider,model,execution_cap_micro_usd,configuration,idempotency_key)
      VALUES($1,$2,$3,'mass_labeling_jev',true,'typesafe','jev-1.13.0',90000,
        '{"contract_version":"mass-labeling-jev-v2","provider":"typesafe","model":"jev-1.13.0"}',$4)`,[workspace,actor,policy,key]);
    await f.query("SAVEPOINT wrong_key");
    await assert.rejects(check("first-build-wrong"),/mass_labeling_admission_invalid/);
    await f.query("ROLLBACK TO SAVEPOINT wrong_key");
    await check("first-build-synthetic");
    assert.equal(dispatchStop(new Error("automatic_cap_insufficient")),"ceiling");
    assert.equal(dispatchStop(new Error("workspace_embedding_quote_changed")),"quote");
    assert.equal(dispatchStop(new Error("automatic_action_not_allowed")),"policy");
    assert.equal((await f.query("SELECT 1 FROM signal_listening_runs WHERE workspace_id=$1",[workspace])).rows.length,0);
  } finally {await f.cleanup();}
});
