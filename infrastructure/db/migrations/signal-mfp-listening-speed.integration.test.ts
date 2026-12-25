import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { setTimeout as sleep } from "node:timers/promises";
import test from "node:test";
import pg from "pg";
import { proposeStudyBook, studyPackets, type BookSource } from "@noisia/query-engine";
import { recordListeningReceipt } from "../listening-receipt";
import { readListeningPageV1 } from "../signal-listening-configuration";
import { changedListeningTopicsV1, pendingListeningTopicsV1 } from "../signal-listening-cycle";
import { runListeningStreamV1 } from "../../../services/workers/src/workers/signal-listening-runner";
import { agentStep, bookWriter, parallelStudySectionsV1 } from "../../../services/workers/src/workers/signal-study-job";

import { markListeningDispatchV1, reconcileListeningDispatchesV1 } from "../signal-listening";
import type { SignalStudyV1 } from "../signal-study";

const ci = process.env.NOISIA_MFP_PG_CI === "true";
const workspace = "00000000-0000-4000-8000-000000000001";
const map = "00000000-0000-4000-8000-000000000002";
const ids = Array.from({length:70}, (_,i) => i+1);

test("a previously distant topic entering top K needs an answer even if its question is unchanged",()=>{
  const ids = new Map([["first",1],["new-neighbor",2]]);
  assert.equal(changedListeningTopicsV1(ids,ids).size,0);
  assert.deepEqual(pendingListeningTopicsV1(["new-neighbor","first","new-neighbor"],ids,new Set([1])),["new-neighbor"]);
  assert.deepEqual(pendingListeningTopicsV1(["new-neighbor"],ids,new Set([2])),[]);
});

test("P7 | same synthetic pages, topic revisions and classified sections", { skip: !ci, timeout: 360_000 }, async () => {
  const url = new URL(process.env.DATABASE_URL!);
  assert.equal(url.hostname,"127.0.0.1");
  assert.equal(url.pathname,"/noisia_mfp_ci");
  const pool = new pg.Pool({connectionString:url.href,max:1});
  const client = await pool.connect();
  const db = {query:client.query.bind(client),connect:pool.connect.bind(pool)};
  try {
    assert.match((await db.query("SHOW server_version")).rows[0].server_version,/^17\./);
    const index = (await db.query("SELECT indexdef FROM pg_indexes WHERE schemaname='public' AND indexname='signal_listening_page_answers_v1'")).rows[0].indexdef;
    // A benchmark query must never fall through to a similarly named live schema table.
    await db.query("SET search_path TO pg_temp,pg_catalog");
    // Session-local projections isolate the benchmark from the rest of the migrated fixtures.
    await db.query(`
      CREATE TEMP TABLE signal_mass_labeling_items AS SELECT '${workspace}'::uuid workspace_id,'${map}'::uuid map_id,
        n ordinal,md5(n::text)::uuid root_id,'sha256:'||repeat('a',64) input_digest,repeat('sample ',48) AS text,
        jsonb_build_array(jsonb_build_object('topic_key',(n%70+1)::text,'similarity',0.9)) candidates
        FROM generate_series(1,100000) AS seed(n);
      CREATE TEMP VIEW signal_map_items_v1 AS SELECT * FROM pg_temp.signal_mass_labeling_items;
      CREATE UNIQUE INDEX ON signal_mass_labeling_items(map_id,ordinal);
      CREATE TEMP TABLE signal_mass_labeling_root_segments AS SELECT map_id,root_id,false hashtag_only FROM signal_mass_labeling_items;
      CREATE TEMP VIEW signal_map_segments_v1 AS SELECT * FROM pg_temp.signal_mass_labeling_root_segments;
      CREATE UNIQUE INDEX ON signal_mass_labeling_root_segments(map_id,root_id);
      CREATE TEMP TABLE signal_mass_labeling_category_matches AS SELECT workspace_id,1 policy_revision,root_id,true matched FROM signal_mass_labeling_items;
      CREATE UNIQUE INDEX ON signal_mass_labeling_category_matches(workspace_id,policy_revision,root_id);
      CREATE TEMP TABLE signal_listening_answers AS SELECT workspace_id,root_id,q::bigint question_id,decode(repeat('a',64),'hex') input_sha,
        0.9::real probability,'individual'::text choice FROM signal_mass_labeling_items CROSS JOIN generate_series(1,4) AS questions(q);
      CREATE UNIQUE INDEX ON signal_listening_answers(question_id,root_id);
      CREATE INDEX ON signal_listening_answers(workspace_id,root_id);
      ANALYZE signal_mass_labeling_items; ANALYZE signal_mass_labeling_root_segments;
      ANALYZE signal_mass_labeling_category_matches; ANALYZE signal_listening_answers;
    `);
    const counts = (await db.query(`SELECT
      (SELECT count(*)::int FROM pg_temp.signal_mass_labeling_items WHERE workspace_id=$1 AND map_id=$2) roots,
      (SELECT count(*)::int FROM pg_temp.signal_listening_answers WHERE workspace_id=$1) answers`,[workspace,map])).rows[0];
    assert.deepEqual(counts,{roots:100000,answers:400000});
    const measure = async (after:boolean) => {
      let cursor=0;
      const receipt=await runListeningStreamV1({
        page_size:1000,max_in_flight:32,
        async next(){
          if(cursor>=50000)return [];
          const rows=after ? await readListeningPageV1(db,workspace,map,cursor,1000,1,ids) :
            (await db.query(`SELECT item.ordinal,item.root_id,item.input_digest,item.text,item.candidates,segment.hashtag_only,
              COALESCE(lexical.matched,false) category_match FROM signal_mass_labeling_items item
              LEFT JOIN signal_mass_labeling_root_segments segment ON segment.map_id=item.map_id AND segment.root_id=item.root_id
              LEFT JOIN signal_mass_labeling_category_matches lexical ON lexical.workspace_id=item.workspace_id AND lexical.policy_revision=$5::int AND lexical.root_id=item.root_id
              WHERE item.workspace_id=$1 AND item.map_id=$2 AND item.ordinal>$3 ORDER BY item.ordinal LIMIT $4`,[workspace,map,cursor,1000,1])).rows;
          assert.equal(rows.length,1000);
          if(!after){
            const answers=await db.query(`SELECT root_id,question_id::text,probability,choice,encode(input_sha,'hex') input_sha
              FROM signal_listening_answers WHERE workspace_id=$1 AND root_id=ANY($2::uuid[]) AND question_id=ANY($3::bigint[])`,
              [workspace,rows.map(r=>r.root_id),ids]);
            assert.equal(answers.rowCount,4000);
          } else assert.ok(rows.every(r=>r.answers.length===4));
          cursor=rows.at(-1)!.ordinal;
          return rows.map(r=>({root_id:r.root_id,request:{model:"synthetic",state:r.text,questions:{}}}));
        },
        client:{async evaluate(){
          await sleep(60);
          return {ok:true,attempts:1,throttled:0,latency_ms:60,raw_body:"{}",response:{model:"synthetic",answers:{},usage:{input_tokens:1770,output_tokens:1}}};
        }}, async flush(){}
      });
      assert.equal(receipt.roots_done,50000);
      return {load:receipt.load_ms,wall:receipt.wall_ms,percent:100*receipt.load_ms/receipt.wall_ms};
    };
    await db.query("VACUUM ANALYZE signal_listening_answers");
    const before=await measure(false);
    assert.match(index,/INCLUDE \(input_sha, probability, choice\)/);
    await db.query("CREATE INDEX ON signal_listening_answers(workspace_id,root_id,question_id) INCLUDE (input_sha, probability, choice)");
    await db.query("VACUUM ANALYZE signal_listening_answers");
    const after=await measure(true);
    console.log("P7 pages",JSON.stringify({before,after}));
    assert.ok(after.percent<=5);
    const current=new Map(ids.map(i=>[String(i),i]));
    const prior=new Map(ids.map(i=>[String(i),i<=3?i+70:i]));
    const changed=changedListeningTopicsV1(current,prior);
    const rows=(await db.query<BookSource>(`SELECT root_id::text id,text,'trigger' direction,'category' target,'synthetic' network,
      ARRAY[candidates->0->>'topic_key'] topics FROM signal_mass_labeling_items ORDER BY ordinal`)).rows;
    const revised=rows.filter(row=>row.topics.some(key=>changed.has(key))).length;
    console.log("P7 cycle",rows.length,revised);
    assert.equal(changed.size,3);
    assert.ok(revised>0 && revised<=10000);
    await db.query("UPDATE signal_mass_labeling_items SET input_digest='invalid' WHERE ordinal=1");
    const mixed=await readListeningPageV1(db,workspace,map,0,2,1,ids);
    assert.equal(mixed.length,2);
    assert.equal(mixed[0]!.answers.length,0);
    assert.ok(mixed[1]!.answers.length);
    await db.query(`CREATE TEMP TABLE signal_studies(id uuid PRIMARY KEY, lease_token uuid, state jsonb DEFAULT '{}',
      spent_micro_usd bigint DEFAULT 0, updated_at timestamptz);
      CREATE TEMP TABLE signal_listening_runs (id uuid PRIMARY KEY, lease_token uuid, status text, lease_until timestamptz,
        roots_failed int DEFAULT 0,receipt jsonb DEFAULT '{}', workspace_id uuid DEFAULT '${workspace}',spent_micro_usd bigint DEFAULT 0);
      CREATE TEMP TABLE signal_listening_unknown_deliveries (LIKE public.signal_listening_unknown_deliveries INCLUDING ALL);
      CREATE TEMP TABLE signal_listening_dispatches (LIKE public.signal_listening_dispatches INCLUDING ALL);
      INSERT INTO signal_listening_runs VALUES ('${map}','${map}','running',now()+interval '1 minute')`);
    await markListeningDispatchV1(db,{id:map,lease_token:map},[workspace],125);
    await db.query("UPDATE signal_listening_runs SET lease_token=$1",[workspace]);
    const claimed={id:map,lease_token:workspace};
    await assert.rejects(markListeningDispatchV1(db,{id:map,lease_token:map},[workspace],125),/lease_lost/);
    await assert.rejects(reconcileListeningDispatchesV1(db,{id:map,lease_token:map}),/lease_lost/);
    for(let i=0;i<2;i++){
      const unknown=await reconcileListeningDispatchesV1(db,claimed);
      assert.deepEqual([...unknown.blocked],[workspace]);
      assert.equal(unknown.reserve,125);
    }
    assert.equal((await db.query("SELECT roots_failed FROM signal_listening_runs")).rows[0].roots_failed,1);
    assert.equal((await db.query("SELECT * FROM signal_listening_dispatches")).rowCount,0);
    await assert.rejects(markListeningDispatchV1(db,claimed,[workspace],125),/delivery_unknown/);
    await markListeningDispatchV1(db,claimed,[map],125);
    const unresolved=async()=> (await db.query("SELECT delivery_id FROM signal_listening_unknown_deliveries WHERE settled_at IS NULL")).rows[0].delivery_id;
    const proof={actor_user_id:map,workspace_id:workspace,run_id:map,delivery_id:await unresolved(),provider_receipt:"fixture-1",charge_micro_usd:0};
    assert.equal(await recordListeningReceipt(db,proof),false,"live lease");
    await db.query("UPDATE signal_listening_runs SET status='failed'");
    assert.equal(await recordListeningReceipt(db,{...proof,workspace_id:map}),false);
    assert.equal(await recordListeningReceipt(db,{...proof,charge_micro_usd:126}),false);
    assert.equal(await recordListeningReceipt(db,proof),true);
    assert.equal(await recordListeningReceipt(db,proof),false);
    await db.query("UPDATE signal_listening_runs SET status='running',lease_token=$1",[map]);
    const next={id:map,lease_token:map};
    assert.deepEqual([...(await reconcileListeningDispatchesV1(db,next)).blocked],[map]);
    await markListeningDispatchV1(db,next,[workspace],125);
    await db.query("UPDATE signal_listening_runs SET status='failed'");
    assert.equal(await recordListeningReceipt(db,{...proof,delivery_id:await unresolved(),provider_receipt:"fixture-2",charge_micro_usd:45}),true);
    assert.equal((await db.query("SELECT spent_micro_usd::int cost FROM signal_listening_runs")).rows[0].cost,45);
    assert.equal((await db.query("SELECT FROM signal_listening_unknown_deliveries WHERE settled_at IS NOT NULL")).rowCount,2);
    await Promise.all([sections(db,rows,false),sections(db,rows,true)]);
  } finally {client.release(true);await pool.end();}
});

async function sections(db:Pick<pg.Pool,"query"|"connect">,rows:BookSource[],parallel:boolean) {
  const start=performance.now();
  const id=parallel?map:workspace;
  const author={model:"claude-sonnet-4-6" as const,max_tokens:4096,instructions:"Read the synthetic group"};
  const study={id,lease_token:id,state:{},spent_micro_usd:0,cap_micro_usd:10000000,
    methodology:{author,rules:{min_group:5,dominance_max:0.5},diagnostics:[]}} as unknown as SignalStudyV1;
  await db.query("INSERT INTO signal_studies(id,lease_token) VALUES ($1,$1)",[id]);
  const packets=studyPackets(rows,100);
  const sent=new Set<string>();
  // Four simultaneous drafts must actually reach the transport before it
  // returns any answer. Keep PostgreSQL, dispatch and settlement on the wall
  // clock; model only the synthetic provider's 75 s drafts and 600 s join.
  let release!:()=>void;
  const allDrafts=new Promise<void>(resolve=>{release=resolve;});
  let drafts=0,active=0,peak=0,rounds=0,joins=0;
  const deadline=setTimeout(release,10_000);
  deadline.unref();
  const agent=async ({payload}:{payload:string})=>{
    const {task}=JSON.parse(payload);
    assert.ok(!sent.has(task));
    sent.add(task);
    if(task==="consolidate"){
      assert.deepEqual([drafts,active],[4,0]);
      joins++;
    }else{
      if(active===0)rounds++;
      drafts++;
      peak=Math.max(peak,++active);
      if(drafts===4)release();
      if(parallel)await allDrafts;
      active--;
    }
    return {model:author.model,output:{motives:[]},usage:{input_tokens:100,output_tokens:10}};
  };
  await proposeStudyBook(study.methodology,{},packets,parallel?bookWriter(db,study,agent,packets,"book_"):
    (key,request)=>agentStep({database:db,study,agent,key:"book_"+key,author,...request}));
  clearTimeout(deadline);
  assert.deepEqual([drafts,peak,rounds,joins],[4,parallel?4:1,parallel?1:4,1]);
  const elapsed=Math.round(performance.now()-start);
  const projected=elapsed+rounds*75_000+joins*600_000;
  const stored=(await db.query("SELECT state,spent_micro_usd FROM signal_studies WHERE id=$1",[id])).rows[0];
  assert.equal(sent.size,5);
  assert.equal(Number(stored.spent_micro_usd),2250);
  for(const key of sent) assert.ok(stored.state.answers["book_"+key].output);
  console.log("P7 sections",parallel?"after":"before",JSON.stringify({elapsed,projected,peak,receipts:sent.size}));
  if(parallel) assert.ok(projected<=720000);
}

test("P7 | a failed sibling is attributed to its own section and waits for the rest",async()=>{
  const packets=["a","b","c"].map(stratum=>({stratum,extracts:[]}));
  const finished:string[]=[];
  const write=parallelStudySectionsV1(packets,async key=>{
    if(key==="read_b") throw Error("study_agent_answer_invalid");
    await sleep(5);
    finished.push(key);
    return key;
  },()=>3,()=>1);
  const request=(i:number)=>({payload:JSON.stringify({task:"read_"+packets[i]!.stratum,data:packets[i]}),system:"",schema:{}});
  assert.equal(await write("read_a",request(0)),"read_a");
  assert.deepEqual(finished,["read_a","read_c"]);
  await assert.rejects(write("read_b",request(1)),/answer_invalid/);
  assert.equal(await write("read_c",request(2)),"read_c");
});

test("P7 | interrupt a writer after a durable section and resume from its receipt",async()=>{
  const script=`
    const {parallelStudySectionsV1}=require("./services/workers/src/workers/signal-study-job.ts");
    const packets=["a","b"].map(stratum=>({stratum,extracts:[]}));
    const saved=new Set(JSON.parse(process.argv[1]));
    const write=parallelStudySectionsV1(packets,async key=>{
      if(!saved.has(key)) console.log(key);
      return key;
    },()=>1,()=>1);
    (async()=>{for(const data of packets){
      const task="read_"+data.stratum;
      await write(task,{payload:JSON.stringify({task,data})});
      if(!saved.size) await new Promise(()=>setInterval(()=>{},10000));
    }})();`;
  const start=(saved:string[])=>spawn(process.execPath,["--import","tsx","-e",script,JSON.stringify(saved)],
    {cwd:new URL("../../../",import.meta.url),stdio:["ignore","pipe","inherit"]});
  const child=start([]);
  const deadline=AbortSignal.timeout(30_000);
  const exit=once(child,"exit");
  const [receipt]=await once(child.stdout!,"data",{signal:deadline}).finally(()=>child.kill("SIGKILL"));
  assert.equal((await exit)[1],"SIGKILL");
  assert.equal(String(receipt).trim(),"read_a");
  const resumed=start(["read_a"]);
  let sent="";
  resumed.stdout!.on("data",chunk=>{sent+=chunk;});
  assert.equal((await once(resumed,"exit",{signal:AbortSignal.timeout(30_000)}).finally(()=>resumed.kill("SIGKILL")))[0],0);
  assert.equal(sent.trim(),"read_b");
});
