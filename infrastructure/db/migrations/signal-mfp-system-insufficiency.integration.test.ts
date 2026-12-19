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

// The engine declares by itself a group it could not name, and only the engine can.
//
// The two answers have the shape of the receipts that stopped a real map: "mixed" with no name at first, and two
// half entries for that one group in the repair. Every text is invented.
//
// It runs three times. With the lost group and its neighbour in one batch: the neighbour keeps the topic the repair
// gave it. With the lost group alone in its batch while the neighbour's batch has been reserved and not sent: a call
// that is still pending for another batch does not hold the engine's decision back. And as a wave that was
// interrupted, both batches reserved together and only the lost one answered: the ledger refuses the repair until
// the neighbour is accounted for, which is why what is left of a wave goes out again as a wave before any repair.
for(const mode of ["together","alone","interrupted"] as const)test(mode==="alone"?"the engine decides for one batch while the call for another is still pending"
 :mode==="interrupted"?"after an interrupted wave the ledger takes the repair only once the other batch is accounted for"
 :"the engine's own insufficiency decision needs a worker's live lease and keeps the group that can be read",{
 skip:process.env.NOISIA_MFP_PG_CI!=="true",timeout:300_000,
},async()=>{
 const {openDatabase}=await import(new URL("../../../scripts/dev-corpus/guard.mjs",import.meta.url).href);
 const pool:Pool=await openDatabase(),raw=await pool.connect(),flag=process.env.NOISIA_MASS_LABELING_ENABLED;
 process.env.NOISIA_MASS_LABELING_ENABLED="true";
 await raw.query("BEGIN");let seq=0;const stack:string[]=[];
 const query=async(sql:string,args?:unknown[])=>{
  if(sql.startsWith("BEGIN")){const key=`system_insufficient_${++seq}`;stack.push(key);return raw.query(`SAVEPOINT ${key}`);}
  if(sql==="COMMIT")return raw.query(`RELEASE SAVEPOINT ${stack.pop()!}`);
  if(sql==="ROLLBACK"){const key=stack.pop()!;await raw.query(`ROLLBACK TO SAVEPOINT ${key}`);return raw.query(`RELEASE SAVEPOINT ${key}`);}
  return raw.query(sql,args);
 };
 const scoped=Object.assign(Object.create(raw),{query,release(){}}),database=Object.assign(Object.create(pool),{query,connect:async()=>scoped}) as Pool;
 const stop=new Error("synthetic system decision complete");let complete=false;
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
     const alone=mode!=="together",lot=alone?[clusters[0]!]:clusters;
     const originalBatch=buildSignalWorkspaceInterpretationBatchV1(firstPacket.context,lot,configuration);
     const reference=String(configuration.model)==="claude-opus-5"?clusters.find(cluster=>cluster.cluster_id!==selected)!.representatives[0]!.ref_id:"r1";
     const whole=(cluster:typeof clusters[number],name:string)=>({cluster_id:cluster.cluster_id,cluster_digest:cluster.cluster_digest,status:"coherent",name,
      definition:"Synthetic bounded group evidence.",inclusion:[{text:"Synthetic included condition",citations:[reference]}],exclusion:[],citations:[reference]});
     const empty=(cluster:typeof clusters[number])=>({cluster_id:cluster.cluster_id,cluster_digest:cluster.cluster_digest,status:"mixed",name:null as string|null,
      definition:null as string|null,inclusion:[],exclusion:[],citations:[] as string[]});
     const envelope=(interpretations:unknown[])=>JSON.stringify({type:"message",role:"assistant",model:configuration.model,stop_reason:"end_turn",
      usage:{input_tokens:100,output_tokens:50},content:[{type:"text",text:JSON.stringify({interpretations})}]});
     const originalRaw=envelope(lot.map(cluster=>cluster.cluster_id===selected?empty(cluster):whole(cluster,"Original coherent sibling")));
     const repairRaw=envelope(lot.flatMap<unknown>(cluster=>cluster.cluster_id!==selected?[whole(cluster,"Repaired coherent sibling")]
      :[{...empty(cluster),name:"Synthetic name with nothing under it",definition:"Synthetic definition with nothing under it."},{...empty(cluster),citations:[reference]}]));
     const reserve={...access,execution_token:lease.execution_token,configuration,budget_timezone:fixture.budget.timezone,daily_cap_micro_usd:30_000_000,unit_keys:lot.map(c=>c.cluster_id)};
     const neighbour=alone?buildSignalWorkspaceInterpretationBatchV1(firstPacket.context,[clusters[1]!],configuration):null;
     const wave=neighbour?[originalBatch.request_digest,neighbour.request_digest]:[];
     const paid=async(batch:typeof originalBatch,body:string,unit_keys=reserve.unit_keys)=>{
      const call=await money.reserveSignalWorkspaceEngineInterpretationV1({...reserve,unit_keys,idempotency_key:batch.batch_key,request_digest:batch.request_digest,reserved_micro_usd:batch.reserved_micro_usd,
       ...(batch.editorial_repair?{editorial_repair:batch.editorial_repair}:{wave})});
      const token={database,call_id:call.call_id,attempt_token:call.attempt_token};
      await money.markSignalWorkspaceEngineInterpretationSentV1({...token,execution_token:lease.execution_token,wave});
      await money.persistSignalWorkspaceEngineInterpretationResponseV1({...token,response:{storage_key:`workspace-engine/${access.workspace_id}/${lease.execution_id}/raw-${call.call_id}.json`,sha256:sha(body),size_bytes:Buffer.byteLength(body),http_status:200,provider_request_id:null}});
      await money.settleSignalWorkspaceEngineInterpretationV1({...token,usage:{input_tokens:100,output_tokens:50,cache_read_input_tokens:0,cache_creation_input_tokens:0}});return call;
     };
     // The neighbour's batch answered and kept, as a batch of its own.
     const keepNeighbour=async()=>{
      const entry=whole(clusters[1]!,"Repaired coherent sibling"),call=await paid(neighbour!,envelope([entry]),[brother]);
      const neighbourBody=JSON.stringify({contract_version:"workspace-engine-interpretation-result-v1",execution_id:lease.execution_id,context:neighbour!.context,clusters:neighbour!.clusters,
       interpretations:decodeSignalWorkspaceInterpretationProviderResultV1(neighbour!,{interpretations:[entry]})});
      const saved=await engine.checkpointSignalWorkspaceEngineInterpretationV1({database,lease,call_id:call.call_id,unit_keys:[brother],
       artifact:{artifact_key:"neighbour.json",artifact_type:"engine_proposals" as const,title:"Synthetic neighbour checkpoint",storage_key:`workspace-engine/${access.workspace_id}/${lease.execution_id}/neighbour.json`,
        sha256:sha(neighbourBody),size_bytes:Buffer.byteLength(neighbourBody),media_type:"application/json",metadata:{}}});
      return{artifact_id:saved.artifact_id,body:neighbourBody,interpreted_units:saved.interpreted_units};
     };
     const reserveNeighbour=()=>money.reserveSignalWorkspaceEngineInterpretationV1({...reserve,unit_keys:[brother],idempotency_key:neighbour!.batch_key,
      request_digest:neighbour!.request_digest,reserved_micro_usd:neighbour!.reserved_micro_usd,wave});
     if(mode==="interrupted"){
      // The wave as the worker reserves it: both batches before anything is sent.
      await money.reserveSignalWorkspaceEngineInterpretationV1({...reserve,idempotency_key:originalBatch.batch_key,request_digest:originalBatch.request_digest,
       reserved_micro_usd:originalBatch.reserved_micro_usd,wave});
      assert.equal((await reserveNeighbour()).state,"reserved");
     }
     const original=await paid(originalBatch,originalRaw);
     await recordSignalWorkspaceEngineInterpretationRecoveryReviewV1({database,lease,call_id:original.call_id,request_digest:originalBatch.request_digest,response_sha256:sha(originalRaw),
      unit_keys:reserve.unit_keys,outcome:"needs_repair",validator_version:"pilot30-v1"});
     const batch=buildSignalWorkspaceInterpretationRepairBatchV1(originalBatch,{source_call_id:original.call_id,source_response_sha256:sha(originalRaw),diagnostic:"output_invalid"});
     let kept:Awaited<ReturnType<typeof keepNeighbour>>|null=null;
     if(mode==="interrupted"){
      // The worker stopped here. The paid answer waits for its repair and the neighbour was never sent.
      await assert.rejects(money.reserveSignalWorkspaceEngineInterpretationV1({...reserve,idempotency_key:batch.batch_key,request_digest:batch.request_digest,
       reserved_micro_usd:batch.reserved_micro_usd,editorial_repair:batch.editorial_repair!}),/workspace_engine_interpretation_receipt_recovery_required/,
       "the repair alone, with the neighbour unaccounted for, is what stopped every Resume");
      kept=await keepNeighbour();
      assert.equal(kept.interpreted_units,2);
     }
     const repair=await paid(batch,repairRaw);
     const exception=await engine.quarantineSignalWorkspaceEngineInterpretationBatchV1({database,lease,original_call_id:original.call_id,repair_call_id:repair.call_id,
      original_request_digest:originalBatch.request_digest,repair_request_digest:batch.request_digest,original_response_sha256:sha(originalRaw),repair_response_sha256:sha(repairRaw),
      batch_digest:digest(originalBatch),unit_keys:reserve.unit_keys,validator_version:"pilot30-v1"});
     // The neighbour's batch reserved after the refused one, as its wave, and not sent yet.
     const waiting=mode==="alone"?await reserveNeighbour():null;
     const pending=async()=>(await query(`SELECT count(*)::int n FROM engine_cost_events WHERE catalog_execution_id=$1
       AND workspace_contract='workspace-engine-interpretation-v1' AND call_state IN('reserved','in_flight','response_persisted','outcome_unknown')`,[lease.execution_id])).rows[0]!.n;
     assert.equal(await pending(),mode==="alone"?1:0);
     const table="signal_workspace_interpretation_insufficiency_decisions";
     const run=(await query(`SELECT actor_user_id,input_digest,result_summary#>>'{fit_checkpoint,checkpoint_digest}' fit FROM signal_topic_catalog_executions WHERE id=$1`,[lease.execution_id])).rows[0]!;
     const ledger=async()=>(await query("SELECT jsonb_agg(to_jsonb(receipt) ORDER BY receipt.id) body FROM engine_cost_events receipt WHERE catalog_execution_id=$1",[lease.execution_id])).rows[0]!.body;
     const beforeLedger=await ledger();
     const insert=(provenance:string,reason:string)=>query(`INSERT INTO ${table}(id,workspace_id,execution_id,exception_id,unit_key,original_call_id,repair_call_id,
       original_response_sha256,repair_response_sha256,input_digest,fit_checkpoint_digest,reason,provenance,created_by_user_id)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,[randomUUID(),access.workspace_id,lease.execution_id,exception.exception_id,selected,original.call_id,repair.call_id,
      sha(originalRaw),sha(repairRaw),run.input_digest,run.fit,reason,provenance,run.actor_user_id]);
     const refused=async(name:string,work:()=>Promise<unknown>,pattern:RegExp)=>{
      await query(`SAVEPOINT ${name}`);
      await assert.rejects(work(),pattern,name);
      await query(`ROLLBACK TO SAVEPOINT ${name}`);await query(`RELEASE SAVEPOINT ${name}`);
     };
     const decide=(change:Record<string,unknown>={})=>recordSignalWorkspaceEngineSystemInsufficiencyDecisionV1({database,lease,exception_id:exception.exception_id,
      batch,original_response:originalRaw,repair_response:repairRaw,...change});

     // No session of a person reaches the table: it is closed to them, whatever the row says.
     assert.equal((await query(`SELECT count(*)::int n FROM information_schema.role_table_grants
       WHERE table_schema='public' AND table_name=$1 AND grantee IN('PUBLIC','anon','authenticated')`,[table])).rows[0]!.n,0);
     assert.equal((await query("SELECT relrowsecurity FROM pg_class WHERE oid=$1::regclass",[`public.${table}`])).rows[0]!.relrowsecurity,true);
     if((await query("SELECT 1 FROM pg_roles WHERE rolname='authenticated'")).rows.length)
      await refused("session_of_a_person",async()=>{await query("SET LOCAL ROLE authenticated");await insert("system","repair_invalid");},/permission denied/);
     // The engine's wider reason is the engine's alone, and a person still decides only on a run that has stopped.
     await refused("reason_of_the_engine_by_a_person",()=>insert("operator","repair_invalid"),/insufficiency_decision/);
     await refused("unknown_provenance",()=>insert("worker","repair_invalid"),/insufficiency_decision/);
     await refused("person_on_a_running_run",()=>insert("operator","missing_general_citations"),/workspace_engine_insufficiency_decision_invalid/);
     // The reason that says no group was lost is the engine's too, and no other word is a reason.
     await refused("envelope_reason_by_a_person",()=>insert("operator","envelope_invalid"),/insufficiency_decision/);
     await refused("unknown_reason",()=>insert("system","another_reason"),/workspace_insufficiency_decision_reason/);
     await query("SAVEPOINT envelope_reason_by_the_engine");
     await insert("system","envelope_invalid");
     assert.deepEqual((await query(`SELECT reason,provenance FROM ${table} WHERE execution_id=$1`,[lease.execution_id])).rows,[{reason:"envelope_invalid",provenance:"system"}]);
     await query("ROLLBACK TO SAVEPOINT envelope_reason_by_the_engine");await query("RELEASE SAVEPOINT envelope_reason_by_the_engine");
     // The engine decides only while a worker holds the run. A lease that has run out is no lease.
     await refused("lease_run_out",async()=>{
      await query("UPDATE signal_topic_catalog_executions SET execution_expires_at=clock_timestamp()-interval '1 minute' WHERE id=$1",[lease.execution_id]);
      await insert("system","repair_invalid");},/workspace_engine_insufficiency_decision_invalid/);
     await query("SAVEPOINT stopped_run");
     await engine.failSignalWorkspaceEngineV1({database,lease,error_code:"workspace_engine_interpretation_output_invalid"});
     await assert.rejects(decide(),/workspace_engine_lease_conflict/,"a stopped run has no worker to decide for it");
     await query("SAVEPOINT stopped_run_row");
     await assert.rejects(insert("system","repair_invalid"),/workspace_engine_insufficiency_decision_invalid/,"nor does the table take the engine's row for it");
     await query("ROLLBACK TO SAVEPOINT stopped_run_row");await query("RELEASE SAVEPOINT stopped_run_row");
     await query("ROLLBACK TO SAVEPOINT stopped_run");await query("RELEASE SAVEPOINT stopped_run");
     assert.equal((await query(`SELECT count(*)::int n FROM ${table} WHERE execution_id=$1`,[lease.execution_id])).rows[0]!.n,0);

     // The worker, under its lease: the decision is the engine's, in the name of who asked for the analysis.
     await assert.rejects(decide({repair_response:repairRaw+" "}),/insufficiency_decision_invalid/);
     await assert.rejects(decide({lease:{...lease,execution_token:randomUUID()}}),/workspace_engine_lease_conflict/);
     const decision=await decide();
     assert.equal(await pending(),mode==="alone"?1:0,"the other batch's call was still pending when the engine decided");
     assert.equal(decision.provenance,"system");assert.equal(decision.reason,"repair_invalid");assert.equal(decision.unit_key,selected);
     assert.equal(decision.created_by_user_id,run.actor_user_id);assert.equal(decision.replayed,false);
     const again=await decide();
     assert.equal(again.decision_id,decision.decision_id);assert.equal(again.replayed,true);
     assert.equal((await query(`SELECT count(*)::int n FROM ${table} WHERE exception_id=$1`,[exception.exception_id])).rows[0]!.n,1);
     await refused("append_only",()=>query(`UPDATE ${table} SET provenance='operator' WHERE id=$1`,[decision.decision_id]),/append-only/);
     const stored=await readSignalWorkspaceEngineInsufficiencyDecisionsV1({database,lease});
     assert.equal(stored.length,1);assert.equal(stored[0]!.provenance,"system");

     // The group that could not be named has no topic; its neighbour keeps the one the repair gave it.
     const interpretations=recoverSignalWorkspaceInterpretationDecisionV1({batch,original_response:originalRaw,repair_response:repairRaw,unit_key:decision.unit_key,reason:decision.reason});
     assert.equal(interpretations.find(item=>item.cluster_id===selected)!.status,"insufficient");
     if(!alone)assert.equal(interpretations.find(item=>item.cluster_id===brother)!.name,"Repaired coherent sibling");
     const packet={contract_version:"workspace-engine-interpretation-result-v1",execution_id:lease.execution_id,context:batch.context,clusters:batch.clusters,editorial_repair:batch.editorial_repair,
      interpretations,operator_insufficiency:{contract_version:"workspace-interpretation-operator-insufficiency-v1",decision_id:decision.decision_id,original_response:originalRaw,repair_response:repairRaw}};
     const checkpointArgs=(body:string,key:string)=>({database,lease,call_id:repair.call_id,unit_keys:reserve.unit_keys,insufficiency_decision_id:decision.decision_id,insufficiency_packet:body,
      artifact:{artifact_key:key,artifact_type:"engine_proposals" as const,title:"Synthetic system decision checkpoint",storage_key:`workspace-engine/${access.workspace_id}/${lease.execution_id}/${key}`,
       sha256:sha(body),size_bytes:Buffer.byteLength(body),media_type:"application/json",metadata:{}}});
     const tampered=JSON.stringify({...packet,interpretations:interpretations.map(item=>item.cluster_id===selected?{...item,status:"coherent",name:"Altered name",definition:"Altered definition."}:item)});
     await assert.rejects(engine.checkpointSignalWorkspaceEngineInterpretationV1(checkpointArgs(tampered,"bad-system.json")),/insufficiency.*invalid/);
     const body=JSON.stringify(packet),checkpoint=await engine.checkpointSignalWorkspaceEngineInterpretationV1(checkpointArgs(body,"system-recovery.json"));
     assert.equal(checkpoint.interpreted_units,mode==="alone"?2:3);
     assert.equal((await engine.readSignalWorkspaceEngineInterpretationExceptionsV1({database,lease})).length,0,"the batch no longer stands apart");
     assert.equal((await engine.readSignalWorkspaceEngineInterpretationCheckpointsV1({database,lease})).items.find(item=>item.artifact_id===checkpoint.artifact_id)!.insufficiency_decision_id,decision.decision_id);
     // Nothing was asked of the provider again: the two answers already paid for are all the decision used.
     assert.deepEqual(await ledger(),beforeLedger);
     const sources=[first,{artifact_id:checkpoint.artifact_id,body}];
     if(kept)sources.push(kept);
     if(waiting){
      // The neighbour's batch goes on as if nothing had happened beside it.
      kept=await keepNeighbour();
      assert.equal(kept.interpreted_units,3);
      sources.push(kept);
     }
     const materialized=await materializeSignalWorkspaceEngineTopicsV1({database,lease,proposals:(async function*(){yield* sources;})()});
     assert.equal(materialized.topic_count,3);
     assert.equal(materialized.mapping.find(item=>item.unit_key===selected)!.status,"insufficient");
     assert.equal(materialized.mapping.find(item=>item.unit_key===brother)!.status,"coherent");
     // The run ends saying how much of the map was left without a topic: one group in three here, over the quarter
     // that asks for a look before the map is taken as good.
     const materializedRaw=JSON.stringify(materialized);
     const materialization=await engine.persistSignalWorkspaceEngineArtifactV1({database,lease,artifact:{artifact_key:"materialization.json",artifact_type:"engine_proposals",title:"Synthetic complete materialization",
      storage_key:`workspace-engine/${access.workspace_id}/${lease.execution_id}/materialization.json`,sha256:sha(materializedRaw),size_bytes:Buffer.byteLength(materializedRaw),media_type:"application/json",metadata:{
       contract_version:"workspace-topic-materialization-v1",execution_id:lease.execution_id,interpretation_units_digest:signalWorkspaceInterpretationUniverseDigestV1(groupKeys),
       output_catalog_profile_id:materialized.output_catalog_profile_id,output_catalog_revision:materialized.output_catalog_revision,topic_count:materialized.topic_count,mapping_digest:materialized.mapping_digest}}});
     // The count the worker reports is read from what the materializer returned: one entry for each group of the run.
     const share={units:materialized.mapping.length,insufficient:engine.signalWorkspaceInsufficientUnitsV1(materialized.mapping)};
     assert.deepEqual(share,{units:3,insufficient:1});
     assert.deepEqual(materialized.mapping.map(item=>item.unit_key).sort(),[...groupKeys].sort());
     await assert.rejects(engine.completeSignalWorkspaceEngineAnalysisV1({database,lease,materialization_artifact_id:materialization.artifact_id,
      interpretation_share:{units:4,insufficient:1}}),/workspace_engine_materialization_invalid/,"a count that is not this run's is refused");
     await engine.completeSignalWorkspaceEngineAnalysisV1({database,lease,materialization_artifact_id:materialization.artifact_id,interpretation_share:share});
     const ended=(await query("SELECT status,result_summary->'interpretation_insufficiency' share FROM signal_topic_catalog_executions WHERE id=$1",[lease.execution_id])).rows[0]!;
     assert.equal(ended.status,"ready");
     assert.deepEqual(ended.share,{units:3,insufficient:1,engine_decisions:1,review_required:true});
     complete=true;throw stop;
    }}}),error=>{if(error!==stop)console.error(error);return error===stop;});
  assert.ok(complete);
 }finally{await raw.query("ROLLBACK");raw.release();await pool.end();if(flag===undefined)delete process.env.NOISIA_MASS_LABELING_ENABLED;else process.env.NOISIA_MASS_LABELING_ENABLED=flag;}
});
