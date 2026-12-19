import assert from "node:assert/strict";
import {fork} from "node:child_process";
import {fileURLToPath} from "node:url";
import {randomUUID} from "node:crypto";
import pg from "pg";
import {signalWorkspaceEmbeddingDigestV1 as digest} from "@noisia/query-engine";
import type {LabelingDatabaseV1} from "../signal-mention-facets";
import {createMassLabelingStoreV1} from "../signal-mass-labeling";
import {processMassLabelingJevV1} from "../../../services/workers/src/workers/signal-mass-labeling-jev";

function store(database:LabelingDatabaseV1){
  return createMassLabelingStoreV1({database,
    async storeRaw(){throw Error("unexpected storage");},
    async storeJevPage(){throw Error("unexpected page");}});
}

async function submit(){
  const target=new URL(process.env.DATABASE_URL!);
  assert.equal(process.env.GITHUB_ACTIONS,"true");
  assert.equal(process.env.NOISIA_MFP_PG_CI,"true");
  assert.equal(target.host,"127.0.0.1:5432");
  assert.match(target.pathname,/^\/noisia_mfp_recovery_[a-f0-9]{32}$/);
  assert.ok(!target.search && !target.hash);
  const database=new pg.Pool({connectionString:target.href});
  const ledger=store(database);
  const owner=await ledger.claim(process.env.JEV_CRASH_RUN!);
  assert.ok(owner);
  const inputs=await ledger.inputs(owner);
  assert.ok(inputs.length>=2);
  const cap=Number(owner.cap_micro_usd);
  assert.ok(cap>0);
  const proposals=inputs.map(input=>({custom_id:randomUUID(),request_digest:digest(input),
    request:{synthetic:true},inputs:[input],reserved_micro_usd:cap}));
  const page=await ledger.reserve(owner,proposals);
  assert.equal(page.length,1);
  assert.equal(page[0]!.custom_id,proposals[0]!.custom_id);
  await assert.rejects(ledger.reserve(owner,proposals.slice(1)),/labeling_cap_exhausted/);
  await ledger.markSubmitting(owner,page);
  await ledger.dispatch!(owner,[page[0]!.id]);
  // An explicit rejection reuses the same reservation next page. Simulate
  // the lost acknowledgment of a journal commit as well as an old writer.
  const rejection=[{id:page[0]!.id,raw:null,attempts:0,throttled:5,rejected:true}];
  await ledger.checkpoint!(owner,rejection);
  await ledger.checkpoint!(owner,rejection);
  assert.equal(await ledger.finish(owner),"running");
  await ledger.release(owner);
  const successor=await ledger.claim(owner.id);
  assert.ok(successor);
  const retry=await ledger.calls(successor);
  assert.deepEqual(retry.map(c=>[c.id,c.status]),[[page[0]!.id,"reserved"]]);
  await ledger.markSubmitting(successor,retry);
  await ledger.dispatch!(successor,[page[0]!.id]);
  await assert.rejects(ledger.checkpoint!(owner,rejection),/labeling_raw_conflict/);
  // Mimic the irreversible transport boundary, then die before any response.
  await database.query("INSERT INTO synthetic_jev_sends VALUES($1)",[page[0]!.id]);
  process.kill(process.pid,"SIGKILL");
}
if(process.env.JEV_CRASH_RUN)submit().catch(error=>{console.error(error.code??error.message);process.exit(1);});

export async function assertJevCrash(database:LabelingDatabaseV1,run_id:string){
  const target=new URL(process.env.DATABASE_URL!);
  target.pathname="/"+(await database.query("SELECT current_database() name")).rows[0].name;
  await database.query("CREATE TABLE synthetic_jev_sends(id uuid PRIMARY KEY)");
  const child=fork(fileURLToPath(import.meta.url),[],{execArgv:["--import","tsx"],
    env:{...process.env,DATABASE_URL:target.href,JEV_CRASH_RUN:run_id}});
  await new Promise<void>((resolve,reject)=>{
    const timer=setTimeout(()=>{child.kill("SIGKILL");reject(Error("child did not terminate"));},60_000);
    child.once("error",err=>{clearTimeout(timer);reject(err);});
    child.once("exit",(_,signal)=>{clearTimeout(timer);if(signal==="SIGKILL")resolve();else reject(Error("child failed"));});
  });
  const ledger=store(database);
  assert.equal(await ledger.claim(run_id),null);
  await database.query("UPDATE signal_labeling_runs SET lease_until=now()-interval '1 second' WHERE id=$1",[run_id]);
  let repeated=0;
  const outcome=await processMassLabelingJevV1({run_id,store:ledger,provider:{
    async evaluate(){repeated++;throw Error("second send");}
  }});
  assert.equal(repeated,0);
  assert.equal(outcome.status,"failed");
  const {rows}=await database.query(`SELECT c.status,r.error_code,c.reserved_micro_usd=r.cap_micro_usd capped,
    EXISTS(SELECT 1 FROM synthetic_jev_sends s WHERE s.id=c.id) sent,
    EXISTS(SELECT 1 FROM signal_mass_labeling_call_roots cr WHERE cr.call_id=c.id) linked
    FROM signal_labeling_calls c JOIN signal_labeling_runs r ON r.id=c.run_id WHERE r.id=$1`,[run_id]);
  assert.deepEqual(rows,[{status:"unknown",error_code:"labeling_outcome_unknown",capped:true,sent:true,linked:true}]);
}
