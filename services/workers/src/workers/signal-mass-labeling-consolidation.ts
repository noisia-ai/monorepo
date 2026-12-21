import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  verifyMassLabelingSourceCheckpointsV1,
  loadMassLabelingProductCategoryContextV2,
  reserveSignalWorkspaceEngineInterpretationV1,
  markSignalWorkspaceEngineInterpretationSentV1,
  persistSignalWorkspaceEngineInterpretationResponseV1,
  settleSignalWorkspaceEngineInterpretationV1,
  failSignalWorkspaceEngineInterpretationV1,
  persistSignalWorkspaceEngineArtifactV1,
  readSignalWorkspaceMassLabelingGlobalReceiptDecisionV1,
  SIGNAL_WORKSPACE_ENGINE_FAILURE_CAUSE_CONTRACT_V1,
  type SignalWorkspaceEngineDatabaseV1,
  type SignalWorkspaceEngineLeaseV1,
  type SignalWorkspaceEngineInterpretationCallV1,
} from "@noisia/db";
import {
  buildMassLabelingConsolidationRequestV1,
  buildMassLabelingPlacementRepairRequestV1,
  applyMassLabelingPlacementRepairV1,
  parseMassLabelingConsolidationResponseV1,
  recoverMassLabelingConsolidationResponseV1,
  diagnoseMassLabelingConsolidationResponseV1,
  massLabelingTopicKeyRewriteRecordV1,
  massLabelingConsolidationUsageV1,
  signalWorkspaceEmbeddingDigestV1 as digest,
  parseSignalWorkspaceInterpretationConfigurationV1,
  type MassLabelingConsolidationOutputV1,
} from "@noisia/query-engine";
import { sendMassLabelingConsolidationV1 } from "../providers/mass-labeling-consolidation";
import { WorkspaceInterpretationTransportErrorV1 } from "../providers/workspace-interpretation";
import type { WorkspaceEngineStorageV1 } from "./signal-workspace-engine-storage";
import { carryWorkspaceEngineFailureCauseV1 } from "./signal-workspace-engine-failure-cause";

// The counts of the contract's diagnosis that the run's summary keeps.
const FAILURE_COUNTS = ["excluded_groups", "source_groups", "groups_in_more_than_one_place", "groups_missing", "groups_unknown",
  "insufficient_groups_in_a_topic", "topics_without_localization", "localization_differs_from_name", "topic_keys_rewritten", "topics",
  "duplicate_topic_keys"];

const stores = {
  verifySources: verifyMassLabelingSourceCheckpointsV1,
  categoryContext: loadMassLabelingProductCategoryContextV2,
  reserve: reserveSignalWorkspaceEngineInterpretationV1,
  sent: markSignalWorkspaceEngineInterpretationSentV1,
  response: persistSignalWorkspaceEngineInterpretationResponseV1,
  settle: settleSignalWorkspaceEngineInterpretationV1,
  fail: failSignalWorkspaceEngineInterpretationV1,
  persist: persistSignalWorkspaceEngineArtifactV1,
  receiptDecision: readSignalWorkspaceMassLabelingGlobalReceiptDecisionV1,
};
const sha = (bytes: Uint8Array | string) =>
  `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
const invalid = (): never => {
  throw new Error("workspace_engine_mass_consolidation_invalid");
};
/** Whether an error of this stage is the contract refusing a paid answer, or its follow-up. Anything else
 * (transport, storage, the ledger, the lease) is not a refusal, and is not written down as one. */
export function massConsolidationFailureV1(error: unknown): { refusal: boolean; cause: string } {
  const cause = error instanceof Error && /^[a-z][a-z0-9_]{0,119}$/u.test(error.message) ? error.message : "unrecognized";
  return { cause, refusal: !(error instanceof WorkspaceInterpretationTransportErrorV1)
    && /^(?:workspace_engine_)?mass_consolidation_(?:contract_invalid|response_capacity_exceeded|placement_repair_invalid|repair_invalid|repair_unavailable)$/u.test(cause) };
}

/** This stage shares the active engine lease and its budget, while its request
 * seal and raw receipt identify the global summary protocol independently. */
export async function consolidateMassLabelingGroupsV1(args: {
  database: SignalWorkspaceEngineDatabaseV1;
  lease: SignalWorkspaceEngineLeaseV1;
  actor_user_id: string;
  proposals: Array<{ artifact_id: string; file: string }>;
  expected_group_ids: string[];
  expected_cluster_digests: Record<string, string>;
  directory: string;
  storage: WorkspaceEngineStorageV1;
  stores?: Omit<typeof stores, "receiptDecision" | "categoryContext"> & Partial<Pick<typeof stores, "receiptDecision" | "categoryContext">>;
  send?: typeof sendMassLabelingConsolidationV1;
  recovery_only?: boolean;
  recovery_call?: SignalWorkspaceEngineInterpretationCallV1;
  api_key?: string;
  provider_enabled?: boolean;
}): Promise<{
  artifact_id: string;
  output: MassLabelingConsolidationOutputV1;
}> {
  const { database, lease, storage } = args,
    store = args.stores ?? stores;
  const config =
    lease.effective_interpretation_config ??
    lease.snapshot.interpretation_config;
  if (
    !config ||
    !("consolidation_contract_version" in config.call_configuration)
  )
    return invalid();
  const source_checkpoints = await Promise.all(
    args.proposals.map(async (proposal) => ({
      artifact_id: proposal.artifact_id,
      body: await readFile(proposal.file, "utf8"),
    })),
  );
  // Verify paid checkpoint bytes and the entire selected numerical lane before
  // reserving any global call. Only reconstructed summaries enter the request.
  const verified = await store.verifySources({
    database,
    workspace_id: lease.workspace_id,
    actor_user_id: args.actor_user_id,
    source_engine_execution_id: lease.execution_id,
    lease,
    source_checkpoints,
    expected_group_ids: args.expected_group_ids,
    expected_cluster_digests: args.expected_cluster_digests,
  });
  const batch = buildMassLabelingConsolidationRequestV1({
    workspace_id: lease.workspace_id,
    source_engine_execution_id: lease.execution_id,
    source_groups: verified.source_groups,
    configuration: parseSignalWorkspaceInterpretationConfigurationV1(config.call_configuration),
    ...("category_lexicon_contract_version" in config.call_configuration
      ? { category_context: await (store.categoryContext ?? loadMassLabelingProductCategoryContextV2)({ database, workspace_id: lease.workspace_id, actor_user_id: args.actor_user_id }) } : {}),
  });
  if (verified.source_groups_digest !== batch.source_groups_digest)
    return invalid();
  if (digest(batch.configuration) !== digest(config.call_configuration))
    return invalid();
  if (args.recovery_call && (!args.recovery_only || args.recovery_call.workspace_id !== lease.workspace_id
    || args.recovery_call.execution_id !== lease.execution_id || args.recovery_call.request_digest !== batch.request_digest
    || !args.recovery_call.response || args.recovery_call.editorial_repair)) return invalid();
  if (args.recovery_only && !args.recovery_call)
    throw new Error("workspace_engine_interpretation_receipt_recovery_required");
  await storage.assertReady?.();
  const reservation = {
    database,
    workspace_id: lease.workspace_id,
    actor_user_id: args.actor_user_id,
    execution_id: lease.execution_id,
    idempotency_key: `mass-map:${batch.request_digest.slice(7)}`,
    request_digest: batch.request_digest,
    configuration: batch.configuration,
    reserved_micro_usd: batch.reserved_micro_usd,
    budget_timezone: config.budget_timezone,
    daily_cap_micro_usd: config.daily_cap_micro_usd,
    execution_token: lease.execution_token,
    ...(lease.interpretation_revision_digest
      ? { interpretation_revision_digest: lease.interpretation_revision_digest }
      : {}),
    mass_labeling_stage: {
      stage: "global-consolidation-v1" as const,
      source_groups_digest: batch.source_groups_digest,
    },
  };
  let call = args.recovery_call ?? await store.reserve(reservation);
  if (!args.recovery_only && call.state === "terminal_confirmed" && !call.response) {
    if (call.retry_of_call_id || !Number.isSafeInteger(call.settled_micro_usd) || call.settled_micro_usd === null
      || call.settled_micro_usd < 0)
      throw new Error("workspace_engine_interpretation_retry_unavailable");
    call = await store.reserve({ ...reservation,
      idempotency_key: `${reservation.idempotency_key}:retry:${call.call_id}`, retry_of_call_id: call.call_id });
    if (call.state === "terminal_confirmed" || call.state === "definitely_not_sent")
      throw new Error("workspace_engine_interpretation_transport_retry_exhausted");
  }
  const attempt = {
    database,
    call_id: call.call_id,
    attempt_token: call.attempt_token,
  };
  const responsePath = join(
    args.directory,
    `mass-consolidation-response-${call.call_id}.json`,
  );
  let raw: string;
  if (call.response) {
    await storage.get({
      workspace_id: lease.workspace_id,
      execution_id: lease.execution_id,
      stored: { ...call.response, media_type: "application/json" },
      destination: responsePath,
    });
    const bytes = await readFile(responsePath);
    if (
      sha(bytes) !== call.response.sha256 ||
      !call.response.complete ||
      call.response.http_status !== 200
    )
      return invalid();
    raw = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } else if (call.state === "reserved") {
    try {
      const receipt = await (args.send ?? sendMassLabelingConsolidationV1)({
        batch,
        api_key: args.api_key
          ?? (process.env.NOISIA_MASS_LABELING_ANTHROPIC_API_KEY || process.env.ANTHROPIC_API_KEY)
          ?? "",
        enabled:
          args.provider_enabled ??
          process.env.NOISIA_WORKSPACE_INTERPRETATION_ENABLED === "true",
        authorize_send: async () =>
          (
            await store.sent({
              ...attempt,
              execution_token: lease.execution_token,
            })
          ).send_authorized,
        persist_receipt: async (receipt) => {
          await writeFile(responsePath, receipt.bytes, { mode: 0o600 });
          const stored = await storage.put({
            workspace_id: lease.workspace_id,
            execution_id: lease.execution_id,
            file: responsePath,
            sha256: receipt.sha256,
            size_bytes: receipt.bytes.length,
            media_type: "application/json",
          });
          await store.response({
            ...attempt,
            response: {
              ...stored,
              http_status: receipt.http_status,
              provider_request_id: receipt.provider_request_id,
              complete: receipt.complete,
            },
          });
        },
      });
      if (!receipt.complete || receipt.http_status !== 200) return invalid();
      raw = new TextDecoder("utf-8", { fatal: true }).decode(receipt.bytes);
    } catch (error) {
      // A failed send CAS belongs to another attempt. Preserve its exact state
      // and exposure, including a response that may have arrived meanwhile.
      if (
        error instanceof WorkspaceInterpretationTransportErrorV1 &&
        error.message ===
          "workspace_engine_mass_consolidation_send_not_authorized"
      )
        throw error;
      const outcome =
        error instanceof WorkspaceInterpretationTransportErrorV1
          ? error.outcome
          : "outcome_unknown";
      await store
        .fail({
          ...attempt,
          outcome,
          error_code: "workspace_engine_mass_consolidation_transport_failed",
        })
        .catch(() => undefined);
      throw error;
    }
  } else {
    throw new Error(
      "workspace_engine_interpretation_receipt_recovery_required",
    );
  }
  const usage = massLabelingConsolidationUsageV1(raw);
  if (!usage) {
    await store.fail({
      ...attempt,
      outcome: "outcome_unknown",
      error_code: "workspace_engine_mass_consolidation_invalid",
    });
    return invalid();
  }
  // Known usage is settled even if a later schema/coverage check rejects output.
  await store.settle({ ...attempt, usage });
  let parsed: ReturnType<typeof parseMassLabelingConsolidationResponseV1>;
  let receiptDecision: Awaited<ReturnType<typeof readSignalWorkspaceMassLabelingGlobalReceiptDecisionV1>> = null;
  let placementRepair: Awaited<ReturnType<typeof repairPlacements>> = null;
  try {
    parsed = parseMassLabelingConsolidationResponseV1(batch, raw);
  } catch (error) {
    if (!args.recovery_only) {
      try { placementRepair = await repairPlacements(); }
      catch (failure) { throw refused(failure); }
      if (!placementRepair) throw refused(error);
      parsed = { output: placementRepair.applied.output, usage: placementRepair.applied.usage };
    } else {
    if (!store.receiptDecision) throw refused(error);
    receiptDecision = await store.receiptDecision({ database, lease, call_id: call.call_id });
    if (!receiptDecision || receiptDecision.workspace_id !== lease.workspace_id || receiptDecision.execution_id !== lease.execution_id
      || receiptDecision.call_id !== call.call_id || receiptDecision.request_digest !== batch.request_digest
      || receiptDecision.response_sha256 !== sha(raw) || receiptDecision.source_groups_digest !== batch.source_groups_digest
      || receiptDecision.decision_digest !== digest(receiptDecision.decision)) return invalid();
    parsed = recoverMassLabelingConsolidationResponseV1(batch, raw, receiptDecision.decision);
    }
  }
  const { output } = parsed;
  const operatorReceiptRecovery = receiptDecision ? {
    contract_version: "workspace-mass-labeling-global-receipt-decision-v1",
    decision_id: receiptDecision.decision_id, decision_digest: receiptDecision.decision_digest,
  } : null;
  // The keys the engine rewrote go on the checkpoint, each as the model wrote it and as the map carries it. They are
  // read from the stored answer and nothing else, so a later pass over the same answer writes the same record.
  const topicKeyRewrites = operatorReceiptRecovery ? null : massLabelingTopicKeyRewriteRecordV1(raw);
  if (topicKeyRewrites) console.warn(JSON.stringify({ event: "mass_consolidation_topic_keys_rewritten", execution_id: lease.execution_id,
    call_id: call.call_id, count: topicKeyRewrites.rewrites.length }));
  const content = JSON.stringify({
    contract_version: "workspace-mass-labeling-consolidation-v1",
    workspace_id: lease.workspace_id,
    source_engine_execution_id: lease.execution_id,
    source_groups: batch.source_groups,
    source_groups_digest: batch.source_groups_digest,
    ...(batch.category_context ? { category_context: batch.category_context } : {}),
    raw_response: raw,
    ...("localization_contract_version" in batch.configuration ? { configuration: batch.configuration } : {}),
    output,
    ...(operatorReceiptRecovery ? { operator_receipt_recovery: operatorReceiptRecovery } : {}),
    ...(topicKeyRewrites ? { topic_key_rewrites: topicKeyRewrites } : {}),
    ...(placementRepair ? { placement_repair: { ...placementRepair.applied.receipt, call_id: placementRepair.call_id,
      raw_response: placementRepair.raw_response } } : {}),
  });
  const file = join(args.directory, "mass-labeling-consolidation.json");
  await writeFile(file, content, { mode: 0o600 });
  const stored = await storage.put({
    workspace_id: lease.workspace_id,
    execution_id: lease.execution_id,
    file,
    sha256: sha(content),
    size_bytes: Buffer.byteLength(content),
    media_type: "application/json",
  });
  const artifact = await store.persist({
    database,
    lease,
    artifact: {
      ...stored,
      artifact_key: "mass-labeling-consolidation.json",
      artifact_type: "engine_proposals",
      title: "Consolidated pilot topic map",
      metadata: {
        contract_version: "workspace-mass-labeling-consolidation-v1",
        source_engine_execution_id: lease.execution_id,
        source_groups_digest: batch.source_groups_digest,
        call_id: call.call_id,
        request_digest: batch.request_digest,
        response_sha256: sha(raw),
        stage: "global-consolidation-v1",
        ...(receiptDecision ? { recovery_decision_id: receiptDecision.decision_id,
          recovery_decision_digest: receiptDecision.decision_digest } : {}),
        ...(placementRepair ? { placement_repair_call_id: placementRepair.call_id,
          placement_repair_request_digest: placementRepair.applied.receipt.request_digest,
          placement_repair_response_sha256: placementRepair.applied.receipt.response_sha256,
          placement_repair_decided_by: placementRepair.applied.receipt.decided_by,
          placement_repair_group_count: placementRepair.applied.receipt.repaired_groups.length,
          placement_repair_removed_topic_count: placementRepair.applied.receipt.removed_topic_keys.length,
          placement_repair_narrowed_topic_count: placementRepair.applied.receipt.narrowed_topics.length } : {}),
      },
    },
  });
  return { artifact_id: artifact.artifact_id, output };

  /** A paid answer that does not meet the contract stops the map, and it must say why. The log gets what the
   * contract found, and the error carries the cause to the run's summary: a code and counts, never a word of the
   * answer. The error goes on as it was thrown, so the run stops under the code it always did: the operator's
   * recovery of a stored answer is bound to that code in the database. A send that did not arrive, storage that did
   * not answer or a budget with no room is not the contract refusing an answer, and is not written down as one. */
  function refused<T>(error: T): T {
    const { refusal, cause } = massConsolidationFailureV1(error);
    if (!refusal) return error;
    let diagnosis: Record<string, unknown>;
    try { diagnosis = diagnoseMassLabelingConsolidationResponseV1(batch, raw); } catch { diagnosis = { diagnosis: "unavailable" }; }
    console.error(JSON.stringify({ event: "mass_consolidation_refused", execution_id: lease.execution_id, call_id: call.call_id,
      cause, diagnosis }));
    return carryWorkspaceEngineFailureCauseV1(error, { contract_version: SIGNAL_WORKSPACE_ENGINE_FAILURE_CAUSE_CONTRACT_V1, code: cause,
      counts: Object.fromEntries(Object.entries(diagnosis).filter(([name, count]) => FAILURE_COUNTS.includes(name) && typeof count === "number")) });
  }

  /** The stored answer placed some groups twice and has no other fault: ask the model, once, where each one goes.
   * The question is a pure function of that answer, so a replay finds the same call and never sends again.
   * Its answer is stored and charged before it is used; the merged map must pass the unchanged contract. */
  async function repairPlacements() {
    const repair = buildMassLabelingPlacementRepairRequestV1({ batch, raw_response: raw, source_call_id: call.call_id });
    if (!repair) return null;
    const unavailable = (): never => { throw new Error("workspace_engine_mass_consolidation_repair_unavailable"); };
    const rejected = (): never => { throw new Error("workspace_engine_mass_consolidation_repair_invalid"); };
    const repairCall = await store.reserve({ ...reservation,
      idempotency_key: `mass-map-repair:${repair.request_digest.slice(7)}`,
      request_digest: repair.request_digest, reserved_micro_usd: repair.reserved_micro_usd,
      placement_repair: { contract_version: repair.contract_version, source_call_id: repair.source_call_id,
        source_request_digest: repair.source_request_digest, source_response_sha256: repair.source_response_sha256 } });
    const repairAttempt = { database, call_id: repairCall.call_id, attempt_token: repairCall.attempt_token };
    const repairPath = join(args.directory, `mass-consolidation-repair-${repairCall.call_id}.json`);
    let repairRaw: string;
    if (repairCall.response) {
      await storage.get({ workspace_id: lease.workspace_id, execution_id: lease.execution_id,
        stored: { ...repairCall.response, media_type: "application/json" }, destination: repairPath });
      const bytes = await readFile(repairPath);
      if (sha(bytes) !== repairCall.response.sha256 || !repairCall.response.complete || repairCall.response.http_status !== 200)
        return rejected();
      repairRaw = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } else if (repairCall.state === "reserved") {
      let sendClaimed = false;
      try {
        const receipt = await (args.send ?? sendMassLabelingConsolidationV1)({
          batch, placement_repair: { repair, raw_response: raw },
          api_key: args.api_key ?? (process.env.NOISIA_MASS_LABELING_ANTHROPIC_API_KEY || process.env.ANTHROPIC_API_KEY) ?? "",
          enabled: args.provider_enabled ?? process.env.NOISIA_WORKSPACE_INTERPRETATION_ENABLED === "true",
          authorize_send: async () => {
            sendClaimed = true;
            return (await store.sent({ ...repairAttempt, execution_token: lease.execution_token })).send_authorized;
          },
          persist_receipt: async (received) => {
            await writeFile(repairPath, received.bytes, { mode: 0o600 });
            const stored = await storage.put({ workspace_id: lease.workspace_id, execution_id: lease.execution_id,
              file: repairPath, sha256: received.sha256, size_bytes: received.bytes.length, media_type: "application/json" });
            await store.response({ ...repairAttempt, response: { ...stored, http_status: received.http_status,
              provider_request_id: received.provider_request_id, complete: received.complete } });
          },
        });
        if (!receipt.complete || receipt.http_status !== 200) return rejected();
        repairRaw = new TextDecoder("utf-8", { fatal: true }).decode(receipt.bytes);
      } catch (error) {
        if (error instanceof Error && /^workspace_engine_mass_consolidation_repair_/u.test(error.message)) throw error;
        if (error instanceof WorkspaceInterpretationTransportErrorV1
          && error.message === "workspace_engine_mass_consolidation_send_not_authorized") throw error;
        // Stopped before the send was claimed: nothing left this process, so the reservation stays and a later
        // pass can still ask. Only a claimed send can use up the one repair.
        if (!sendClaimed) throw error;
        await store.fail({ ...repairAttempt,
          outcome: error instanceof WorkspaceInterpretationTransportErrorV1 ? error.outcome : "outcome_unknown",
          error_code: "workspace_engine_mass_consolidation_transport_failed" }).catch(() => undefined);
        throw error;
      }
    } else {
      // The one repair was reserved before and did not leave an answer. There is no second one.
      return unavailable();
    }
    const repairUsage = massLabelingConsolidationUsageV1(repairRaw);
    if (!repairUsage) {
      await store.fail({ ...repairAttempt, outcome: "outcome_unknown", error_code: "workspace_engine_mass_consolidation_invalid" });
      return rejected();
    }
    await store.settle({ ...repairAttempt, usage: repairUsage });
    try {
      return { call_id: repairCall.call_id, raw_response: repairRaw,
        applied: applyMassLabelingPlacementRepairV1({ batch, raw_response: raw, source_call_id: call.call_id, repair_raw_response: repairRaw }) };
    } catch { return rejected(); }
  }
}
