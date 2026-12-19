import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { signalMfpLegacyWorkspaceFixtureV1 } from "./signal-mfp-legacy-workspace.synthetic.fixture";
import { samplePipelineStages,readPipelineSteps } from "../signal-pipeline-stage-timings";

test("stage clocks on migrated PG17 sample three times, alert once and keep receipts private",{
  skip:process.env.NOISIA_MFP_PG_CI!=="true",timeout:300000
},async()=>{
  const f=await signalMfpLegacyWorkspaceFixtureV1();
  try{
    const run=randomUUID(),params=[f.workspace_id,run];
    const initial=await readPipelineSteps(f.database,f.workspace_id);
    assert.ok(initial.some(row=>row.stage==="preparation"));
    const start=performance.now();
    await f.query(`INSERT INTO signal_pipeline_stage_timings(workspace_id,stage,run_id,status,started_at,items,total)
      VALUES($1,'study',$2,'running',now()-interval '10 minutes',50,5000)`,params);
    for(let n=1;n<=4;n++){
      await f.query("UPDATE signal_pipeline_stage_timings SET next_sample=now()-interval '1 second' WHERE workspace_id=$1 AND run_id=$2",params);
      await samplePipelineStages(f.database);
      const rows=await readPipelineSteps(f.database,f.workspace_id);
      assert.equal(Boolean(rows.find(row=>row.stage==="study")?.cause),n>=3);
      assert.doesNotMatch(JSON.stringify(rows),/run_id|workspace_id|usd|budget|sample/iu);
    }
    await f.query("UPDATE signal_pipeline_stage_timings SET status='completed',finished_at=clock_timestamp() WHERE workspace_id=$1 AND run_id=$2",params);
    const result=await f.query("SELECT event FROM signal_pipeline_stage_events WHERE workspace_id=$1 AND run_id=$2",params);
    const events=result.rows.map(row=>row.event);
    assert.equal(events.filter(e=>e==="pipeline_stage_behind_budget").length,1);
    assert.equal(events.filter(e=>e==="pipeline_stage_progress").length,4);
    assert.ok(events.includes("pipeline_run_completed")&&events.includes("pipeline_stage_started")&&events.includes("pipeline_stage_completed"));
    console.log("P6 timings with four samples and status reads (ms)",performance.now()-start);
  }finally{await f.cleanup();}
});

test("map state is scoped and exposes only an allowlisted word before a map is ready",{
  skip:process.env.NOISIA_MFP_PG_CI!=="true",timeout:120000
},async()=>{
  const {mapStatusAfterAccess}=await import("../signal-map-status");
  const {listeningMapForReaderV1}=await import("../signal-listening-public");
  const f=await signalMfpLegacyWorkspaceFixtureV1();
  try{
    const id=randomUUID();
    await f.query(`INSERT INTO signal_pipeline_stage_timings(workspace_id,stage,run_id,status)
      VALUES($1,'map',$2,'running')`,[f.workspace_id,id]);
    assert.equal(await mapStatusAfterAccess(f.database,randomUUID()),"none");
    assert.equal(await mapStatusAfterAccess(f.database,f.workspace_id),"preparing");
    await f.query("UPDATE signal_pipeline_stage_timings SET status='failed',finished_at=clock_timestamp() WHERE workspace_id=$1 AND run_id=$2",[f.workspace_id,id]);
    const status=await mapStatusAfterAccess(f.database,f.workspace_id);
    const projected=listeningMapForReaderV1({contract_version:"signal-listening-map-v1",workspace_id:f.workspace_id,
      map_status:status,cycle_id:null,round:null,completed_at:null,can_edit:false,themes:[]},false);
    assert.deepEqual(projected,{reviewed:false,map_status:"stopped",can_edit:false,themes:[]});
  }finally{await f.cleanup();}
});
