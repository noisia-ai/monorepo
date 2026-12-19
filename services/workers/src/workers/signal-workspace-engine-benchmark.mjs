import { strict as assert } from "node:assert";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import pg from "pg";
import { SIGNAL_WORKSPACE_ENGINE_CONFIG_V1 } from "@noisia/query-engine";
import { runInterpretationWavesV1 } from "./signal-workspace-engine-interpret.ts";
import { spoolSignalWorkspaceEngineInputV1 } from "./signal-workspace-engine-files.ts";

assert.equal(process.env.NOISIA_MFP_PG_CI,"true");
const url=new URL(process.env.DATABASE_URL);
assert.equal(url.hostname,"127.0.0.1");
assert.equal(url.pathname,"/noisia_mfp_ci");
const db=new pg.Client({connectionString:url.href});
await db.connect();
await db.query("set search_path=public,extensions,pg_temp");
assert.equal((await db.query("show server_version_num")).rows[0].server_version_num.slice(0,2),"17");
const plan=Array.from({length:27},(_,i)=>i);
const hash=text=>"sha256:"+createHash("sha256").update(text).digest("hex");
const id=n=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
const clock=()=>performance.now();
async function groups(width,series,ms,kill=false){
  const start=clock();
  // Restore settled responses missing their local checkpoint. An outstanding
  // send without a durable answer is never authorization to send it again.
  await db.query("insert into p2_checkpoints select * from p2_receipts where series=$1 on conflict do nothing",[series]);
  const done=new Set((await db.query("select batch from p2_checkpoints where series=$1",[series])).rows.map(r=>r.batch));
  await runInterpretationWavesV1(plan.filter(i=>!done.has(i)),width,async batch=>{
    await db.query("insert into p2_sends values ($1,$2)",[series,batch]);
    await delay(ms);
    await db.query("insert into p2_receipts values ($1,$2)",[series,batch]);
    if(!kill || batch<4)await db.query("insert into p2_checkpoints values ($1,$2)",[series,batch]);
  },async()=>{if(kill)process.kill(process.pid,"SIGKILL")});
  for(const table of ["p2_checkpoints","p2_sends"])
    assert.equal((await db.query("select * from "+table+" where series=$1",[series])).rowCount,27);
  assert.equal((await db.query("select * from p2_receipts where series=$1",[series])).rowCount,27);
  const elapsed=clock()-start;
  console.log("P2 groups",series,elapsed);
  if(series==="after"){
    assert.ok(elapsed<=360000);
    await delay(600000);
    console.log("P2 with simulated consolidation",clock()-start);
  }
}
async function spool(size){
  const root=await mkdtemp(join(tmpdir(),"p2-"));
  const start=clock();
  try{
    const result=await spoolSignalWorkspaceEngineInputV1({storage_root:root,directory:join(root,"input"),
      snapshot:{workspace_id:id(1),preparation_run_id:id(2),embedding_run_id:id(3),input_revision:1,
        embedding_config_digest:hash("e"),context_digest:hash("c"),catalog_digest:hash("g"),config:SIGNAL_WORKSPACE_ENGINE_CONFIG_V1,
        dimensions:1024,chunk_policy_version:"corpus-text-chunks-v1",roots:250000,chunks:250000,guides:0},
      guides:(async function*(){})(),chunks:(async function*(){
        for(let i=0;i<250000;i+=size){
          const page=await db.query("select n, v::text as vector from p2_vectors where n>$1 order by n limit $2",[i,size]);
          yield page.rows.map(({n,vector})=>{
            const text="synthetic "+n, digest=hash(text);
            return {root_id:id(n),root_fingerprint:digest,asset_sha256:digest,expected_chunks:1,chunk_index:0,start:0,end:text.length,chunk_sha256:digest,text,vector:JSON.parse(vector)};
          });
        }
      })()});
    const elapsed=clock()-start;
    console.log("P2 export",size,elapsed);
    if(size===5000)assert.ok(elapsed<=90000);
    return result;
  }finally{await rm(root,{recursive:true,force:true})}
}
if(process.argv[2]==="interrupt")await groups(8,"resume",10,true);
try{
  await db.query("create table p2_sends(series text,batch int,primary key(series,batch)); create table p2_receipts(like p2_sends including all); create table p2_checkpoints(like p2_sends including all)");
  const child=spawn(process.execPath,["--import","tsx",fileURLToPath(import.meta.url),"interrupt"],{stdio:"inherit"});
  await new Promise((resolve,reject)=>child.on("exit",(_,signal)=>signal==="SIGKILL"?resolve():reject(Error("kill failed"))));
  assert.equal((await db.query("select * from p2_checkpoints")).rowCount,4);
  assert.equal((await db.query("select * from p2_receipts")).rowCount,8);
  await groups(8,"resume",10);
  await db.query("create temp table p2_vectors(n int primary key,v vector(1024)); insert into p2_vectors select n,array_fill(0.03125::real,array[1024])::vector from generate_series(1,250000) n");
  await Promise.all([groups(1,"before",75000),groups(8,"after",75000),
    (async()=>assert.deepEqual(await spool(128),await spool(5000)))()]);
}finally{
  await db.query("drop table if exists p2_checkpoints,p2_sends,p2_receipts");
  await db.end();
}
