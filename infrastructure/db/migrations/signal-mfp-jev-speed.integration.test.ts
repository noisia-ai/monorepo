// Synthetic transport + PostgreSQL ledger benchmark. The schema is private to
// this test. Copy only the columns and the insert lineage guard, never data.
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { fork } from "node:child_process";
import { fileURLToPath } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";
import pg from "pg";
import { entityContextDigestV1,labelerDigestV1,massLabelingJevIdentityV2,type MassLabelingInputV1 } from "@noisia/query-engine";
import { createMassLabelingStoreV1 } from "../signal-mass-labeling";
import type { LabelingRunV1 } from "../signal-labeling-runs";
import { processMassLabelingJevV1 } from "../../../services/workers/src/workers/signal-mass-labeling-jev";
import { createJevPageStorageV1 } from "../../../services/workers/src/workers/signal-labeling-receipt-storage";
import { createMassPacedProviderV1,type JevRequestV1 } from "../../../services/workers/src/providers/typesafe-jev";
import { createLocalJevRateLimiterV1 } from "../../../services/workers/src/providers/jev-paced-client";

// Explicit, isolated manual benchmark. Never activate the long run in Actions.
const manual=process.env.JEV_BENCH_89K==="true" && !process.env.CI && !process.env.GITHUB_ACTIONS;
function database(schema:string){
  const target=new URL(process.env.DATABASE_URL!);
  assert.ok(process.env.GITHUB_ACTIONS==="true" || manual);
  assert.equal(process.env.NOISIA_MFP_PG_CI,"true");
  assert.ok(!target.search && !target.hash && ["postgresql:","postgres:"].includes(target.protocol));
  assert.equal(target.host,"127.0.0.1:5432");
  assert.equal(target.pathname,"/noisia_mfp_ci");
  assert.match(schema,/^jev_[a-f0-9]{32}$/u);
  return new pg.Pool({connectionString:target.href,options:"-c search_path="+schema,max:4});
}
const context={entities:[{entity_id:"category",kind:"category" as const,name:"Tea",aliases:[],disambiguation:null}]};
const identity=massLabelingJevIdentityV2({category:"tea",candidate_language:"original",interests:[]});
type Scenario={schema:string;count:number;fast:boolean;limited:boolean;run:LabelingRunV1;map:string};
async function seed(s:Scenario){
  const db=database(s.schema);
  try{
    assert.equal(Math.floor(Number((await db.query("SHOW server_version_num")).rows[0].server_version_num)/10000),17);
    await db.query("CREATE SCHEMA "+s.schema);
    for(const table of ["signal_labeling_calls","signal_labeling_runs","signal_labeler_versions","signal_mass_labeling_items",
      "signal_mass_labeling_results","signal_mass_labeling_runs","signal_mass_labeling_maps","signal_mass_labeling_localizations","mentions","signal_mass_labeling_call_roots"]){
      await db.query(`CREATE TABLE ${table} AS SELECT * FROM public.${table} WITH NO DATA`);
    }
    await db.query(`ALTER TABLE signal_labeling_calls ALTER id SET DEFAULT gen_random_uuid(),ALTER status SET DEFAULT 'reserved',
      ALTER results_applied SET DEFAULT false, ALTER created_at SET DEFAULT now(), ADD PRIMARY KEY(id),ADD UNIQUE(custom_id);
      CREATE INDEX pending ON signal_labeling_calls(run_id,created_at,id) WHERE NOT results_applied;
      ALTER TABLE signal_mass_labeling_items ADD PRIMARY KEY(map_id,root_id),ADD UNIQUE(ordinal);
      ALTER TABLE signal_mass_labeling_results ADD PRIMARY KEY(map_id,root_id);
      ALTER TABLE mentions ADD PRIMARY KEY(id);
      ALTER TABLE signal_mass_labeling_call_roots ADD PRIMARY KEY(run_id,root_id);
      CREATE TABLE sends(id text PRIMARY KEY);
      CREATE TABLE objects(path text PRIMARY KEY,body bytea)`);
    const definition=(await db.query("SELECT pg_get_functiondef('public.guard_signal_mass_labeling_result_v1()'::regprocedure) AS fn")).rows[0].fn as string;
    await db.query(definition.replace("public.guard_signal_mass_labeling_result_v1",s.schema+".guard_signal_mass_labeling_result_v1")
      .replace(/SET search_path [^\n]+/u,"SET search_path TO "+s.schema));
    await db.query("CREATE TRIGGER lineage BEFORE INSERT ON signal_mass_labeling_results FOR EACH ROW EXECUTE FUNCTION guard_signal_mass_labeling_result_v1()");
    const {run,map}=s;
    await db.query("INSERT INTO signal_labeler_versions(id,identity) VALUES($1,$2)",[run.id,identity]);
    await db.query("INSERT INTO signal_labeling_runs(id,workspace_id,labeler_version_id,status,lease_token,lease_until) VALUES($1,$2,$1,'running',$3,now()+interval '3 hours')",[run.id,run.workspace_id,run.lease_token]);
    await db.query("INSERT INTO signal_mass_labeling_runs(run_id,map_id,workspace_id) VALUES($1,$2,$3)",[run.id,map,run.workspace_id]);
    await db.query("INSERT INTO signal_mass_labeling_maps(id,map_digest) VALUES($1,'synthetic')",[map]);
    const candidates=Array.from({length:4},(_,i)=>({topic_key:"tea"+i,name:"Tea "+i,definition:"Synthetic topic "+i,similarity:0.9-i/10}));
    await db.query(`INSERT INTO signal_mass_labeling_items(workspace_id,map_id,root_id,input_digest,text,chunk_index,candidates,ordinal)
      SELECT $1,$2,gen_random_uuid(),'input-'||i,'Tea '||i||repeat(' sample',300),1,$3,i FROM generate_series(1,$4::int) i`,
      [run.workspace_id,map,JSON.stringify(candidates),s.count]);
    await db.query("INSERT INTO mentions(workspace_id,id) SELECT workspace_id,root_id FROM signal_mass_labeling_items");
    await db.query("ANALYZE signal_mass_labeling_items; ANALYZE mentions");
  }finally{await db.end();}
}
function response(request:JevRequestV1){
  return JSON.stringify({model:request.model,usage:{input_tokens:2900,output_tokens:0},
    answers:Object.fromEntries(Object.entries(request.questions).map(([key,q])=>[key,q.type==="noul"?{type:"noul",noul:0.8}:
      {type:"choice",choice:Object.keys(q.criteria)[0],confidence:1,probabilities:Object.fromEntries(Object.keys(q.criteria).map((k,i)=>[k,i?0:1]))}]))});
}
async function execute(s:Scenario,kill=false){
  const {run,fast}=s,db=database(s.schema);
  let cursor=0;
  try{
    const save=async(path:string,bytes:Buffer)=>{
      await db.query("INSERT INTO objects VALUES($1,$2)",[path,bytes]);
      return path;
    };
    const pages=createJevPageStorageV1({SUPABASE_URL:"https://synthetic.invalid",SUPABASE_SERVICE_ROLE_KEY:"synthetic"},async(url,init)=>{
      const path=String(url).split("/corpus-files/")[1]!;
      if(init?.method==="POST"){await save(path,Buffer.from(init.body as Uint8Array));return new Response();}
      return new Response((await db.query("SELECT body FROM objects WHERE path=$1",[path])).rows[0].body);
    });
    const store=createMassLabelingStoreV1({database:db,storeRawVerified:true,
      ...(fast?{storeJevPage:pages.put}:{}),storeRaw:async a=>{
        await save(a.call_id,Buffer.from(a.raw_text));
        assert.equal((await db.query("SELECT body FROM objects WHERE path=$1",[a.call_id])).rows[0].body.toString(),a.raw_text);
        return a.call_id;
      }});
    // Scope/auth and tenancy are exercised by the product integration suite.
    // Isolate reservation writes, real receipt persistence, settlement and lineage.
    store.claim=async()=>run;
    store.release=store.renew=async()=>{};
    store.inputs=async()=> (await db.query<MassLabelingInputV1>(`SELECT item.*,NULL title,NULL platform,NULL content_type,NULL author,
      NULL language,NULL published_at,'synthetic' map_digest FROM signal_mass_labeling_items item
      WHERE ordinal>$1 ORDER BY ordinal LIMIT $2`,[cursor,fast?1000:200])).rows;
    store.reserve=async(_,proposals)=>{
      const rows=await db.query(`INSERT INTO signal_labeling_calls(run_id,workspace_id,custom_id,request_digest,request,inputs,reserved_micro_usd)
        SELECT $1,$2,x.custom_id,x.request_digest,x.request,x.inputs,x.reserved_micro_usd FROM jsonb_to_recordset($3::jsonb)
          x(custom_id text,request_digest text,request jsonb,inputs jsonb,reserved_micro_usd bigint) RETURNING *`,
        [run.id,run.workspace_id,JSON.stringify(proposals)]);
      cursor+=proposals.length;
      return rows.rows;
    };
    store.markSubmitting=async(_,calls)=>{
      if(!fast)await db.query("UPDATE signal_labeling_calls SET status='submitting' WHERE id=ANY($1::uuid[])",[calls.map(c=>c.id)]);
    };
    store.finish=async()=>Number((await db.query("SELECT count(*) n FROM signal_mass_labeling_results")).rows[0].n)===s.count?"completed":"running";
    const limiter=createLocalJevRateLimiterV1({input_tokens_per_second:s.limited?90000:10000000,requests_per_second:s.limited?72:10000});
    const acquire=limiter.acquire;
    let issued=0,committed=0;
    if(kill){
      limiter.acquire=async(tokens,signal)=>{
        if(++issued>500)return new Promise<never>(()=>{});
        return acquire(tokens,signal);
      };
      const journal=store.checkpoint!;
      store.checkpoint=async(owner,rows)=>{
        await journal(owner,rows);
        committed+=rows.length;
        if(committed===500)process.kill(process.pid,"SIGKILL");
      };
    }
    const simulate=async(request:JevRequestV1)=>{
      if(!fast&&s.limited)await limiter.acquire(2900);
      await Promise.all([sleep(60),db.query("INSERT INTO sends VALUES(md5($1))",[JSON.stringify(request)])]);
      return response(request);
    };
    const provider=fast?createMassPacedProviderV1("synthetic",limiter,65536,async(_,init)=>
      new Response(await simulate(JSON.parse(String(init?.body))))):
      {max_concurrency:8,evaluate:async(request:JevRequestV1)=>({body:await simulate(request),http_status:200,latency_ms:60})};
    for(let page=0;page<=Math.ceil(s.count/(fast?1000:200));page++){
      const result=await processMassLabelingJevV1({run_id:run.id,store,provider});
      if(result.status==="completed")return;
      assert.equal(result.status,"running");
      assert.ok(result.roots);
    }
    assert.fail("incomplete ledger");
  }finally{await db.end();}
}
async function waitForKill(child:ReturnType<typeof fork>){
  return new Promise((resolve,reject)=>{
    const deadline=setTimeout(()=>{child.kill("SIGKILL");reject(Error("JEV crash test timed out"));},60_000);
    child.once("error",error=>{clearTimeout(deadline);reject(error);});
    child.once("exit",(_,signal)=>{clearTimeout(deadline);resolve(signal);});
  });
}
async function measure(count:number,fast:boolean,limited:boolean,kill=false){
  const run:LabelingRunV1={id:randomUUID(),workspace_id:randomUUID(),actor_user_id:randomUUID(),kind:"mass_labeling",identity,
    labeler_digest:labelerDigestV1(identity),entity_context_digest:entityContextDigestV1(context),entity_context_version_no:1,context,
    lease_token:randomUUID(),cursor_root_id:null,cap_micro_usd:"1000000000",processing_admission_id:randomUUID(),status:"running",error_code:null};
  const s={run,map:randomUUID(),schema:"jev_"+randomUUID().replaceAll("-",""),count,fast,limited};
  await seed(s);
  const db=database(s.schema);
  try{
    const start=performance.now();
    if(kill){
      const child=fork(fileURLToPath(import.meta.url),[],{execArgv:["--import","tsx"],env:{...process.env,JEV_KILL_CASE:JSON.stringify(s)}});
      const signal=await waitForKill(child);
      assert.equal(signal,"SIGKILL");
      assert.equal((await db.query("SELECT count(*)::int n FROM signal_labeling_calls WHERE jev_checkpoint IS NOT NULL")).rows[0].n,500);
    }
    await execute(s);
    const seconds=(performance.now()-start)/1000;
    const metrics=(await db.query(`SELECT count(*)::int settled,sum(reserved_micro_usd) reserved,sum(settled_micro_usd) paid,
      (SELECT count(*)::int FROM sends) sends,(SELECT count(*)::int FROM objects) objects
      FROM signal_labeling_calls WHERE status='settled' AND results_applied AND jev_checkpoint IS NULL
      AND raw_storage_verified_at IS NOT NULL AND usage->>'input_tokens'='2900'`)).rows[0];
    console.log("P1_BENCH",JSON.stringify({count,fast,limited,kill,seconds,rps:count/seconds,objects:metrics.objects}));
    assert.equal(metrics.settled,count);assert.equal(metrics.sends,count);
    assert.equal(metrics.objects,fast?Math.ceil(count/1000):count);
    if(fast&&!kill&&limited){
      const rate=Math.min(72,Math.floor(90000/2900));
      assert.ok(seconds<=count/rate*1.25,`Exceeded 125% of theoretical duration at ${rate} rps`);
    }
    if(fast&&!kill&&!limited)assert.ok(count/seconds>=300);
    return [metrics.reserved,metrics.paid];
  }finally{await db.query("DROP SCHEMA "+s.schema+" CASCADE");await db.end();}
}
if(process.env.JEV_KILL_CASE){
  execute(JSON.parse(process.env.JEV_KILL_CASE),true).catch(error=>{console.error(error);process.exitCode=1;});
}else test("JEV page throughput and crash recovery on PostgreSQL 17",{skip:process.env.NOISIA_MFP_PG_CI!=="true",timeout:manual?8_000_000:750_000},async()=>{
  if(!manual){
    await measure(1000,true,false,true);
    const open=await measure(5000,true,false);
    const old=await measure(5000,false,true);
    assert.deepEqual(open,old);
    assert.deepEqual(await measure(5000,true,true),old);
  }else{
    const baseline=process.env.JEV_REPEAT_BASELINE==="true"?await measure(89000,false,true):undefined;
    const current=await measure(89000,true,true);
    if(baseline)assert.deepEqual(current,baseline);
  }
});
