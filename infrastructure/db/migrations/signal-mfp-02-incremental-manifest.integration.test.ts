import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test from "node:test";
import type {Pool} from "pg";
import {createProcessingPolicyIdentitiesV1} from "./signal-processing-policy.fixture";

test("A15 | a three-generation manifest preserves each display cut and rejects foreign parents", {
  skip: process.env.NOISIA_MFP_PG_CI !== "true",
}, async () => {
  const {openDatabase}=await import(new URL("../../../scripts/dev-corpus/guard.mjs",import.meta.url).href);
  const pool:Pool=await openDatabase();
  const client=await pool.connect(), q=client.query.bind(client);
  try {
    await q("BEGIN");
    const {first,foreign,actors}=await createProcessingPolicyIdentitiesV1({database:pool,scoped:client});
    const workspace=first.workspace_id, root=randomUUID();
    const start=async(w=workspace)=>{
      const id=randomUUID();
      await q(`INSERT INTO signal_corpus_preparation_runs
        (workspace_id,id,actor_user_id,worker_job_id,phase,status,manifest_snapshot)
        VALUES($1,$2,$3,$4,'snapshotting','running',pg_current_snapshot())`,[w,id,actors.internal,id]);
      return id;
    };
    const seal=async(id:string,ancestors:string[])=>{
      const n=ancestors.length;
      await q(`UPDATE signal_corpus_preparation_runs SET phase='chunking',input_revision=$2,
        previous_run_id=$3,manifest_sources=$4::uuid[],counts=$5 WHERE id=$1`,
        [id,n+1,ancestors[0]??null,ancestors,{total_roots:n+1,reused_roots:n,changed_roots:0,removed_roots:0}]);
      await q("UPDATE signal_corpus_preparation_runs SET phase='complete',status='completed',completed_at=now() WHERE id=$1",[id]);
    };
    const item=async(id:string,key:string)=>q(`INSERT INTO signal_corpus_preparation_items
      (workspace_id,run_id,root_id,disposition,root_metadata,provenance,fingerprint)
      VALUES($1,$2,$3,'excluded','{"country":"CA","language":"en"}','[]','sha256:'||repeat('a',64))`,
      [workspace,id,key]);
    const patch=async(id:string,country:string|null)=>q(`INSERT INTO signal_manifest_display
      (workspace_id,run_id,root_id,country,language) VALUES ($1,$2,$3,$4,'es')`,[workspace,id,root,country]);
    const reject=async(action:()=>Promise<unknown>,code:RegExp)=>{
      await q("SAVEPOINT guard");
      await assert.rejects(action(),code);
      await q("ROLLBACK TO SAVEPOINT guard");
    };
    const base=await start();
    await item(base,root);
    await seal(base,[]);
    const second=await start();
    await item(second,randomUUID());
    await patch(second,"ES");
    await seal(second,[base]);
    const third=await start();
    await item(third,randomUUID());
    await patch(third,null);
    await reject(()=>seal(third,[second]),/manifest_parent_invalid/);
    await reject(async()=>{
      await item(third,root);
      await seal(third,[second,base]);
    },/manifest_parent_invalid/);
    await seal(third,[second,base]);
    await reject(()=>patch(base,"ES"),/manifest_display_sealed/);
    await reject(()=>q("UPDATE signal_corpus_preparation_runs SET manifest_sources='{}' WHERE id=$1",[third]),/manifest_parent_invalid/);
    await reject(async()=>seal(await start(foreign.workspace_id),[base]),/manifest_parent_invalid/);
    const cuts=await q(`SELECT run_id,count(*)::int n,count(DISTINCT root_id)::int unique_roots,
        max(root_metadata->>'country') FILTER (WHERE root_id=$2) country
      FROM signal_corpus_manifest_v1 WHERE workspace_id=$1 GROUP BY run_id ORDER BY n`,[workspace,root]);
    assert.deepEqual(cuts.rows,[
      {run_id:base,n:1,unique_roots:1,country:"CA"},
      {run_id:second,n:2,unique_roots:2,country:"ES"},
      {run_id:third,n:3,unique_roots:3,country:null},
    ]);
  } finally {
    await q("ROLLBACK");
    client.release();
    await pool.end();
  }
});
