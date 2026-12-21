import assert from "node:assert/strict";
import {createHash,randomUUID} from "node:crypto";
import test from "node:test";
import type {Pool} from "pg";
import {buildSignalWorkspaceInterpretationBatchV1,buildSignalWorkspaceInterpretationRepairBatchV1,
 signalWorkspaceEmbeddingDigestV1 as digest,signalWorkspaceInterpretationUniverseDigestV1,decodeSignalWorkspaceInterpretationProviderResultV1,signalWorkspaceInterpretationReferenceIdV1,recoverSignalWorkspaceInterpretationDecisionV1,
 SIGNAL_WORKSPACE_MASS_LABELING_EDITORIAL_CONFIGURATION_V1 as configuration} from "@noisia/query-engine";
import {seedSignalTopicEditorialRenewalSourceV1,createSignalTopicEditorialRenewalSyntheticSavesV1} from "./signal-topic-editorial-renewal.synthetic.fixture";
import * as engine from "../signal-workspace-engine";
import * as money from "../signal-workspace-engine-interpretation";
import {recordSignalWorkspaceEngineInterpretationRecoveryReviewV1} from "../signal-workspace-engine-recovery";
import {recordSignalWorkspaceEngineSystemInsufficiencyDecisionV1,readSignalWorkspaceEngineInsufficiencyDecisionsV1} from "../signal-workspace-engine-insufficiency";
import {materializeSignalWorkspaceEngineTopicsV1} from "../signal-topic-catalog";
const sha=(text:string)=>`sha256:${createHash("sha256").update(text).digest("hex")}`;

// What a run leaves when it is stopped in the middle of a wave, and what the ledger asks of the next pass.
//
// Two batches of one group each, A and B, travel as one wave. A request that ended at the provider without an answer
// is "terminal": it is accounted for by its successor, which travels in the same wave. The ledger lets the wave be
// put together (a successor of this wave may be reserved while the other terminal members still wait for theirs), and
// it never lets a request leave, or a new one be reserved, past a terminal member that has no successor.
for(const mode of ["terminal_and_new","terminal_blocks_send","two_terminals"] as const)test(
 mode==="terminal_and_new"?"a request left without an answer holds back a new one only until its successor is reserved"
 :mode==="terminal_blocks_send"?"a request left without an answer and without a successor still stops a send of its wave"
 :"two requests left without an answer do not wait for each other's successor",{
 skip:process.env.NOISIA_MFP_PG_CI!=="true",timeout:300_000,
},async()=>{
 const {openDatabase}=await import(new URL("../../../scripts/dev-corpus/guard.mjs",import.meta.url).href);
 const pool:Pool=await openDatabase(),raw=await pool.connect(),flag=process.env.NOISIA_MASS_LABELING_ENABLED;
 process.env.NOISIA_MASS_LABELING_ENABLED="true";
 await raw.query("BEGIN");let seq=0;const stack:string[]=[];
 const query=async(sql:string,args?:unknown[])=>{
  if(sql.startsWith("BEGIN")){const key=`interrupted_wave_${++seq}`;stack.push(key);return raw.query(`SAVEPOINT ${key}`);}
  if(sql==="COMMIT")return raw.query(`RELEASE SAVEPOINT ${stack.pop()!}`);
  if(sql==="ROLLBACK"){const key=stack.pop()!;await raw.query(`ROLLBACK TO SAVEPOINT ${key}`);return raw.query(`RELEASE SAVEPOINT ${key}`);}
  return raw.query(sql,args);
 };
 const scoped=Object.assign(Object.create(raw),{query,release(){}}),database=Object.assign(Object.create(pool),{query,connect:async()=>scoped}) as Pool;
 const stop=new Error("synthetic interrupted wave complete");let complete=false;
 try{
  await assert.rejects(seedSignalTopicEditorialRenewalSourceV1({database,scoped,query,cleanup:async()=>{},
   saves:createSignalTopicEditorialRenewalSyntheticSavesV1(undefined,{brand_name:"Synthetic fixture"}),numeric_daily_cap_micro_usd:10_000_000,
   projection:{split_guided_groups:3,interpretation_configuration:configuration,engine_config:{profile_version:"workspace-bertopic-mass-labeling-v1",fixture:true},
    onCheckpoint:async fixture=>{
     if(fixture.proposals.length!==1)return;
     let lease=fixture.lease;const access={...fixture.access,execution_id:lease.execution_id};
     const first=fixture.proposals[0]!,firstPacket=JSON.parse(first.body);
     const rows=(await engine.readSignalWorkspaceEngineChunksV1({database,lease,after:null,limit:128})).items;
     const assignments=[...fixture.bodies].find(([key])=>key.endsWith("/assignments.guided.jsonl"))![1].trim().split("\n").map(line=>JSON.parse(line));
     const groupKeys=[...new Set(assignments.map(row=>`guided:${row.stable_cluster_id}`))].sort();
     const clusterDigests:Record<string,string>={};
     const clusters=groupKeys.filter(key=>key!==firstPacket.clusters[0].cluster_id).map(key=>{
      const assigned=assignments.filter(row=>`guided:${row.stable_cluster_id}`===key);
      const item=assigned[0],chunk=rows.find(row=>row.root_id===item.root_id&&row.chunk_index===item.chunk_index)!;
      const identity={root_id:chunk.root_id,chunk_index:chunk.chunk_index,start:chunk.start,end:chunk.end,chunk_sha256:chunk.chunk_sha256};
      const cluster_digest=sha(assigned.map(row=>JSON.stringify({ordinal:row.ordinal,root_id:row.root_id,chunk_index:row.chunk_index,start:row.start,end:row.end,chunk_sha256:row.chunk_sha256})+"\n").join(""));
      clusterDigests[key]=cluster_digest;
      return{cluster_id:key,lane:"guided" as const,cluster_digest,root_count:1,chunk_count:1,terms:["synthetic conversation"],representatives:[{...identity,
       ref_id:signalWorkspaceInterpretationReferenceIdV1(identity),text:chunk.text,strength:0.8,selection_reason:"high_affiliation" as const}]};
     });
     clusterDigests[firstPacket.clusters[0].cluster_id]=firstPacket.clusters[0].cluster_digest;
     const selected=clusters[0]!.cluster_id,brother=clusters[1]!.cluster_id;
     const lot=[clusters[0]!];
     const originalBatch=buildSignalWorkspaceInterpretationBatchV1(firstPacket.context,lot,configuration);
     const reserve={...access,execution_token:lease.execution_token,configuration,budget_timezone:fixture.budget.timezone,daily_cap_micro_usd:30_000_000,unit_keys:lot.map(c=>c.cluster_id)};
     const other=buildSignalWorkspaceInterpretationBatchV1(firstPacket.context,[clusters[1]!],configuration);
     const wave=[originalBatch.request_digest,other.request_digest];
     const request=(batch:typeof originalBatch,unit:string,token:string)=>({...reserve,execution_token:token,unit_keys:[unit],idempotency_key:batch.batch_key,
      request_digest:batch.request_digest,reserved_micro_usd:batch.reserved_micro_usd,wave});
     const state=async(callId:string)=>(await query("SELECT call_state FROM engine_cost_events WHERE id=$1",[callId])).rows[0]!.call_state;
     // The wave as the worker reserves it, before anything is sent.
     const a=await money.reserveSignalWorkspaceEngineInterpretationV1(request(originalBatch,selected,lease.execution_token));
     const b=mode==="terminal_and_new"?null:await money.reserveSignalWorkspaceEngineInterpretationV1(request(other,brother,lease.execution_token));
     // The worker stops with a request in the air. An operator later confirms that it ended at the provider without an answer.
     const ended=mode==="two_terminals"?[a,b!]:[a];
     // As in a wave: the requests leave together, and then the worker is gone with all of them in the air.
     for(const call of ended)await money.markSignalWorkspaceEngineInterpretationSentV1({database,call_id:call.call_id,attempt_token:call.attempt_token,execution_token:lease.execution_token,wave});
     for(const call of ended)await money.failSignalWorkspaceEngineInterpretationV1({database,call_id:call.call_id,attempt_token:call.attempt_token,
       outcome:"outcome_unknown",error_code:"workspace_engine_interpretation_timeout_outcome_unknown"});
     await engine.failSignalWorkspaceEngineV1({database,lease,error_code:"workspace_engine_interpretation_timeout_outcome_unknown"});
     for(const call of ended){
      const sentAt=new Date((await query("SELECT sent_at FROM engine_cost_events WHERE id=$1",[call.call_id])).rows[0]!.sent_at).toISOString();
      const confirmed=await money.reconcileSignalWorkspaceEngineTerminalV1({database,workspace_id:access.workspace_id,execution_id:lease.execution_id,call_id:call.call_id,
       attempt_token:call.attempt_token,expected_request_digest:call.request_digest,verifier_user_id:access.actor_user_id,
       terminal:{source:"anthropic_console",provider_request_id:`req_${randomUUID().replaceAll("-","")}`,provider_model:configuration.model,started_at:sentAt,ended_at:sentAt,
        http_status:499,reason:"client_disconnected",usage:{input_tokens:29,output_tokens:44,cache_read_input_tokens:0,cache_creation_input_tokens:0},
        evidence:{storage_key:`workspace-engine/${access.workspace_id}/${lease.execution_id}/console-observation-${call.call_id}.parts.json`,sha256:sha(`synthetic observation ${call.call_id}`),size_bytes:200}}});
      assert.equal(confirmed.state,"terminal_confirmed");
     }
     if(b&&mode==="terminal_blocks_send")assert.equal(await state(b.call_id),"reserved");
     // Resume: the run is taken again, under a new lease.
     await engine.retrySignalWorkspaceEngineV1({...access,idempotency_key:randomUUID()});
     lease=(await engine.claimSignalWorkspaceEngineV1({database,execution_id:lease.execution_id,worker_job_id:`synthetic-interrupted-${mode}`}))!;assert.ok(lease);
     const token=lease.execution_token;
     const successorOf=(call:typeof a,batch:typeof originalBatch,unit:string)=>money.reserveSignalWorkspaceEngineInterpretationV1({...request(batch,unit,token),
      idempotency_key:`${batch.batch_key}:retry:${call.call_id}`,retry_of_call_id:call.call_id});
     const send=(call:{call_id:string;attempt_token:string})=>money.markSignalWorkspaceEngineInterpretationSentV1({database,call_id:call.call_id,attempt_token:call.attempt_token,execution_token:token,wave});
     // An answer comes back and is settled: the call is no longer in the air.
     const answered=async(call:{call_id:string;attempt_token:string})=>{
      const body=`synthetic answer ${call.call_id}`,at={database,call_id:call.call_id,attempt_token:call.attempt_token};
      await money.persistSignalWorkspaceEngineInterpretationResponseV1({...at,response:{storage_key:`workspace-engine/${access.workspace_id}/${lease.execution_id}/raw-${call.call_id}.json`,
       sha256:sha(body),size_bytes:Buffer.byteLength(body),http_status:200,provider_request_id:null}});
      await money.settleSignalWorkspaceEngineInterpretationV1({...at,usage:{input_tokens:100,output_tokens:50,cache_read_input_tokens:0,cache_creation_input_tokens:0}});
     };
     if(mode==="terminal_and_new"){
      // The batch that was never asked is refused while the terminal member of its wave has no successor.
      await assert.rejects(money.reserveSignalWorkspaceEngineInterpretationV1(request(other,brother,token)),/workspace_engine_interpretation_receipt_recovery_required/);
      const next=await successorOf(a,originalBatch,selected);
      assert.notEqual(next.call_id,a.call_id);assert.equal(next.retry_of_call_id,a.call_id);assert.equal(next.state,"reserved");
      // A second pass that asks for the same successor gets the one that is there.
      assert.equal((await successorOf(a,originalBatch,selected)).call_id,next.call_id);
      assert.equal((await query("SELECT count(*)::int n FROM engine_cost_events WHERE retry_of_call_id=$1",[a.call_id])).rows[0]!.n,1);
      // With the successor reserved the new batch is taken. The successor leaves first, with nothing else in the
      // air, which is the only way the database lets a successor leave; the new batch follows.
      const fresh=await money.reserveSignalWorkspaceEngineInterpretationV1(request(other,brother,token));
      assert.equal(fresh.state,"reserved");
      assert.equal((await send(next)).send_authorized,true);assert.equal((await send(fresh)).send_authorized,true);
     }
     if(mode==="terminal_blocks_send"){
      // The member that was reserved and never sent may not leave past the terminal one, wave or no wave.
      await assert.rejects(send(b!),/workspace_engine_interpretation_receipt_recovery_required/);
      assert.equal(await state(b!.call_id),"reserved");
      const next=await successorOf(a,originalBatch,selected);
      assert.equal((await send(next)).send_authorized,true);assert.equal((await send(b!)).send_authorized,true);
     }
     if(mode==="two_terminals"){
      // Each successor is reserved while the other terminal member still waits for its own.
      const nextA=await successorOf(a,originalBatch,selected);
      // Until the second successor is there, nothing of the wave leaves.
      await assert.rejects(send(nextA),/workspace_engine_interpretation_receipt_recovery_required/);
      const nextB=await successorOf(b!,other,brother);
      assert.equal(nextA.state,"reserved");assert.equal(nextB.state,"reserved");
      assert.equal((await send(nextA)).send_authorized,true);
      // A successor leaves only with nothing else in the air: the second waits for the first one's answer. That
      // rule is the database's own, and it is why the worker sends successors one by one before the rest.
      await assert.rejects(send(nextB),/no unresolved calls/);
      await answered(nextA);
      assert.equal((await send(nextB)).send_authorized,true);
     }
     complete=true;throw stop;
    }}}),error=>{if(error!==stop)console.error(error);return error===stop;});
  assert.ok(complete);
 }finally{await raw.query("ROLLBACK");raw.release();await pool.end();if(flag===undefined)delete process.env.NOISIA_MASS_LABELING_ENABLED;else process.env.NOISIA_MASS_LABELING_ENABLED=flag;}
});
