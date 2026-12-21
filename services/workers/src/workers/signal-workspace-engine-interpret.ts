import {assertMassLabelingEditorialPopulationV1} from "./signal-workspace-engine-evidence";
import { consolidateMassLabelingGroupsV1 } from "./signal-mass-labeling-consolidation";
import { createHash, randomUUID } from "node:crypto";
import { readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  readSignalWorkspaceEngineInterpretationContextV1, checkpointSignalWorkspaceEngineFitV1,
  reserveSignalWorkspaceEngineInterpretationV1, markSignalWorkspaceEngineInterpretationSentV1,
  persistSignalWorkspaceEngineInterpretationResponseV1, settleSignalWorkspaceEngineInterpretationV1,
  failSignalWorkspaceEngineInterpretationV1, checkpointSignalWorkspaceEngineInterpretationV1,
  readSignalWorkspaceEngineInterpretationCheckpointsV1, readSignalWorkspaceEngineInterpretationRecoveryRequestDigestsV1,
  readSignalWorkspaceEngineInterpretationExceptionsV1, quarantineSignalWorkspaceEngineInterpretationBatchV1,
  materializeSignalWorkspaceEngineTopicsV1, persistSignalWorkspaceEngineArtifactV1, completeSignalWorkspaceEngineAnalysisV1,
  completeSignalWorkspaceEngineAnalysisWithExceptionsV1,
  readSignalWorkspaceEngineInterpretationRecoveryCallsV1, registerSignalWorkspaceEngineInterpretationUnitsV1,
  recordSignalWorkspaceEngineInterpretationRecoveryReviewV1, pauseSignalWorkspaceEngineInterpretationRecoveryV1,
  readSignalWorkspaceEngineInsufficiencyDecisionsV1, recordSignalWorkspaceEngineSystemInsufficiencyDecisionV1,
  SIGNAL_WORKSPACE_INTERPRETATION_REVIEW_SHARE_V1, signalWorkspaceInsufficientUnitsV1,
  type SignalWorkspaceEngineInterpretationCallV1,
  type SignalWorkspaceEngineDatabaseV1, type SignalWorkspaceEngineLeaseV1, type SignalWorkspaceEngineFitArgsV1,
} from "@noisia/db";
import { batchSignalWorkspaceInterpretationV1, signalWorkspaceInterpretationUniverseDigestV1,
  signalWorkspaceEmbeddingDigestV1, buildSignalWorkspaceInterpretationRepairBatchV1, buildSignalWorkspaceInterpretationBatchV1,
  parseSignalWorkspaceInterpretationConfigurationV1,
  validateSignalWorkspaceInterpretationResultV1, parseSignalWorkspaceInterpretationEditorialRepairV1,
  SignalWorkspaceInterpretationErrorV1, recoverSignalWorkspaceInterpretationDecisionV1,
  type SignalWorkspaceInterpretationBatchV1, type SignalWorkspaceInterpretationClusterV1 } from "@noisia/query-engine";
import { sendWorkspaceInterpretationV1, recoverWorkspaceInterpretationExactDuplicateReceiptV1 } from "../providers/workspace-interpretation";
import { executeWorkspaceInterpretationBatchV1 } from "./signal-workspace-interpretation-batch";
import type { WorkspaceEngineStorageV1 } from "./signal-workspace-engine-storage";

type OperatorInsufficiencyPacketV1 = {
  contract_version: "workspace-interpretation-operator-insufficiency-v1";
  decision_id: string; original_response: string; repair_response: string;
};
function isOperatorInsufficiencyPacketV1(value: unknown): value is OperatorInsufficiencyPacketV1 {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const packet = value as Record<string, unknown>;
  return Object.keys(packet).length === 4
    && packet.contract_version === "workspace-interpretation-operator-insufficiency-v1"
    && typeof packet.decision_id === "string" && typeof packet.original_response === "string"
    && typeof packet.repair_response === "string";
}

const stores = {
  context: readSignalWorkspaceEngineInterpretationContextV1, fit: checkpointSignalWorkspaceEngineFitV1,
  reserve: reserveSignalWorkspaceEngineInterpretationV1, sent: markSignalWorkspaceEngineInterpretationSentV1,
  response: persistSignalWorkspaceEngineInterpretationResponseV1, settle: settleSignalWorkspaceEngineInterpretationV1,
  fail: failSignalWorkspaceEngineInterpretationV1, checkpoint: checkpointSignalWorkspaceEngineInterpretationV1,
  checkpoints: readSignalWorkspaceEngineInterpretationCheckpointsV1,
  recoverable: readSignalWorkspaceEngineInterpretationRecoveryRequestDigestsV1,
  exceptions: readSignalWorkspaceEngineInterpretationExceptionsV1,
  quarantine: quarantineSignalWorkspaceEngineInterpretationBatchV1,
  materialize: materializeSignalWorkspaceEngineTopicsV1, persist: persistSignalWorkspaceEngineArtifactV1,
  complete: completeSignalWorkspaceEngineAnalysisV1, completePartial: completeSignalWorkspaceEngineAnalysisWithExceptionsV1,
  recoveryCalls: readSignalWorkspaceEngineInterpretationRecoveryCallsV1,
  registerUnits: registerSignalWorkspaceEngineInterpretationUnitsV1,
  recoveryReview: recordSignalWorkspaceEngineInterpretationRecoveryReviewV1,
  pauseRecovery: pauseSignalWorkspaceEngineInterpretationRecoveryV1,
  insufficiencyDecisions: readSignalWorkspaceEngineInsufficiencyDecisionsV1,
  systemInsufficiency: recordSignalWorkspaceEngineSystemInsufficiencyDecisionV1,
};
const sha = (bytes: Uint8Array | string) => `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
const fail = (code: string): never => { throw new Error(code); };
function* recoverableSignalWorkspaceInterpretationBatchesV1(
  context:Parameters<typeof batchSignalWorkspaceInterpretationV1>[0],values:Iterable<SignalWorkspaceInterpretationClusterV1>,
  configuration:Parameters<typeof batchSignalWorkspaceInterpretationV1>[2],
):Generator<SignalWorkspaceInterpretationBatchV1>{
  let pending:SignalWorkspaceInterpretationClusterV1[]=[];
  for(const value of values){
    if(pending.length){
      try{buildSignalWorkspaceInterpretationBatchV1(context,[...pending,value],configuration);}
      catch(error){
        if(!(error instanceof SignalWorkspaceInterpretationErrorV1)
          ||!['workspace_engine_interpretation_batch_capacity_exceeded','workspace_engine_interpretation_batch_invalid'].includes(error.code))throw error;
        yield buildSignalWorkspaceInterpretationBatchV1(context,pending,configuration);pending=[];
      }
    }
    if(!pending.length){
      try{buildSignalWorkspaceInterpretationBatchV1(context,[value],configuration);}
      catch(error){
        if(error instanceof SignalWorkspaceInterpretationErrorV1
          &&error.code==='workspace_engine_interpretation_batch_capacity_exceeded')continue;
        throw error;
      }
    }
    pending.push(value);
  }
  if(pending.length)yield buildSignalWorkspaceInterpretationBatchV1(context,pending,configuration);
}

// Drain every started task before releasing the lease or deleting its files.
export async function runInterpretationWavesV1<T>(plan: readonly T[], width: number,
  process: (item:T, wave:readonly T[])=>Promise<unknown>, afterWave:()=>Promise<void>,
  prepare?:(wave:readonly T[])=>Promise<void>) {
  if(!Number.isInteger(width)||width<1||width>8)throw new RangeError("invalid wave size");
  for(let offset=0;offset<plan.length;offset+=width){
    const wave=plan.slice(offset,offset+width);
    await prepare?.(wave);
    const results=await Promise.allSettled(wave.map(item=>process(item,wave)));
    for(const result of results)if(result.status==="rejected")throw result.reason;
    await afterWave();
  }
}

/** Continue the same leased execution. Durable responses are consumed again on
 * recovery. A successor requires the store's unsent or verified-terminal authority. */
export async function interpretWorkspaceEngineV1(args: {
  database: SignalWorkspaceEngineDatabaseV1; lease: SignalWorkspaceEngineLeaseV1;
  fit: Omit<SignalWorkspaceEngineFitArgsV1, "database" | "lease">;
  clusters: SignalWorkspaceInterpretationClusterV1[]; directory: string; storage: WorkspaceEngineStorageV1;
  heartbeat: (phase: "interpreting" | "materializing") => Promise<void>;
  stores?: Omit<typeof stores, "recoveryCalls" | "registerUnits" | "recoveryReview" | "pauseRecovery" | "insufficiencyDecisions" | "systemInsufficiency">
    & Partial<Pick<typeof stores, "recoveryCalls" | "registerUnits" | "recoveryReview" | "pauseRecovery" | "insufficiencyDecisions" | "systemInsufficiency">>; send?: typeof sendWorkspaceInterpretationV1;
  recovery_only?:boolean; api_key?: string; provider_enabled?: boolean; authorization_expires_at?: string;
}) {
  const store = args.stores ?? stores, { database, lease, storage } = args;
  const config = lease.effective_interpretation_config ?? lease.snapshot.interpretation_config
    ?? fail("workspace_engine_interpretation_not_requested");
  const configuration = parseSignalWorkspaceInterpretationConfigurationV1(config.call_configuration);
  if(["workspace-bertopic-mass-labeling-v1","workspace-bertopic-mass-labeling-v2","workspace-bertopic-mass-labeling-v3"].includes(String(lease.snapshot.engine_config.profile_version)))
    assertMassLabelingEditorialPopulationV1(args.clusters);
  const universe = signalWorkspaceInterpretationUniverseDigestV1(args.clusters.map(item => item.cluster_id));
  await store.fit({ database, lease, ...args.fit, interpretation_manifest: { unit_count: args.clusters.length, unit_digest: universe } });
  await args.heartbeat("interpreting");
  const context = await store.context({ database, lease });
  let wave:string[]=[];
  const reserved=new Map<string,Promise<SignalWorkspaceEngineInterpretationCallV1>>();
  const dispatchStores={...store,
    reserve:(input:Parameters<typeof store.reserve>[0])=>
      (!input.retry_of_call_id && reserved.get(input.request_digest)) || store.reserve({...input,wave}),
    sent:(input:Parameters<typeof store.sent>[0])=>store.sent({...input,wave})};
  const executeBatch=(batch:SignalWorkspaceInterpretationBatchV1,recoveryCall?:SignalWorkspaceEngineInterpretationCallV1)=>{
    if(args.recovery_only&&!recoveryCall&&!recoveryRequests.has(batch.request_digest))
      return fail("workspace_engine_interpretation_receipt_recovery_required");
    return executeWorkspaceInterpretationBatchV1({
    database,execution:lease,config,batch,actor_user_id:context.actor_user_id,directory:args.directory,storage,stores:dispatchStores,
    recovery_only:args.recovery_only||Boolean(recoveryCall),recovery_call:recoveryCall,send:args.send,api_key:args.api_key,provider_enabled:args.provider_enabled,authorization_expires_at:args.authorization_expires_at,
  });};
  let pendingRepair=false;
  let recoveredCalls:Awaited<ReturnType<typeof readSignalWorkspaceEngineInterpretationRecoveryCallsV1>>=[];
  const rank=new Map<string,number>();
  const proposals: Array<{ artifact_id: string; file: string }> = [];
  const pilot = "representative_count" in configuration;
  const insufficiencyDecisions = pilot && store.insufficiencyDecisions
    ? await store.insufficiencyDecisions({ database, lease }) : [];
  const completedUnits = await restoreCheckpoints();
  const recoveryRequests=new Set(await store.recoverable({database,lease}));
  const originalPlan = pilot ? [...batchSignalWorkspaceInterpretationV1(context.context,args.clusters,configuration)] : null;
  if(originalPlan){
    await recoverPilotReceipts(originalPlan);
    const globalReceipt=recoveredCalls.some(call=>call.is_global_consolidation&&!call.placement_repair&&call.response);
    const pendingUnits=args.clusters.some(group=>!completedUnits.has(group.cluster_id));
    if(args.recovery_only&&(pendingUnits||"consolidation_contract_version" in configuration&&!globalReceipt)){
      if(!store.pauseRecovery)return fail("workspace_engine_interpretation_receipt_recovery_required");
      return store.pauseRecovery({database,lease,reason:pendingRepair ? "bounded_repair_pending" : "unprocessed_units_pending"});
    }
  }
  const isolatedUnits = new Set<string>();
  for(const exception of await store.exceptions({database,lease}))for(const key of exception.unit_keys){
    if(completedUnits.has(key)||isolatedUnits.has(key))return fail("workspace_engine_interpretation_exception_invalid");
    isolatedUnits.add(key);completedUnits.add(key);
  }
  // Finish already-started logical requests before validating any unrelated
  // future send. This tolerant planner can cross an individually oversized
  // legacy group. It only enters batches whose digest is in the DB ledger;
  // their single protocol-bound editorial repair may be created here because
  // an invalid paid receipt cannot become a checkpoint or release the legacy
  // contract without it. The repair still requires the existing DB authority,
  // cap and source receipt. New corpus batches wait for the complete preflight.
  // The historical context contract stays fixed for this invocation; after
  // these receipts become checkpoints, a later retry may safely promote to
  // the bounded context without losing the original request digest.
  for(const batch of pilot ? [] : recoverableSignalWorkspaceInterpretationBatchesV1(context.context,
    args.clusters.filter(cluster=>!completedUnits.has(cluster.cluster_id)),configuration)){
    if(!recoveryRequests.has(batch.request_digest))continue;
    const recovered=await processBatch(batch);
    for(const key of recovered)completedUnits.add(key);
  }
  const remaining = args.clusters.filter(cluster => !completedUnits.has(cluster.cluster_id));
  if(args.recovery_only&&remaining.length)return fail("workspace_engine_interpretation_receipt_recovery_required");
  // Validate the complete pending plan before reserving or sending its first
  // batch. A late oversized group must never leave an avoidable partially paid
  // execution merely because the generator had not reached it yet.
  let plannedBatches=0;
  const pendingPlan = originalPlan ? originalPlan.filter(batch=>batch.clusters.some(group=>!completedUnits.has(group.cluster_id)))
    : [...batchSignalWorkspaceInterpretationV1(context.context,remaining,configuration)];
  for(const _batch of pendingPlan){
    plannedBatches++;if(plannedBatches%32===0)await args.heartbeat("interpreting");
  }
  const repairs:SignalWorkspaceInterpretationBatchV1[]=[];

  // What a stopped run left behind: the pending batches the ledger already has a request for. They go out before
  // anything that was never asked, as the one wave they were left in.
  const leftDigests=new Set(recoveredCalls.filter(call=>!call.editorial_repair&&!call.is_global_consolidation).map(call=>call.request_digest));
  const leftover=pilot?pendingPlan.filter(batch=>leftDigests.has(batch.request_digest)):[];
  const settleAll=async(tasks:Array<Promise<unknown>>)=>{
    for(const result of await Promise.allSettled(tasks))if(result.status==="rejected")throw result.reason;
  };
  if(leftover.length){
    // A wave holds eight requests, and so does what one wave can leave.
    if(leftover.length>8)return fail("workspace_engine_interpretation_receipt_recovery_required");
    wave=leftover.map(batch=>batch.request_digest);
    // Every request of the wave is reserved before the first is sent, one at a time. The ones the ledger has are
    // found again by their key. A request that ended without an answer gets its successor here, and the ledger
    // takes a successor of this wave while the other members that ended the same way still wait for theirs. A
    // request that ended twice has no successor left: the run stops there, under that code and before anything
    // is sent, because the ledger would refuse to send past it.
    const ended:SignalWorkspaceInterpretationBatchV1[]=[];
    for(const batch of leftover){
      const reservation={database,workspace_id:lease.workspace_id,execution_id:lease.execution_id,
        actor_user_id:context.actor_user_id,execution_token:lease.execution_token,
        idempotency_key:batch.batch_key,request_digest:batch.request_digest,configuration:config.call_configuration,
        reserved_micro_usd:batch.reserved_micro_usd,budget_timezone:config.budget_timezone,
        daily_cap_micro_usd:config.daily_cap_micro_usd,unit_keys:batch.clusters.map(group=>group.cluster_id),wave,
        ...(lease.interpretation_revision_digest?{interpretation_revision_digest:lease.interpretation_revision_digest}:{}),
        ...(lease.interpretation_admission?{admission_operation_id:lease.interpretation_admission.operation_id}:{})};
      let receipt=store.reserve(reservation);
      reserved.set(batch.request_digest,receipt);
      let call=await receipt;
      if(call.state==="definitely_not_sent"||call.state==="terminal_confirmed")ended.push(batch);
      for(let attempts=0,terminals=0;call.state==="definitely_not_sent"||call.state==="terminal_confirmed";){
        if(++attempts>128)return fail("workspace_engine_interpretation_retry_unavailable");
        if(call.state==="terminal_confirmed"&&++terminals>1)return fail("workspace_engine_interpretation_transport_retry_exhausted");
        receipt=store.reserve({...reservation,idempotency_key:`${batch.batch_key}:retry:${call.call_id}`,retry_of_call_id:call.call_id});
        reserved.set(batch.request_digest,receipt);
        call=await receipt;
      }
    }
    // The successors leave first and one by one, each with nothing else in the air: the database takes the send
    // of a successor only then. Sent beside its wave, a successor lost that race to its own peers.
    for(const batch of ended)await processBatch(batch,true);
    // Then the rest of what was left, together: the requests that never left are sent, and the ones that have an
    // answer are replayed from it and not sent.
    await settleAll(leftover.filter(batch=>!ended.includes(batch)).map(batch=>processBatch(batch,true)));
    // The repairs follow when everything the wave left is accounted for: the ledger refuses a repair before that.
    // Asking for them first, alone, stopped every Resume at the same place.
    wave=[];
    reserved.clear();
    for(const batch of repairs.splice(0))await processBatch(batch);
  }
  // Then the batches that were never asked, wave by wave. Outside a map nothing is left behind here and the order
  // is the plan's, as before.
  const fresh=pendingPlan.filter(batch=>!leftover.includes(batch));
  await runInterpretationWavesV1(fresh,pilot?8:1,async (batch,peers)=>{
    await processBatch(batch,peers.length>1);
  },async ()=>{
    wave=[];
    reserved.clear();
    for(const batch of repairs.splice(0))await processBatch(batch);
  },async peers=>{
    if(!pilot || peers.length<2)return;
    wave=peers.map(peer=>peer.request_digest);
    // Reserve the complete wave under the existing DB caps before allowing
    // the first network request. A partial reservation is replayable by key.
    for(const batch of peers){
      const receipt=store.reserve({database,workspace_id:lease.workspace_id,execution_id:lease.execution_id,
        actor_user_id:context.actor_user_id,execution_token:lease.execution_token,
        idempotency_key:batch.batch_key,request_digest:batch.request_digest,configuration:config.call_configuration,
        reserved_micro_usd:batch.reserved_micro_usd,budget_timezone:config.budget_timezone,
        daily_cap_micro_usd:config.daily_cap_micro_usd,unit_keys:batch.clusters.map(group=>group.cluster_id),wave,
        ...(lease.interpretation_revision_digest?{interpretation_revision_digest:lease.interpretation_revision_digest}:{}),
        ...(lease.interpretation_admission?{admission_operation_id:lease.interpretation_admission.operation_id}:{})});
      reserved.set(batch.request_digest,receipt);
      await receipt;
    }
  });
  proposals.sort((a,b)=>(rank.get(a.artifact_id)??-1)-(rank.get(b.artifact_id)??-1));
  if(isolatedUnits.size){await args.heartbeat("materializing");return store.completePartial({database,lease});}
  if ("consolidation_contract_version" in configuration && args.clusters.length) {
    await args.heartbeat("interpreting");
    await consolidateMassLabelingGroupsV1({database,lease,actor_user_id:context.actor_user_id,
      recovery_only:args.recovery_only,recovery_call:args.recovery_only?recoveredCalls.find(call=>call.is_global_consolidation&&!call.placement_repair&&call.response):undefined,
      proposals,expected_group_ids:args.clusters.map(c=>c.cluster_id),
      expected_cluster_digests:Object.fromEntries(args.clusters.map(c=>[c.cluster_id,c.cluster_digest])),
      directory:args.directory,storage,api_key:args.api_key,provider_enabled:args.provider_enabled});
  }
  await args.heartbeat("materializing");
  const materialized = await store.materialize({ database, lease, proposals: (async function* () {
    for (const item of proposals) yield { artifact_id: item.artifact_id, body: await readFile(item.file, "utf8") };
  })() });
  // replayed is transport state, excluded from immutable artifact bytes.
  const { replayed: _replayed, mapping, ...metadata } = materialized;
  const stored = await put("materialization.json", JSON.stringify({ ...metadata, mapping }));
  const artifact = await store.persist({ database, lease, artifact: { ...stored, artifact_key: "materialization.json",
    artifact_type: "engine_proposals", title: "Editable topic catalog", metadata } });
  await args.heartbeat("materializing");
  if (!pilot) return store.complete({ database, lease, materialization_artifact_id: artifact.artifact_id });
  // A map that ends with many groups without a topic says so: in the run's summary and in the log. A prompt or a
  // provider that fails over and over must not pass for a map that went well.
  const units = args.clusters.length, insufficient = Math.min(units, signalWorkspaceInsufficientUnitsV1(mapping));
  const review = insufficient * SIGNAL_WORKSPACE_INTERPRETATION_REVIEW_SHARE_V1.denominator > units * SIGNAL_WORKSPACE_INTERPRETATION_REVIEW_SHARE_V1.numerator;
  console[review ? "warn" : "info"](JSON.stringify({ event: "workspace_interpretation_insufficient_share", execution_id: lease.execution_id,
    units, insufficient, engine_decisions: insufficiencyDecisions.filter(decision => decision.provenance === "system").length,
    review_required: review }));
  return store.complete({ database, lease, materialization_artifact_id: artifact.artifact_id, interpretation_share: { units, insufficient } });

  /** A complete, metered answer that cannot be used: one the validator refused, or, in a map, a message that did not
   * reach its end (cut at the output limit, say). Both get the one repair, and after it the engine's own decision:
   * no answer for one batch stops the map. An answer of unknown outcome or cost is not one of these. It was never
   * settled, and it still waits to be reconciled before anything else is sent. */
  function knownRefusal(response:{outcome:string;error_code:string|null},call:SignalWorkspaceEngineInterpretationCallV1){
    return response.outcome==="known_response_invalid"&&(response.error_code==="workspace_engine_interpretation_output_invalid"
      ||pilot&&response.error_code==="workspace_engine_interpretation_response_invalid"&&call.response?.http_status===200);
  }

  async function processBatch(originalBatch:SignalWorkspaceInterpretationBatchV1,deferRepair=false){
    await args.heartbeat("interpreting");
    if (signalWorkspaceEmbeddingDigestV1(originalBatch.configuration) !== signalWorkspaceEmbeddingDigestV1(config.call_configuration))
      return fail("workspace_engine_interpretation_config_mismatch");
    let batch = originalBatch;
    let { call, response } = await executeBatch(batch);
    const originalCall=call,originalResponse=response;
    if (!response.interpretations || response.outcome !== "validated") {
      // One new editorial request may correct a complete, metered but invalid
      // result. It never replaces the original receipt, restarts numerical fit,
      // retries unknown transport, or recursively repairs a second bad answer.
      if (!knownRefusal(response, call))
        return fail(response.error_code ?? "workspace_engine_interpretation_output_invalid");
      if (call.state !== "settled" || call.editorial_repair || !call.response?.complete
        || call.request_digest !== batch.request_digest || call.response.sha256 !== response.receipt_sha256)
        return fail("workspace_engine_interpretation_repair_unavailable");
      refused("original",call,response);
      if (pilot) {
        if (!store.recoveryReview) return fail("workspace_engine_interpretation_receipt_recovery_required");
        await store.recoveryReview({database,lease,call_id:call.call_id,request_digest:originalBatch.request_digest,
          response_sha256:call.response.sha256,unit_keys:originalBatch.clusters.map(group=>group.cluster_id),
          outcome:"needs_repair",validator_version:"workspace-pilot-reference-validator-v2"});
      }
      if(deferRepair){repairs.push(originalBatch);return [];}
      batch = buildSignalWorkspaceInterpretationRepairBatchV1(originalBatch, { source_call_id: call.call_id,
        source_response_sha256: call.response.sha256, diagnostic: "output_invalid" });
      await args.heartbeat("interpreting");
      ({ call, response } = await executeBatch(batch));
      if (!response.interpretations || response.outcome !== "validated") {
        if(!knownRefusal(response,call)
          ||originalCall.state!=="settled"||call.state!=="settled"||!originalCall.response?.complete||!call.response?.complete
          ||originalCall.response.sha256!==originalResponse.receipt_sha256||call.response.sha256!==response.receipt_sha256)
          return fail("workspace_engine_interpretation_repair_invalid");
        refused("repair",call,response);
        const unitKeys=originalBatch.clusters.map(item=>item.cluster_id);
        const exception=await store.quarantine({database,lease,original_call_id:originalCall.call_id,repair_call_id:call.call_id,
          original_request_digest:originalCall.request_digest,repair_request_digest:call.request_digest,
          original_response_sha256:originalCall.response.sha256,repair_response_sha256:call.response.sha256,
          batch_digest:signalWorkspaceEmbeddingDigestV1(originalBatch),unit_keys:unitKeys,
          validator_version:"workspace-interpretation-validator-v1"});
        if (pilot) {
          const declared=await declareInsufficient(batch,originalCall,call,exception.exception_id);
          if(!declared)return fail("workspace_engine_interpretation_output_invalid");
          return checkpointResponse(batch,call,{...response,outcome:"validated",error_code:null,
            interpretations:declared.interpretations},declared.packet);
        }
        for(const key of unitKeys)isolatedUnits.add(key);
        return unitKeys;
      }
    }
    return checkpointResponse(batch,call,response);
  }

  /** Say in the log why the validator refused a complete answer. The code is the validator's own, and the call is
   * an identifier: nothing of the answer, of a mention or of a client is written. */
  function refused(phase:"original"|"repair",call:SignalWorkspaceEngineInterpretationCallV1,response:{error_code:string|null;diagnostic_code?:string}){
    console.warn(JSON.stringify({event:"workspace_interpretation_refused",execution_id:lease.execution_id,call_id:call.call_id,phase,
      error_code:response.error_code??"workspace_engine_interpretation_output_invalid",
      diagnostic_code:response.diagnostic_code??response.error_code??"workspace_engine_interpretation_output_invalid"}));
  }

  /** A batch whose answer and whose one repair were both refused does not stop the map. The engine declares it
   * itself, under its lease: the groups that can still be read are kept, the others are insufficient, and the two
   * answers stay in the checkpoint as its evidence. Nothing is sent again. Without the store that records the
   * decision (a caller that brings its own stores), the batch stays apart as before. */
  async function declareInsufficient(repairBatch:SignalWorkspaceInterpretationBatchV1,
    originalCall:SignalWorkspaceEngineInterpretationCallV1,repairCall:SignalWorkspaceEngineInterpretationCallV1,exception_id:string){
    if(!store.systemInsufficiency)return null;
    await args.heartbeat("interpreting");
    const original_response=await readSettledReceipt(originalCall),repair_response=await readSettledReceipt(repairCall);
    const decision=await store.systemInsufficiency({database,lease,exception_id,batch:repairBatch,original_response,repair_response});
    if(decision.original_call_id!==originalCall.call_id||decision.repair_call_id!==repairCall.call_id
      ||decision.original_response_sha256!==originalCall.response?.sha256||decision.repair_response_sha256!==repairCall.response?.sha256)
      return fail("workspace_engine_interpretation_insufficiency_decision_invalid");
    if(!insufficiencyDecisions.some(known=>known.decision_id===decision.decision_id))insufficiencyDecisions.push(decision);
    const packet:OperatorInsufficiencyPacketV1={contract_version:"workspace-interpretation-operator-insufficiency-v1",
      decision_id:decision.decision_id,original_response,repair_response};
    // The reason is a fixed code and the group is an identifier: neither is a mention nor a client's word.
    console.warn(JSON.stringify({event:"workspace_interpretation_declared_insufficient",execution_id:lease.execution_id,
      exception_id,decision_id:decision.decision_id,reason:decision.reason,provenance:decision.provenance,unit_key:decision.unit_key}));
    return{packet,interpretations:recoverSignalWorkspaceInterpretationDecisionV1({batch:repairBatch,original_response,repair_response,
      unit_key:decision.unit_key,reason:decision.reason})};
  }

  async function checkpointResponse(batch:SignalWorkspaceInterpretationBatchV1,
    call:SignalWorkspaceEngineInterpretationCallV1,response:Awaited<ReturnType<typeof executeBatch>>["response"],
    operatorInsufficiency?: OperatorInsufficiencyPacketV1, metadata: Record<string, unknown> = {}){
    if(!response.interpretations || response.outcome!=="validated")return fail("workspace_engine_interpretation_output_invalid");
    await args.heartbeat("interpreting");
    const filename = `interpretation-${call.call_id}.json`;
    const body = JSON.stringify({ contract_version: "workspace-engine-interpretation-result-v1", execution_id: lease.execution_id,
      context: batch.context, clusters: batch.clusters, interpretations: response.interpretations,
      ...(batch.editorial_repair ? { editorial_repair: batch.editorial_repair } : {}),
      ...(operatorInsufficiency ? { operator_insufficiency: operatorInsufficiency } : {}) });
    const stored = await put(filename, body);
    const checkpoint = await store.checkpoint({ database, lease, call_id: call.call_id,
      ...(operatorInsufficiency ? { insufficiency_decision_id: operatorInsufficiency.decision_id, insufficiency_packet: body } : {}),
      unit_keys: batch.clusters.map(item => item.cluster_id), artifact: { ...stored, artifact_key: filename,
        artifact_type: "engine_proposals", title: "Topic interpretations", metadata } });
    rank.set(checkpoint.artifact_id,args.clusters.findIndex(item=>item.cluster_id===batch.clusters[0]?.cluster_id));
    proposals.push({ artifact_id: checkpoint.artifact_id, file: join(args.directory, filename) });
    return batch.clusters.map(item=>item.cluster_id);
  }

  async function recoverPilotReceipts(
    plan: SignalWorkspaceInterpretationBatchV1[],
  ) {
    if (!store.recoveryCalls || !store.registerUnits || !store.recoveryReview)
      return fail("workspace_engine_interpretation_receipt_recovery_required");
    const calls = await store.recoveryCalls({ database, lease });
    const exceptions = args.recovery_only ? await store.exceptions({ database, lease }) : [];
    recoveredCalls=calls;
    if (calls.some(call => ["in_flight", "outcome_unknown"].includes(call.state) && !call.response))
      return fail("workspace_engine_interpretation_outcome_unknown");
    const byRequest = new Map(plan.map((batch) => [batch.request_digest, batch]));
    // Reconstruct every historical original before checkpoint recovery or a new
    // reservation. Changing the pending subset cannot change a paid packet.
    for (const call of calls) {
      if (call.is_global_consolidation || call.editorial_repair) continue;
      const batch = byRequest.get(call.request_digest);
      if (
        !batch ||
        signalWorkspaceEmbeddingDigestV1(call.call_configuration) !==
          signalWorkspaceEmbeddingDigestV1(configuration)
      )
        return fail("workspace_engine_interpretation_checkpoint_invalid");
      await store.registerUnits({
        database,
        lease,
        call_id: call.call_id,
        request_digest: batch.request_digest,
        unit_keys: batch.clusters.map((group) => group.cluster_id),
        batch,
      });
    }
    for (const batch of plan) {
      const keys = batch.clusters.map((group) => group.cluster_id);
      const done = keys.filter((key) => completedUnits.has(key)).length;
      if (done === keys.length) continue;
      if (done) return fail("workspace_engine_interpretation_checkpoint_invalid");
      const candidates = calls.filter(
        (call) =>
          !call.is_global_consolidation &&
          !call.editorial_repair &&
          call.request_digest === batch.request_digest,
      );
      const original = [...candidates].reverse().find((call) => call.response);
      if (!original) {
        if (
          candidates.some(
            (call) =>
              !["definitely_not_sent", "terminal_confirmed", "reserved"].includes(
                call.state,
              ),
          )
        )
          return fail("workspace_engine_interpretation_outcome_unknown");
        continue;
      }
      let operatorInsufficiency: OperatorInsufficiencyPacketV1 | undefined;
      let effective = batch,
        result = await executeBatch(batch, original);
      const originalResult=result;
      const hasInsufficiencyDecision = insufficiencyDecisions.some(decision => decision.original_call_id === original.call_id);
      if (result.response.outcome !== "validated" || hasInsufficiencyDecision) {
        if (
          !["known_response_invalid", "validated"].includes(result.response.outcome) ||
          !result.call.response?.complete
        )
          return fail("workspace_engine_interpretation_output_invalid");
        const repairs = calls.filter(
          (call) => call.editorial_repair?.source_call_id === original.call_id,
        );
        const repaired = [...repairs].reverse().find((call) => call.response);
        if (!repaired) {
          if (repairs.some(call=>!["reserved","definitely_not_sent","terminal_confirmed"].includes(call.state)))
            return fail("workspace_engine_interpretation_receipt_recovery_required");
          await store.recoveryReview({
            database,
            lease,
            call_id: original.call_id,
            request_digest: batch.request_digest,
            response_sha256: original.response!.sha256,
            unit_keys: keys,
            outcome: "needs_repair",
            validator_version: "workspace-pilot-reference-validator-v2",
          });
          pendingRepair = true;
          continue;
        }
        effective = buildSignalWorkspaceInterpretationRepairBatchV1(batch, {
          source_call_id: original.call_id,
          source_response_sha256: original.response!.sha256,
          diagnostic: "output_invalid",
        });
        if (effective.request_digest !== repaired.request_digest)
          return fail("workspace_engine_interpretation_repair_invalid");
        if (args.recovery_only) {
          const matching = exceptions.filter(exception => exception.original_call_id === original.call_id
            && exception.repair_call_id === repaired.call_id);
          if (matching.length > 1) return fail("workspace_engine_interpretation_exception_invalid");
          const exception = matching[0];
          if (exception) {
            if (exception.diagnostic_code !== "workspace_engine_interpretation_repair_invalid"
              || exception.unit_digest !== signalWorkspaceInterpretationUniverseDigestV1([...keys].sort())
              || signalWorkspaceEmbeddingDigestV1(repaired.editorial_repair) !== signalWorkspaceEmbeddingDigestV1(effective.editorial_repair)
              || signalWorkspaceEmbeddingDigestV1(repaired.call_configuration) !== signalWorkspaceEmbeddingDigestV1(configuration)
              || exception.original_request_digest !== batch.request_digest || exception.repair_request_digest !== effective.request_digest
              || exception.original_response_sha256 !== original.response!.sha256
              || exception.repair_response_sha256 !== repaired.response!.sha256
              || exception.batch_digest !== signalWorkspaceEmbeddingDigestV1(batch)
              || signalWorkspaceEmbeddingDigestV1(exception.unit_keys) !== signalWorkspaceEmbeddingDigestV1([...keys].sort()))
              return fail("workspace_engine_interpretation_exception_invalid");
            const raw = await readSettledReceipt(originalResult.call);
            await readSettledReceipt(repaired);
            const recovered = recoverWorkspaceInterpretationExactDuplicateReceiptV1(batch, {
              bytes: Buffer.from(raw), sha256: original.response!.sha256, http_status: original.response!.http_status,
              provider_request_id: original.response!.provider_request_id, complete: original.response!.complete,
            });
            if (recovered.outcome === "validated") {
              for (const key of await checkpointResponse(batch, originalResult.call, recovered, undefined, {
                receipt_normalization: { contract_version: "workspace-pilot-exact-duplicate-recovery-v1",
                  exception_id: exception.exception_id, original_call_id: original.call_id, repair_call_id: repaired.call_id,
                  original_response_sha256: original.response!.sha256, repair_response_sha256: repaired.response!.sha256,
                  removed_exact_copies: 1 },
              })) completedUnits.add(key);
              continue;
            }
          }
        }
        result = await executeBatch(effective, repaired);
        if (result.response.outcome !== "validated" || hasInsufficiencyDecision) {
          if(!["known_response_invalid","validated"].includes(result.response.outcome)||!originalResult.call.response?.complete||!result.call.response?.complete)
            return fail("workspace_engine_interpretation_repair_invalid");
          const decisions = insufficiencyDecisions.filter(decision =>
            decision.original_call_id === originalResult.call.call_id && decision.repair_call_id === result.call.call_id);
          if (decisions.length === 1) {
            const decision = decisions[0]!;
            if (decision.original_response_sha256 !== originalResult.call.response.sha256
              || decision.repair_response_sha256 !== result.call.response.sha256)
              return fail("workspace_engine_interpretation_insufficiency_decision_invalid");
            operatorInsufficiency = {
              contract_version: "workspace-interpretation-operator-insufficiency-v1", decision_id: decision.decision_id,
              original_response: await readSettledReceipt(originalResult.call),
              repair_response: await readSettledReceipt(result.call),
            };
            result = { ...result, response: { ...result.response, outcome: "validated", error_code: null,
              interpretations: recoverSignalWorkspaceInterpretationDecisionV1({ batch: effective,
                original_response: operatorInsufficiency.original_response,
                repair_response: operatorInsufficiency.repair_response, unit_key: decision.unit_key, reason: decision.reason }) } };
          } else {
            if (decisions.length) return fail("workspace_engine_interpretation_insufficiency_decision_invalid");
            const exception = await store.quarantine({database,lease,original_call_id:originalResult.call.call_id,repair_call_id:result.call.call_id,
              original_request_digest:batch.request_digest,repair_request_digest:effective.request_digest,
              original_response_sha256:originalResult.call.response.sha256,repair_response_sha256:result.call.response.sha256,
              batch_digest:signalWorkspaceEmbeddingDigestV1(batch),unit_keys:keys,validator_version:"workspace-pilot-reference-validator-v2"});
            // A run that stopped here before the engine could decide goes on from the two stored answers.
            const declared = await declareInsufficient(effective, originalResult.call, result.call, exception.exception_id);
            if (!declared) return fail("workspace_engine_interpretation_output_invalid");
            operatorInsufficiency = declared.packet;
            result = { ...result, response: { ...result.response, outcome: "validated", error_code: null,
              interpretations: declared.interpretations } };
          }
        }
      }
      for (const key of await checkpointResponse(
        effective,
        result.call,
        result.response,
        operatorInsufficiency,
      ))
        completedUnits.add(key);
    }
  }

  async function restoreCheckpoints() {
    const completed = new Set<string>(), known = new Map(args.clusters.map(cluster => [cluster.cluster_id, cluster]));
    let after: string | null = null;
    for (;;) {
      await args.heartbeat("interpreting");
      const page = await store.checkpoints({ database, lease, after_artifact_id: after, limit: 32 });
      if (page.items.length > 32 || !page.done && (!page.items.length || page.next_artifact_id !== page.items.at(-1)?.artifact_id))
        return fail("workspace_engine_interpretation_checkpoint_invalid");
      for (const item of page.items) {
        if (after !== null && item.artifact_id <= after || !Number.isSafeInteger(item.size_bytes)
          || item.size_bytes <= 0 || item.size_bytes > 2 * 1024 * 1024 || item.media_type !== "application/json")
          return fail("workspace_engine_interpretation_checkpoint_invalid");
        after = item.artifact_id;
        const path = join(args.directory, `checkpoint-${proposals.length}.json`);
        await storage.get({ workspace_id: lease.workspace_id, execution_id: lease.execution_id, stored: item, destination: path });
        if ((await stat(path)).size !== item.size_bytes) return fail("workspace_engine_interpretation_checkpoint_invalid");
        const bytes = await readFile(path);
        if (sha(bytes) !== item.sha256) return fail("workspace_engine_interpretation_checkpoint_invalid");
        try {
          const packet = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
          if (!packet || typeof packet !== "object" || Array.isArray(packet)
            || Object.keys(packet).some(key => !["contract_version", "execution_id", "context", "clusters", "interpretations", "editorial_repair", "operator_insufficiency"].includes(key))
            || packet.contract_version !== "workspace-engine-interpretation-result-v1" || packet.execution_id !== lease.execution_id
            || !packet.context || typeof packet.context !== "object" || Array.isArray(packet.context)
            || packet.context.workspace_id !== context.context.workspace_id
            || packet.context.execution_id !== context.context.execution_id
            || packet.context.context_digest !== context.context.context_digest) throw new Error();
          const historicalConfiguration = parseSignalWorkspaceInterpretationConfigurationV1(item.call_configuration);
          const authorizedConfiguration = item.interpretation_revision_digest === null
            ? lease.snapshot.interpretation_config?.call_configuration
            : item.interpretation_revision_digest === lease.interpretation_revision_digest ? config.call_configuration : null;
          if (!authorizedConfiguration || signalWorkspaceEmbeddingDigestV1(historicalConfiguration)
            !== signalWorkspaceEmbeddingDigestV1(authorizedConfiguration)) throw new Error();
          let batch = buildSignalWorkspaceInterpretationBatchV1(packet.context, packet.clusters, historicalConfiguration);
          if (packet.editorial_repair !== undefined) {
            const repair = parseSignalWorkspaceInterpretationEditorialRepairV1(packet.editorial_repair);
            const rebuilt = buildSignalWorkspaceInterpretationRepairBatchV1(batch, repair);
            if (signalWorkspaceEmbeddingDigestV1(rebuilt.editorial_repair) !== signalWorkspaceEmbeddingDigestV1(repair)) throw new Error();
            batch = rebuilt;
          }
          // Historical packets keep their original context projection. Its
          // request digest remains sealed by the settled provider call while
          // the authority digest above must still match the current workspace.
          if (batch.request_digest !== item.request_digest) throw new Error();
          const unitKeys = batch.clusters.map(cluster => cluster.cluster_id);
          if (JSON.stringify(unitKeys) !== JSON.stringify(item.unit_keys)) throw new Error();
          for (const cluster of batch.clusters) {
            if (completed.has(cluster.cluster_id) || !known.has(cluster.cluster_id)
              || signalWorkspaceEmbeddingDigestV1(cluster) !== signalWorkspaceEmbeddingDigestV1(known.get(cluster.cluster_id))) throw new Error();
          }
          // Stored proposals already contain canonical SHA citations. Provider
          // aliases never grant authority to a historical artifact or its text.
          if (packet.operator_insufficiency !== undefined) {
            const decision = insufficiencyDecisions.find(candidate => candidate.decision_id === packet.operator_insufficiency?.decision_id);
            if (!decision || item.insufficiency_decision_id !== decision.decision_id
              || item.call_id !== decision.repair_call_id || !batch.editorial_repair
              || batch.editorial_repair.source_call_id !== decision.original_call_id
              || !isOperatorInsufficiencyPacketV1(packet.operator_insufficiency)
              || sha(packet.operator_insufficiency.original_response) !== decision.original_response_sha256
              || sha(packet.operator_insufficiency.repair_response) !== decision.repair_response_sha256)
              throw new Error();
            const recovered = recoverSignalWorkspaceInterpretationDecisionV1({ batch,
              original_response: packet.operator_insufficiency.original_response,
              repair_response: packet.operator_insufficiency.repair_response, unit_key: decision.unit_key, reason: decision.reason });
            if (signalWorkspaceEmbeddingDigestV1(recovered) !== signalWorkspaceEmbeddingDigestV1(packet.interpretations)) throw new Error();
          } else if (item.insufficiency_decision_id) throw new Error();
          validateSignalWorkspaceInterpretationResultV1(batch, { interpretations: packet.interpretations });
          for (const key of unitKeys) completed.add(key);
        } catch { return fail("workspace_engine_interpretation_checkpoint_invalid"); }
        proposals.push({ artifact_id: item.artifact_id, file: path });
      }
      if (page.done) return completed;
    }
  }

  async function readSettledReceipt(call: SignalWorkspaceEngineInterpretationCallV1) {
    if (call.state !== "settled" || !call.response?.complete || call.response.http_status !== 200)
      return fail("workspace_engine_interpretation_receipt_recovery_required");
    const path = join(args.directory, `settled-${call.call_id}-${randomUUID()}.json`);
    await storage.get({ workspace_id: lease.workspace_id, execution_id: lease.execution_id,
      stored: { ...call.response, media_type: "application/json" }, destination: path });
    const bytes = await readFile(path);
    if (bytes.byteLength !== call.response.size_bytes || sha(bytes) !== call.response.sha256)
      return fail("workspace_engine_interpretation_receipt_recovery_required");
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  }

  async function put(filename: string, content: Uint8Array | string) {
    const path = join(args.directory, filename);
    await writeFile(path, content, { flag: "wx", mode: 0o600 });
    return storage.put({ workspace_id: lease.workspace_id, execution_id: lease.execution_id, file: path,
      sha256: sha(content), size_bytes: typeof content === "string" ? Buffer.byteLength(content) : content.byteLength,
      media_type: "application/json" });
  }
}
