import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { setTimeout as pause } from "node:timers/promises";
import { openDatabase } from "./guard.mjs";
import { seedTopicRefresh, nextTopicRefresh, refreshQueuedTopicFacts } from "../../infrastructure/db/signal-topic-refresh";
import type { seed } from "../../infrastructure/db/migrations/signal-import-finalization.synthetic.fixture";

type Connection = Parameters<typeof seed>[0];

// The existing checks run only in the disposable, single-service PG17 job.
// Do not flush the host's filesystem cache or touch any other container.
export async function coldStart(client:Connection, workspaces:string[]) {
  assert.equal(process.env.GITHUB_ACTIONS,"true");
  assert.equal(process.env.NOISIA_MFP_PG_CI,"true");
  assert.equal(process.env.RUNNER_ENVIRONMENT,"github-hosted");
  assert.ok(!process.env.DOCKER_HOST);
  assert.equal((await client.query("SELECT current_database() db")).rows[0].db,"noisia_mfp_ci");
  assert.equal(workspaces.length,14);
  const docker=(...args:string[])=>execFileSync("docker",args,{encoding:"utf8"}).trim();
  const id=docker("ps","--filter","publish=5432","--filter","ancestor=pgvector/pgvector:pg17","--format","{{.ID}}");
  assert.match(id,/^[0-9a-f]{12}$/);
  assert.ok(docker("port",id,"5432/tcp").includes(":5432"));
  const boot=(await client.query("SELECT pg_postmaster_start_time() t")).rows[0].t;
  await client.query("ALTER SYSTEM SET shared_buffers='1GB'");
  await client.query("ALTER SYSTEM SET max_connections=120");
  await client.query("CHECKPOINT");
  client.on("error",()=>{}); // an intentional server restart closes this connection
  docker("restart","--time","60",id);
  for(let i=0;i<60;i++){
    try{docker("exec",id,"pg_isready","-q");break}catch{await pause(1000)}
  }
  const pool=await openDatabase();
  try {
    const conn:Connection=await pool.connect();
    try{
      await conn.query(`SET work_mem='7MB';SET max_parallel_workers_per_gather=1; SET random_page_cost=1.1;
        SET effective_cache_size='3GB'; SET statement_timeout='10min'`);
      const cfg=(await conn.query(`SELECT pg_postmaster_start_time()>$1 restarted,
        current_setting('shared_buffers') buffers,current_setting('work_mem') work,
        current_setting('effective_cache_size') cache,current_setting('max_parallel_workers_per_gather') parallel,
        current_setting('random_page_cost') cost,current_setting('max_connections') connections,
        current_setting('statement_timeout') timeout`,[boot])).rows[0];
      console.log("COLD_PG",JSON.stringify(cfg));
      assert.deepEqual(cfg,{restarted:true,buffers:"1GB",work:"7MB",cache:"3GB",parallel:"1",cost:"1.1",connections:"120",timeout:"10min"});
      await seedTopicRefresh(pool);
      const raw=conn.query.bind(conn) as (s:string,v?:unknown[])=>Promise<any>;
      const proxy=Object.create(conn);
      proxy.release=()=>{};
      const db={connect:async()=>proxy,query:pool.query.bind(pool)};
      const started=performance.now();
      let maximum=0, maximumStep=0;
      const excluded=(await raw("SELECT id FROM signal_workspaces WHERE NOT (id=ANY($1::uuid[]))",[workspaces])).rows
        .map((row:{id:string})=>({workspace_id:row.id,step:"queue" as const,cooling:true}));
      // One tick per transaction, in queue order. A fixed order by workspace
      // can pass even if the live selector asks for a no-op forever.
      const seen=new Set<string>();
      for(;;){
        const job=await nextTopicRefresh(pool,excluded);
        if(!job)break;
        const {workspace_id:workspace,step}=job;
        const slot=workspaces.indexOf(workspace);
        assert.ok(slot>=0);
        const key=slot+":"+step;
        assert.ok(!seen.has(key),"Repeated pending task "+key);
        seen.add(key);
        const start=performance.now();
        let peak=0, slowest="";
        proxy.query=async(sql:string,values?:unknown[])=>{
          const tag=sql.match(/(?:INSERT INTO|UPDATE)\s+(?:public\.)?(\w+)/i)?.[1] ??
            sql.trim().replace(/\s+/g," ").slice(0,42);
          const plan=slot===0&&/INSERT INTO (?:public\.)?signal_(?:topic_facts|import_root_facts|studio_roots)\b|SET governed=to_jsonb/i.test(sql);
          if(plan && sql.includes("INSERT INTO public.signal_import_root_facts")) {
            // The baseline was canceled at ten minutes. Inspect its planner
            // choice without rerunning the unbounded nested loop.
            const old=sql.replace("mass_mentions AS NOT MATERIALIZED","mass_mentions AS MATERIALIZED");
            const root=(await raw("EXPLAIN (FORMAT JSON) "+old,values)).rows[0]["QUERY PLAN"][0].Plan;
            function walk(n:any){
              if(n["Node Type"]==="Nested Loop")console.log("COLD_NEST",JSON.stringify({
                join:n["Join Filter"],rows:n["Plan Rows"],inputs:n.Plans.map((child:any)=>
                  [child["Node Type"],child["CTE Name"]??child["Relation Name"],child["Plan Rows"]])
              }));
              n.Plans?.forEach(walk);
            }
            walk(root);
          }
          const begin=performance.now();
          let res;
          try{res=await raw((plan?"EXPLAIN (ANALYZE,BUFFERS,TIMING OFF,FORMAT JSON) ":"")+sql,values)}
          finally{
            const ms=Math.ceil(performance.now()-begin);
            if(ms>peak){peak=ms;slowest=tag}
            maximum=Math.max(maximum,ms);
            if(slot===0&&ms>50)console.log("COLD_QUERY",step,tag,ms);
          }
          if(plan){
            const p=res.rows[0]["QUERY PLAN"][0].Plan;
            const nodes:any[]=[];
            function visit(n:any){
              nodes.push([n["Relation Name"]??n["CTE Name"]??"",n["Node Type"],n["Actual Rows"],n["Actual Loops"],n["Shared Read Blocks"],n["Temp Read Blocks"]]);
              n.Plans?.forEach(visit);
            }
            visit(p);
            console.log("COLD_PLAN",step,JSON.stringify([nodes[0],...nodes.sort((a,b)=>b[3]-a[3]||b[4]-a[4]).slice(0,10)]));
            return {...res,rowCount:p.Plans[0]["Actual Rows"],rows:[]};
          }
          return res;
        };
        try{
          let observed="";
          const result=await refreshQueuedTopicFacts(db,workspace,(name)=>{observed=name},step);
          assert.notEqual(result,"idle",key);
          assert.notEqual(result,"busy",key);
          assert.equal(observed,step);
          maximumStep=Math.max(maximumStep,Math.ceil(performance.now()-start));
          console.log("COLD_STEP",JSON.stringify({slot,step,result,ms:Math.ceil(performance.now()-start),peak,slowest}));
        }catch(error){
          console.error("COLD_FAIL",slot,step,slowest,peak,(error as {code?:string}).code);
          throw error;
        }
      }
      assert.equal(seen.size,workspaces.length*4);
      const totals=(await raw(`SELECT count(*)::int registries,
        count(*) FILTER(WHERE governed IS NOT NULL)::int coverage,
        (SELECT count(*)::int FROM signal_studio_maps WHERE workspace_id=ANY($1)) maps,
        (SELECT count(*)::int FROM signal_studio_roots WHERE workspace_id=ANY($1)) roots,
        (SELECT count(*)::int FROM signal_import_root_facts WHERE workspace_id=ANY($1)) imports
        FROM signal_registry_facets WHERE workspace_id=ANY($1) AND revision=built_revision`,[workspaces])).rows[0];
      console.log("COLD_DONE",JSON.stringify({ms:Math.ceil(performance.now()-started),maximum,maximumStep,...totals}));
      assert.deepEqual(totals,{registries:14,coverage:14,maps:14,roots:299000,imports:520000});
    }finally{conn.release(true)}
    return pool;
  }catch(error){await pool.end();throw error}
}
