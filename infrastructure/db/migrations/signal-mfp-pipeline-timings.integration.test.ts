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
      VALUES($1,'preparation',$2,'running',now()-interval '10 minutes',50,5000)`,params);
    for(let n=1;n<=4;n++){
      await f.query("UPDATE signal_pipeline_stage_timings SET next_sample=now()-interval '1 second' WHERE workspace_id=$1 AND run_id=$2",params);
      await samplePipelineStages(f.database);
      const rows=await readPipelineSteps(f.database,f.workspace_id);
      assert.equal(Boolean(rows.find(row=>row.stage==="preparation")?.cause),n>=3);
      assert.doesNotMatch(JSON.stringify(rows),/run_id|workspace_id|usd|budget|sample/iu);
    }
    await f.query("UPDATE signal_pipeline_stage_timings SET status='completed',finished_at=clock_timestamp() WHERE workspace_id=$1 AND run_id=$2",params);
    const result=await f.query("SELECT event FROM signal_pipeline_stage_events WHERE workspace_id=$1 AND run_id=$2",params);
    const events=result.rows.map(row=>row.event);
    assert.equal(events.filter(e=>e==="pipeline_stage_behind_budget").length,1);
    assert.equal(events.filter(e=>e==="pipeline_stage_progress").length,4);
    assert.ok(events.includes("pipeline_stage_started")&&events.includes("pipeline_stage_completed"));
    const study=randomUUID(),extension=randomUUID(),batch=randomUUID();
    await f.query(`INSERT INTO signal_pipeline_stage_timings(workspace_id,stage,run_id,status,started_at)
      VALUES ($1,'study',$2,'running',now()-interval '1 hour'),($1,'extension',$3,'running',now()-interval '1 hour')`,
      [f.workspace_id,study,extension]);
    await f.query(`CREATE TEMP TABLE batch_clock(id uuid,workspace_id uuid,status text,record_count integer,progress_record_count integer);
      CREATE TRIGGER clock AFTER INSERT OR UPDATE ON batch_clock
      FOR EACH ROW EXECUTE FUNCTION public.signal_pipeline_clock_v1('import')`);
    await f.query("INSERT INTO batch_clock VALUES($1,$2,'processing',null,0)",[batch,f.workspace_id]);
    const probes=[f.workspace_id,[batch,study,extension]];
    for(let n=0;n<5;n++){
      if(n===3)await f.query("UPDATE batch_clock SET progress_record_count=120");
      await f.query(`UPDATE signal_pipeline_stage_timings SET started_at=now()-interval '1 hour',next_sample=now()
        WHERE workspace_id=$1 AND run_id=ANY($2::uuid[])`,probes);
      await samplePipelineStages(f.database);
    }
    const steps=(await readPipelineSteps(f.database,f.workspace_id)).filter(row=>["import","study","extension"].includes(row.stage));
    assert.equal(steps.length,3);
    assert.equal(steps.find(row=>row.stage==="import")?.items,120);
    assert.ok(steps.every(row=>row.cause===null&&row.remaining===null));
    assert.equal((await f.query(`SELECT id FROM signal_pipeline_stage_events WHERE workspace_id=$1
      AND run_id=ANY($2::uuid[]) AND event='pipeline_stage_behind_budget'`,probes)).rows.length,0);
    for(const name of ["paused","pending","ready","retired"]){
      await f.query("UPDATE batch_clock SET status=$1",[name]);
      assert.equal((await f.query("SELECT finished_at FROM signal_pipeline_stage_timings WHERE run_id=$1",[batch])).rows[0].finished_at,null);
    }
    const checks=await f.query(`SELECT step,public.signal_pipeline_closed_v1(step,terminal) known,
      public.signal_pipeline_closed_v1(step,'paused') paused,public.signal_pipeline_closed_v1(step,'pending') pending
      FROM (VALUES ('import','failed'),('preparation','superseded'),('vectors','outcome_unknown'),('map','ready'),
        ('classification','canceled'),('extension','completed'),('listening','cap_reached'),('study','failed')) x(step,terminal)`);
    assert.ok(checks.rows.every(row=>row.known && !row.paused && !row.pending));
    await f.query("UPDATE batch_clock SET status='failed'");
    assert.equal((await readPipelineSteps(f.database,f.workspace_id)).find(row=>row.stage==="import")?.status,"stopped");
    await f.query("UPDATE signal_pipeline_stage_timings SET status='completed',finished_at=clock_timestamp() WHERE run_id=$1",[study]);
    assert.ok((await f.query("SELECT id FROM signal_pipeline_stage_events WHERE run_id=$1 AND event='pipeline_run_completed'",[study])).rows.length);
    const outstanding=async()=> (await f.query("SELECT id FROM signal_pipeline_stage_events WHERE workspace_id=$1 AND run_id=ANY($2::uuid[]) ORDER BY id",probes)).rows.map(row=>row.id);
    const before=await outstanding();
    assert.ok(before.length>0);
    await samplePipelineStages(f.database,false);
    const after=new Set(await outstanding());
    assert.ok(before.every(id=>after.has(id)));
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
