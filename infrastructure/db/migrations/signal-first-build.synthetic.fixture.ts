import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { advanceFirstBuild,readFirstBuildForTeam,type FirstBuildDispatch } from "../signal-first-build";
import {seed,sha} from "./signal-import-finalization.synthetic.fixture";
import { signalMfpLegacyWorkspaceFixtureV1 } from "./signal-mfp-legacy-workspace.synthetic.fixture";

type Fixture=Awaited<ReturnType<typeof signalMfpLegacyWorkspaceFixtureV1>>;
export async function firstBuildImport(f:Fixture,owner:Awaited<ReturnType<typeof seed>>,size:number) {
  const id=randomUUID();
  await f.query(`INSERT INTO import_batches(id,workspace_id,data_source_id,source_system,source_file_name,source_file_hash,status,
    record_count,included_count,excluded_count,duplicate_count,imported_by_user_id)
    VALUES($1,$2,$3,'synthetic','first-test.csv',$4,'completed',$5,$5,0,0,$6)`,
    [id,owner.workspace,owner.source,sha(id),size,owner.actor]);
  return id;
}

// Disposable PG only. Synthetic executors replace long worker/provider jobs. The trigger, queue,
// workspace permissions, durable receipts, SQL aggregation and clock are the production implementations.
export async function syntheticFirstBuild(size:number, failAt?:string) {
  const f=await signalMfpLegacyWorkspaceFixtureV1();
  try {
    const {database:db,query}=f;
    const owner=await seed(f.scoped);
    const {workspace:ws,actor}=owner;
    const map=randomUUID();
    await query(`INSERT INTO signal_workspace_features(workspace_id,feature,enabled_by)
      VALUES($1,'mass_labeling',$2) ON CONFLICT DO NOTHING`,[ws,actor]);
    await query(`CREATE TEMP TABLE synthetic_text AS SELECT gen_random_uuid() AS root_id,
      'synthetic text '||i AS body FROM generate_series(1,$1::int) i`,[size]);
    const batch=await firstBuildImport(f,owner,size);
    const seen=new Set<string>(),ids=[batch];
    const dispatch:FirstBuildDispatch=async req=>{
      assert.equal(req.workspace_id,ws);
      assert.equal(req.actor_user_id,actor);
      assert.equal(req.batch_id,batch);
      assert.equal(seen.has(req.idempotency_key),false);
      seen.add(req.idempotency_key);
      const id=randomUUID(),stage=req.next;
      ids.push(id);
      if(stage==="listening"){
        assert.equal(req.map_id,map);
        await query(`INSERT INTO signal_listening_runs(id,workspace_id,kind,plan,cap_micro_usd,status)
          VALUES($1,$2,'listening',jsonb_build_object('map_id',$3::text),100000,'running')`,[id,ws,map]);
        await query(`WITH question AS (
          INSERT INTO signal_listening_questions(workspace_id,question_digest,model,kind,wire,label)
          VALUES($2,'sha256:'||repeat('a',64),'fixture','choice','{}','channel') RETURNING id)
          INSERT INTO signal_listening_answers(question_id,root_id,workspace_id,input_sha,probability,choice,run_id)
          SELECT q.id,t.root_id,$2,decode(repeat('ab',32),'hex'),1,CASE WHEN t.score>0 THEN 'store' ELSE 'web' END,$1
          FROM synthetic_text t CROSS JOIN question q`,[id,ws]);
        await query("UPDATE signal_listening_runs SET roots_done=$2,status='completed',completed_at=clock_timestamp() WHERE id=$1",[id,size]);
      }else{
        await query(`INSERT INTO signal_pipeline_stage_timings(workspace_id,run_id,stage,status,started_at)
          VALUES($1,$2,$3,'running',clock_timestamp())`,[ws,id,stage]);
        const step={
          preparation:"UPDATE synthetic_text SET body=trim(body)",
          vectors:"ALTER TABLE synthetic_text ADD COLUMN magnitude int GENERATED ALWAYS AS (length(body)) STORED",
          map:"ALTER TABLE synthetic_text ADD COLUMN score int",
          classification:"UPDATE synthetic_text SET score=magnitude%2",
        }[stage as "preparation"|"vectors"|"map"|"classification"];
        await query(step);
        await query(`UPDATE signal_pipeline_stage_timings SET status=$3,items=$4,finished_at=clock_timestamp()
          WHERE workspace_id=$1 AND run_id=$2`,[ws,id,failAt===stage?"failed":"completed",size]);
      }
      return {run_id:id,map_id:stage==="classification"?map:undefined};
    };
    for(let i=0;i<10;i++) {
      const result=await advanceFirstBuild(db,dispatch);
      if(result?.stopped || result?.stage==="study") break;
    }
    assert.equal(await advanceFirstBuild(db,dispatch),null);
    const state=await readFirstBuildForTeam(db,ws,actor);
    assert.equal(await readFirstBuildForTeam(db,ws,randomUUID()),null);
    if(failAt){
      assert.equal(state?.stage,failAt);
      assert.ok(state?.stopped && !state.draft);
    } else {
      assert.equal(state?.stopped,null);
      assert.equal(state?.stage,"study");
      assert.equal(state.draft.sections.reduce((n:number,r:{roots:number})=>n+r.roots,0),size);
    }
    const times=(await query(`SELECT stage,extract(epoch FROM (finished_at-started_at))::float8 AS seconds,
      greatest(0,extract(epoch FROM (started_at-lag(finished_at) OVER(ORDER BY queued_at))))::float8 AS idle
      FROM signal_pipeline_stage_timings t WHERE workspace_id=$1 AND (run_id=ANY($2::uuid[]) OR
        run_id=(SELECT run_id FROM signal_first_builds WHERE workspace_id=$1)) ORDER BY queued_at`,[ws,ids])).rows;
    return times as {stage:string;seconds:number;idle:number}[];
  }finally{await f.cleanup();}
}
