import { workspacePaidGlobalReplayAvailabilityV2, resumeWorkspacePaidGlobalConsolidationV2 } from "./workspace-paid-global-replay";
import { shareWorkspaceAnalysisRead } from "./workspace-analysis-read-sharing";
import { readWorkspaceAnalysis } from "./mfp-population-read";
import { createHash } from "node:crypto";
import type { Pool } from "pg";
import { provisionMassLabelingProductEditorialPolicyV2, getMassLabelingStudyPolicyV1, loadSignalDiscoveryPolicyV1, discoveryStrictCapV1, replaySignalWorkspaceDiscoveryRequestV1, beginSignalWorkspaceEngineV1, loadSignalWorkspaceCapabilitiesStoreV1, signalWorkspaceFeatureEnabledV1,
  loadSignalWorkspaceCorpusPreparationStoreV1, loadSignalWorkspaceAnalysisReadinessV1, loadSignalWorkspaceOverviewReadinessV1,
  loadSignalWorkspaceEngineStatusV1, retrySignalWorkspaceEngineV1, isSignalWorkspaceEngineRetryableErrorV1, SignalWorkspaceEngineError,
  retrySignalWorkspaceEngineProgressV1, retrySignalWorkspaceNumericUpdateV1, retrySignalWorkspaceIncrementalDeliveryV1, loadSignalWorkspaceAnalysisUpdateV1, loadSignalWorkspaceNumericReadinessV1,
  loadSignalWorkspaceInterpretationAdmissionV1, authorizeSignalWorkspaceInterpretationAdmissionV1, revokeSignalWorkspaceInterpretationAdmissionV1,
  loadSignalWorkspaceIncrementalEditorialPreparationV1, requestSignalWorkspaceIncrementalEditorialPreparationV1,
  loadSignalWorkspaceIncrementalEditorialAdmissionV1, beginAndEnqueueSignalWorkspaceIncrementalEditorialV1, revokeSignalWorkspaceIncrementalEditorialV1,
  renewAndEnqueueSignalWorkspaceIncrementalEditorialV1,
  loadSignalWorkspaceIncrementalEditorialStatusV1, retrySignalWorkspaceIncrementalEditorialV1,
  loadSignalWorkspaceEngineInterpretationBudgetV1,
  SignalTopicCatalogError,
  type SignalWorkspaceEngineInterpretationBudgetV1, type SignalWorkspaceEngineStatusV1, type SignalWorkspaceIncrementalEditorialStatusV1 } from "@noisia/db";
import { assertAnthropicProviderAccessV1, signalWorkspaceEmbeddingDigestV1, signalWorkspaceMassLabelingConfigV3, SIGNAL_WORKSPACE_ENGINE_CONFIG_V1, SIGNAL_WORKSPACE_INTERPRETATION_MULTILINGUAL_CONFIGURATION_V1, SIGNAL_WORKSPACE_MASS_LABELING_PRODUCT_CONFIGURATION_V2 } from "@noisia/query-engine";
import { parsePendingWorkspaceAnalysis, validWorkspaceAnalysisStatus,
  type WorkspaceAnalysisRequest, type WorkspaceAnalysisRun, type WorkspaceAnalysisStatus } from "./signal-workspace-analysis-ui";
import type { WorkspaceIncrementalEditorial } from "./signal-workspace-incremental-editorial-ui";
import { signIncrementalEditorialQuote, verifyIncrementalEditorialQuote, type IncrementalEditorialQuoteSource } from "./incremental-editorial-quote";

type Database = Pick<Pool, "query" | "connect">;
type Access = { database?: Database; workspaceId: string; actorUserId: string };
const requestKeyPattern = /^[A-Za-z0-9._:-]{8,200}$/u;
export function validateWorkspaceAnalysisRequestV1(value: unknown): value is WorkspaceAnalysisRequest {
  return parsePendingWorkspaceAnalysis({ version: 1, workspace_id: "validation", request_scope: "validation", key: "validation", body: value }, "validation", "validation") !== null;
}
export function workspaceAnalysisRequestScopeV1(workspaceId: string, actorUserId: string) {
  return `sha256:${createHash("sha256").update(JSON.stringify(["workspace-analysis-v1", workspaceId, actorUserId])).digest("hex")}`;
}
async function authorize(args: Access, execute: boolean) {
  const database = args.database ?? (await import("@/lib/db")).pool;
  const capabilities = await loadSignalWorkspaceCapabilitiesStoreV1({ queryable: database,
    workspace_id: args.workspaceId, actor_user_id: args.actorUserId });
  if (!capabilities.can_view || execute && !capabilities.can_request_processing && !capabilities.can_execute_topics)
    throw new SignalWorkspaceEngineError("workspace_engine_forbidden", 403);
  const [discovery, mass] = await Promise.all([
    signalWorkspaceFeatureEnabledV1({ queryable: database, workspace_id: args.workspaceId, feature: "mfp_discovery" }),
    signalWorkspaceFeatureEnabledV1({ queryable: database, workspace_id: args.workspaceId, feature: "mass_labeling" })
  ]);
  const discoveryEnabled = discovery && !mass;
  const governedEnabled = discovery || mass;
  if (execute && !(governedEnabled ? capabilities.can_request_processing : capabilities.can_execute_topics))
    throw new SignalWorkspaceEngineError("workspace_engine_forbidden", 403);
  return { database, capabilities, discoveryEnabled, governedEnabled, massEnabled: mass, workspace_id: args.workspaceId, actor_user_id: args.actorUserId };
}
export function workspaceAnalysisAnthropicApiKeyV1(massEnabled = false,
  env: Readonly<Record<string, string | undefined>> = process.env) {
  return (massEnabled ? env.NOISIA_MASS_LABELING_ANTHROPIC_API_KEY : undefined)
    || env.ANTHROPIC_API_KEY || "";
}
export function workspaceAnalysisInterpretationPolicyV1(env: Readonly<Record<string, string | undefined>> = process.env, nowMilliseconds = Date.now(), massEnabled = false) {
  const maximum = Number(env.NOISIA_WORKSPACE_INTERPRETATION_MAX_COST_MICRO_USD ?? 0);
  const daily = Number(env.NOISIA_WORKSPACE_INTERPRETATION_DAILY_CAP_MICRO_USD ?? 0);
  const timezone = env.NOISIA_WORKSPACE_INTERPRETATION_BUDGET_TIMEZONE ?? "UTC";
  let validTimezone = false;
  try { new Intl.DateTimeFormat("en", { timeZone: timezone }).format(); validTimezone = true; } catch { /* Invalid config disables sends. */ }
  const expires = env.NOISIA_WORKSPACE_INTERPRETATION_AUTHORIZED_UNTIL;
  const admissionOpen = expires === undefined || typeof expires === "string"
    && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u.test(expires)
    && Number.isFinite(Date.parse(expires)) && new Date(expires).toISOString() === expires
    && Number.isFinite(nowMilliseconds) && nowMilliseconds < Date.parse(expires);
  const available = env.NOISIA_WORKSPACE_INTERPRETATION_ENABLED === "true" && Boolean(workspaceAnalysisAnthropicApiKeyV1(massEnabled, env))
    && [maximum, daily].every(value => Number.isSafeInteger(value) && value > 0) && validTimezone && admissionOpen;
  return { available, maximum_cap_micro_usd: available ? Math.min(maximum, daily) : 0,
    daily_cap_micro_usd: daily, budget_timezone: timezone };
}
/** New DB admission receipts own their date and sealed budgets. The operating
 * kill switch still prevents new sends; an expired legacy env date is not a renewal veto. */
export function workspaceAnalysisAdmissionProviderAvailableV1(env: Readonly<Record<string, string | undefined>> = process.env, massEnabled = false) {
  return env.NOISIA_WORKSPACE_INTERPRETATION_ENABLED === "true" && Boolean(workspaceAnalysisAnthropicApiKeyV1(massEnabled, env));
}
export function workspaceIncrementalEditorialExecutionViewV1(run: SignalWorkspaceIncrementalEditorialStatusV1 | null, providerAvailable: boolean) {
  return run ? { ...run, can_retry: run.can_retry && (providerAvailable || run.recorded_recovery_available),
    renewal: run.renewal ? { ...run.renewal, can_renew: run.renewal.can_renew && providerAvailable,
      blocked_reason: run.renewal.can_renew && !providerAvailable ? "workspace_analysis_interpretation_unavailable" : run.renewal.blocked_reason } : run.renewal } : null;
}
const incrementalEditorialReaders = {
  admission: (args: Parameters<typeof loadSignalWorkspaceIncrementalEditorialAdmissionV1>[0]) => loadSignalWorkspaceIncrementalEditorialAdmissionV1(args),
  preparation: loadSignalWorkspaceIncrementalEditorialPreparationV1,
  execution: loadSignalWorkspaceIncrementalEditorialStatusV1
};
/** Resolve accepted admission keys before choosing a numeric source. Historical
 * receipts must not depend on the current preparation or catalog still existing. */
export async function loadWorkspaceIncrementalEditorialForActorV1(args: {
  database: Database; workspace_id: string; actor_user_id: string; idempotency_key?: string;
}, readers = incrementalEditorialReaders, options: { parallel?: boolean } = {}): Promise<WorkspaceIncrementalEditorial | null> {
  const admission = await readers.admission(args);
  const preparationArgs = { ...args, numeric_execution_id: admission?.request?.receipt.numeric_execution_id };
  const executionArgs = { ...args, execution_id: admission?.request?.receipt.execution_id ?? admission?.operation?.execution_id };
  const [preparation, execution] = options.parallel === false
    ? [await readers.preparation(preparationArgs), await readers.execution(executionArgs)]
    : await Promise.all([readers.preparation(preparationArgs), readers.execution(executionArgs)]);
  const providerAvailable = workspaceAnalysisAdmissionProviderAvailableV1();
  return preparation || admission || execution ? { preparation,
    execution: workspaceIncrementalEditorialExecutionViewV1(execution, providerAvailable),
    admission: admission ? { ...admission, adapter_available: true, provider_available: providerAvailable } : null } : null;
}
async function incrementalQuoteSource(access: Awaited<ReturnType<typeof authorize>>, action: IncrementalEditorialQuoteSource["action"], runId: string,
  state: WorkspaceIncrementalEditorial) {
  const admission = state.admission, execution = state.execution;
  const renewal = action === "renew_incremental_editorial" ? execution?.renewal : null;
  if (!admission || !admission.is_current || !admission.provider_available || !admission.adapter_available
    || (action === "renew_incremental_editorial" ? !renewal?.can_renew || execution?.execution_id !== runId : !admission.can_authorize || admission.numeric_execution_id !== runId)
    || !admission.evidence_plan_artifact_id || !admission.target_unit_digest) throw new SignalWorkspaceEngineError("workspace_incremental_editorial_quote_unavailable", 409);
  const row = (await access.database.query<{ evidence_bytes: string; context_bytes: number }>(`SELECT
    plan.metadata->'descriptor'->'stream'->>'bytes' evidence_bytes,
    octet_length((numeric.input_snapshot-'guides')::text) context_bytes
    FROM analysis_artifacts plan JOIN signal_topic_catalog_executions numeric
      ON numeric.id=$3::uuid AND numeric.workspace_id=plan.workspace_id
    WHERE plan.id=$2::uuid AND plan.workspace_id=$1::uuid
      AND plan.metadata->>'contract_version'='workspace-incremental-editorial-plan-v1'`,
  [access.workspace_id, admission.evidence_plan_artifact_id, admission.numeric_execution_id])).rows[0];
  if (!row) throw new SignalWorkspaceEngineError("workspace_incremental_editorial_quote_unavailable", 409);
  const remaining = renewal && execution ? execution.expected_units - execution.interpreted_units : admission.target_units;
  return { workspace_id: access.workspace_id, actor_user_id: access.actor_user_id, action, run_id: runId,
    evidence_plan_artifact_id: admission.evidence_plan_artifact_id, numeric_checkpoint_digest: admission.numeric_checkpoint_digest,
    target_unit_digest: admission.target_unit_digest, history_cut_digest: admission.history_cut_digest, target_units: remaining,
    evidence_bytes: Math.ceil(Number(row.evidence_bytes) * remaining / Math.max(1, admission.target_units)), context_bytes: row.context_bytes,
    maximum_micro_usd: renewal ? renewal.maximum_grant_micro_usd : admission.maximum_grant_micro_usd,
    prior_admission_operation_id: renewal?.expected_admission_operation_id ?? null } satisfies IncrementalEditorialQuoteSource;
}
export async function quoteWorkspaceIncrementalEditorialForActorV1(args: Access & { action: IncrementalEditorialQuoteSource["action"]; runId: string }) {
  const access = await authorize(args, true);
  const state = await loadWorkspaceIncrementalEditorialForActorV1(access);
  if (!state) throw new SignalWorkspaceEngineError("workspace_incremental_editorial_quote_unavailable", 409);
  return signIncrementalEditorialQuote(await incrementalQuoteSource(access, args.action, args.runId, state));
}
async function confirmIncrementalQuote(access: Awaited<ReturnType<typeof authorize>>, body: {
  action: IncrementalEditorialQuoteSource["action"]; run_id: string; quote_reference?: string; confirmed?: boolean;
}, idempotencyKey: string) {
  const state = await loadWorkspaceIncrementalEditorialForActorV1({ ...access, idempotency_key: idempotencyKey });
  // The existing DB ledger still compares the complete accepted request. Expiry
  // must not block recovery of an admission whose HTTP response was lost.
  if (state?.admission?.request) return;
  if (!state) throw new SignalWorkspaceEngineError("workspace_incremental_editorial_quote_required", 409);
  verifyIncrementalEditorialQuote(await incrementalQuoteSource(access, body.action, body.run_id, state), body.quote_reference, body.confirmed);
}
/** `team` is whether the reader may ask for processing. Which failure a stopped run had is the team's to read: for
 * every other reader it is taken off here, on the server, whatever the store returned. Left out, the reader is not
 * the team. */
export function workspaceAnalysisRunViewV1(run: SignalWorkspaceEngineStatusV1["latest_run"], budget?: SignalWorkspaceEngineInterpretationBudgetV1,
  team = false): WorkspaceAnalysisRun | null {
  if (!run) return null;
  if (run.claude_cap_micro_usd !== 0 && !budget) throw new SignalWorkspaceEngineError("workspace_analysis_budget_unavailable", 503);
  const unknown = Boolean(run.error_code && /outcome_unknown/u.test(run.error_code)) || (budget?.unknown_reserved_micro_usd ?? 0) > 0;
  const { failure_cause_code, ...rest } = run;
  return { ...rest, ...(team && failure_cause_code !== undefined ? { failure_cause_code } : {}), outcome_unknown: unknown, transport_recovery_eligible: run.transport_recovery_eligible === true,
    retryable: run.status === "failed" && !unknown && run.is_current
      && isSignalWorkspaceEngineRetryableErrorV1(run.error_code, run),
    claude_cost: { hard_cap_micro_usd: run.claude_cap_micro_usd,
      settled_micro_usd: budget?.confirmed_micro_usd ?? 0, reserved_micro_usd: budget?.reserved_micro_usd ?? 0,
      unknown_reserved_micro_usd: budget?.unknown_reserved_micro_usd ?? 0,
      terminal_reserved_micro_usd: budget?.terminal_reserved_micro_usd ?? 0 } };
}
export function workspaceAnalysisActiveRunV1(run: WorkspaceAnalysisRun | null): WorkspaceAnalysisRun | null {
  return run?.is_current && ["queued", "running"].includes(run.status) ? run : null;
}
export function workspaceAnalysisPreflightStateV1(args: {
  received: boolean; prepared: boolean; embeddingRunId: string | null; missingGuides: number;
}): WorkspaceAnalysisStatus["preflight"]["state"] {
  if (!args.received) return "awaiting_import";
  if (!args.prepared) return "needs_preparation";
  if (!args.embeddingRunId) return "missing_embeddings";
  return args.missingGuides > 0 ? "missing_context" : "ready";
}
/** A missing or stale Brand Context is an expected, repairable preflight state.
 * Reads keep historical runs and cost receipts visible; execution still reaches
 * the strict DB preflight and cannot start until current authority exists. */
export function workspaceAnalysisContextPreflightStateV1(error: unknown): WorkspaceAnalysisStatus["preflight"]["state"] | null {
  return error instanceof SignalTopicCatalogError
    && ["brand_context_semantic_context_required", "brand_context_source_stale"].includes(error.code)
    ? "missing_context" : null;
}
export async function loadWorkspaceAnalysisPreflightForReadV1<T>(loader: () => Promise<T>): Promise<{
  value: T | null; state: WorkspaceAnalysisStatus["preflight"]["state"] | null;
}> {
  try { return { value: await loader(), state: null }; }
  catch (error) {
    const state = workspaceAnalysisContextPreflightStateV1(error);
    if (!state) throw error;
    return { value: null, state };
  }
}
/** Resumen renders only the latest progress and preflight state. Never ask
 * for incremental operations, admissions, ledgers or numeric readiness here. */
export async function loadOverviewAnalysis(args: Access & { received: boolean }) {
  const database = args.database ?? (await import("@/lib/db")).pool;
  const access = { database, workspace_id: args.workspaceId, actor_user_id: args.actorUserId };
  const raw = await loadSignalWorkspaceEngineStatusV1(access);
  const latest = raw.latest_run;
  const run = workspaceAnalysisRunViewV1(latest, latest && latest.claude_cap_micro_usd !== 0
    ? await loadSignalWorkspaceEngineInterpretationBudgetV1({ ...access, execution_id: latest.execution_id })
    : undefined);
  const [preparation, check] = await Promise.all([
    loadSignalWorkspaceCorpusPreparationStoreV1({ queryable: database, workspace_id: args.workspaceId }),
    loadWorkspaceAnalysisPreflightForReadV1(() => loadSignalWorkspaceOverviewReadinessV1(access))
  ]);
  return { active_run: workspaceAnalysisActiveRunV1(run), latest_run: run, preflight: {
    state: check.state ?? workspaceAnalysisPreflightStateV1({ received: args.received, prepared: preparation.is_current,
      embeddingRunId: check.value?.embedding_run_id ?? null, missingGuides: check.value?.missing_guides ?? 0 })
  }};
}

export async function loadWorkspaceAnalysisForActorV1(args: Access & { idempotencyKey?: string }): Promise<WorkspaceAnalysisStatus> {
  if (args.idempotencyKey !== undefined && !requestKeyPattern.test(args.idempotencyKey)) throw new SignalWorkspaceEngineError("workspace_analysis_request_invalid", 422);
  const access = await authorize(args, false);
  const authority = JSON.stringify({ capabilities: access.capabilities, discoveryEnabled: access.discoveryEnabled, governedEnabled: access.governedEnabled, massEnabled: access.massEnabled });
  const scope = JSON.stringify([args.workspaceId, args.actorUserId, args.idempotencyKey ?? null, authority]);
  return shareWorkspaceAnalysisRead(access.database, scope, () => loadAuthorizedWorkspaceAnalysisV1(args, access), async () => {
    const current = await authorize({ ...args, database: access.database }, false);
    if (JSON.stringify({ capabilities: current.capabilities, discoveryEnabled: current.discoveryEnabled, governedEnabled: current.governedEnabled, massEnabled: current.massEnabled }) !== authority)
      throw new SignalWorkspaceEngineError("workspace_analysis_status_unavailable", 503);
  });
}
async function loadAuthorizedWorkspaceAnalysisV1(args: Access & { idempotencyKey?: string }, access: Awaited<ReturnType<typeof authorize>>): Promise<WorkspaceAnalysisStatus> {
  // Authority is resolved before any corpus read. Independent read-only stores
  // use their own guarded transactions; only receipt-dependent readers wait.
  const discoveryEnabled = access.discoveryEnabled;
  const [numeric_readiness, raw, update, preparation, receivedResult, preflightRead, policy, loadedAdmission, incremental_editorial] = await Promise.all([
    readWorkspaceAnalysis(() => loadSignalWorkspaceNumericReadinessV1(access)),
    readWorkspaceAnalysis(() => loadSignalWorkspaceEngineStatusV1({ ...access, idempotency_key: args.idempotencyKey })),
    readWorkspaceAnalysis(() => loadSignalWorkspaceAnalysisUpdateV1({ ...access, idempotency_key: args.idempotencyKey })),
    readWorkspaceAnalysis(() => loadSignalWorkspaceCorpusPreparationStoreV1({ queryable: access.database, workspace_id: args.workspaceId })),
    readWorkspaceAnalysis(() => access.database.query<{ received: boolean }>(`SELECT EXISTS(SELECT 1 FROM import_batches
      WHERE workspace_id=$1::uuid AND status='completed') received`, [args.workspaceId])),
    readWorkspaceAnalysis(() => loadWorkspaceAnalysisPreflightForReadV1(() => loadSignalWorkspaceAnalysisReadinessV1(access))),
    readWorkspaceAnalysis(async () => access.governedEnabled ? { ...await loadSignalDiscoveryPolicyV1(access.database,args.workspaceId) } : workspaceAnalysisInterpretationPolicyV1(process.env, Date.now(), access.massEnabled)),
    readWorkspaceAnalysis(() => loadSignalWorkspaceInterpretationAdmissionV1({ ...access, idempotency_key: args.idempotencyKey })),
    readWorkspaceAnalysis(() => loadWorkspaceIncrementalEditorialForActorV1({ ...access, idempotency_key: args.idempotencyKey }, undefined, { parallel: false }))
  ]);
  const received = receivedResult.rows[0]?.received === true;
  const preflight = preflightRead.value;
  policy.available = policy.available && workspaceAnalysisAdmissionProviderAvailableV1(process.env, access.massEnabled);
  const budgets = new Map<string, SignalWorkspaceEngineInterpretationBudgetV1>();
  const runs = [raw.latest_run, raw.latest_complete, raw.request_run].filter((run) => run && run.claude_cap_micro_usd !== 0);
  await Promise.all([...new Set(runs.map(run => run!.execution_id))].map(async execution_id => {
    budgets.set(execution_id, await readWorkspaceAnalysis(() => loadSignalWorkspaceEngineInterpretationBudgetV1({ ...access, execution_id })));
  }));
  const view = (run: SignalWorkspaceEngineStatusV1["latest_run"]) => workspaceAnalysisRunViewV1(run, run ? budgets.get(run.execution_id) : undefined,
    access.capabilities.can_request_processing);
  const admission = loadedAdmission ? { ...loadedAdmission, provider_available: workspaceAnalysisAdmissionProviderAvailableV1(process.env, access.massEnabled) } : null;
  const latest = view(raw.latest_run);
  const global_receipt_replay = access.massEnabled && latest?.status === "failed" && latest.is_current
    && latest.error_code === "workspace_engine_worker_failed" && !latest.outcome_unknown
    && latest.expected_interpretation_units > 0 && latest.interpreted_units === latest.expected_interpretation_units
    ? await workspacePaidGlobalReplayAvailabilityV2({ database: access.database, workspaceId: args.workspaceId,
      actorUserId: args.actorUserId, executionId: latest.execution_id }) : null;
  const result: WorkspaceAnalysisStatus = { ...raw, update, numeric_readiness, admission, incremental_editorial, contract_version: "signal-workspace-analysis-v1",
    request_scope: workspaceAnalysisRequestScopeV1(args.workspaceId, args.actorUserId), can_execute: access.governedEnabled ? access.capabilities.can_request_processing : access.capabilities.can_execute_topics, discovery_enabled: discoveryEnabled, governed_enabled: access.governedEnabled,
    global_receipt_replay, latest_run: latest, active_run: workspaceAnalysisActiveRunV1(latest),
    latest_complete: view(raw.latest_complete), request_run: view(raw.request_run),
    preflight: {
      state: preflightRead.state ?? workspaceAnalysisPreflightStateV1({ received, prepared: preparation.is_current,
        embeddingRunId: preflight?.embedding_run_id ?? null, missingGuides: preflight?.missing_guides ?? 0 }),
      embedding_run_id: preflight?.embedding_run_id ?? null, context_digest: preflight?.expected_context_digest ?? null,
      catalog_digest: preflight?.expected_catalog_digest ?? null,
      cost: { claude: { estimated_upper_micro_usd: null, advisory_estimate: preflight?.advisory_estimate ?? null, maximum_cap_micro_usd: policy.maximum_cap_micro_usd, provider_available: policy.available },
        voyage: { estimated_upper_micro_usd: 0 } }
    } };
  if (!validWorkspaceAnalysisStatus(result)) throw new SignalWorkspaceEngineError("workspace_analysis_status_invalid", 503);
  return result;
}
type AnalysisCommand = Access & { idempotencyKey: string; body: unknown };
export function requestWorkspaceAnalysisForActorV1(args: AnalysisCommand): Promise<WorkspaceAnalysisStatus>;
export function requestWorkspaceAnalysisForActorV1(args: AnalysisCommand, acknowledgeStart: true): Promise<WorkspaceAnalysisStatus|null>;
export async function requestWorkspaceAnalysisForActorV1(args: AnalysisCommand, acknowledgeStart=false): Promise<WorkspaceAnalysisStatus|null> {
  if (!requestKeyPattern.test(args.idempotencyKey) || !validateWorkspaceAnalysisRequestV1(args.body)) throw new SignalWorkspaceEngineError("workspace_analysis_request_invalid", 422);
  const access = await authorize(args, true);
  if (args.body.action === "start") {
    const discoveryEnabled = access.discoveryEnabled;
    const intentDigest = discoveryEnabled ? signalWorkspaceEmbeddingDigestV1({ action: "start",
      embedding_run_id: args.body.embedding_run_id, expected_context_digest: args.body.expected_context_digest,
      expected_catalog_digest: args.body.expected_catalog_digest, claude_cap_micro_usd: args.body.claude_cap_micro_usd ?? null,
      discovery_sample_cap: args.body.discovery_sample_cap ?? null, discovery_sample_seed: args.body.discovery_sample_seed ?? null }) : undefined;
    if (intentDigest && await replaySignalWorkspaceDiscoveryRequestV1({ ...access, idempotency_key: args.idempotencyKey, request_intent_digest: intentDigest }))
      return acknowledgeStart ? null : loadWorkspaceAnalysisForActorV1({ ...args, idempotencyKey: args.idempotencyKey });
    let productConfiguration = SIGNAL_WORKSPACE_MASS_LABELING_PRODUCT_CONFIGURATION_V2;
    if (access.massEnabled) {
      if (!workspaceAnalysisAdmissionProviderAvailableV1(process.env, access.massEnabled)) throw new SignalWorkspaceEngineError("workspace_analysis_interpretation_unavailable", 422);
      const settings = await getMassLabelingStudyPolicyV1(access);
      if (!settings.category.trim()) throw new SignalWorkspaceEngineError("workspace_analysis_category_required", 422);
      productConfiguration = (await provisionMassLabelingProductEditorialPolicyV2(access)).configuration;
    }
    const policy = access.governedEnabled ? { ...await loadSignalDiscoveryPolicyV1(access.database,args.workspaceId) } : workspaceAnalysisInterpretationPolicyV1(process.env, Date.now(), access.massEnabled);
  policy.available = policy.available && workspaceAnalysisAdmissionProviderAvailableV1(process.env, access.massEnabled);
    if (!policy.available) throw new SignalWorkspaceEngineError("workspace_analysis_interpretation_unavailable", 422);
    if (!access.governedEnabled && (args.body.claude_cap_micro_usd == null || args.body.claude_cap_micro_usd <= 0
      || policy.maximum_cap_micro_usd === null || args.body.claude_cap_micro_usd > policy.maximum_cap_micro_usd)) {
      throw new SignalWorkspaceEngineError("workspace_analysis_interpretation_cap_invalid", 422);
    }
    let effectiveCap: number | null;
    try { effectiveCap = discoveryStrictCapV1(args.body.claude_cap_micro_usd,policy.maximum_cap_micro_usd); }
    catch { throw new SignalWorkspaceEngineError("workspace_analysis_interpretation_cap_invalid",422); }
    const massEnabled = access.massEnabled;
    let engineConfiguration: Record<string, unknown> = SIGNAL_WORKSPACE_ENGINE_CONFIG_V1;
    if (massEnabled) {
      // Configuration depends on the requested receipt, including on replay.
      // Admission rechecks its current revision, rights and guides under lock.
      const embedded = (await access.database.query<{ counts: { eligible_roots: number } }>(`SELECT run.counts FROM signal_workspace_embedding_runs run
        WHERE run.id=$1::uuid AND run.workspace_id=$2::uuid AND run.input_contract='corpus'`,
      [args.body.embedding_run_id, args.workspaceId])).rows[0];
      if (!embedded) throw new SignalWorkspaceEngineError("workspace_engine_complete_embeddings_required");
      engineConfiguration = signalWorkspaceMassLabelingConfigV3(embedded.counts.eligible_roots);
      // Synchronous callers keep the existing preflight. HTTP commands
      // acknowledge only the commit and defer the network probe to the worker.
      if(!acknowledgeStart){
        try { await assertAnthropicProviderAccessV1({api_key:workspaceAnalysisAnthropicApiKeyV1(access.massEnabled),enabled:policy.available}); }
        catch { throw new SignalWorkspaceEngineError("workspace_analysis_interpretation_unavailable",422); }
      }
    }
    await beginSignalWorkspaceEngineV1({ ...access, idempotency_key: args.idempotencyKey,
      embedding_run_id: args.body.embedding_run_id, expected_context_digest: args.body.expected_context_digest,
      expected_catalog_digest: args.body.expected_catalog_digest, claude_cap_micro_usd: effectiveCap,
      discovery_request_intent_digest: intentDigest,
      discovery_sample_cap: args.body.discovery_sample_cap, discovery_sample_seed: args.body.discovery_sample_seed,
      engine_config: engineConfiguration, interpretation_config: {
        call_configuration: massEnabled ? productConfiguration : SIGNAL_WORKSPACE_INTERPRETATION_MULTILINGUAL_CONFIGURATION_V1,
        budget_timezone: policy.budget_timezone, daily_cap_micro_usd: policy.daily_cap_micro_usd } });
    if(acknowledgeStart)return null;
  } else if (args.body.action === "prepare_incremental_editorial") {
    await requestSignalWorkspaceIncrementalEditorialPreparationV1({ ...access, numeric_execution_id: args.body.run_id,
      expected_source_digest: args.body.expected_source_digest, idempotency_key: args.idempotencyKey });
  } else if (args.body.action === "begin_incremental_editorial") {
    await confirmIncrementalQuote(access, args.body, args.idempotencyKey);
    await beginAndEnqueueSignalWorkspaceIncrementalEditorialV1({ ...access, numeric_execution_id: args.body.run_id,
      expected_evidence_plan_artifact_id: args.body.expected_evidence_plan_artifact_id,
      expected_numeric_checkpoint_digest: args.body.expected_numeric_checkpoint_digest,
      expected_target_unit_digest: args.body.expected_target_unit_digest, expected_history_cut_digest: args.body.expected_history_cut_digest,
      cap_micro_usd: args.body.cap_micro_usd, admission_not_after: args.body.admission_not_after, idempotency_key: args.idempotencyKey,
      provider_available: workspaceAnalysisAdmissionProviderAvailableV1() });
  } else if (args.body.action === "renew_incremental_editorial") {
    await confirmIncrementalQuote(access, args.body, args.idempotencyKey);
    await renewAndEnqueueSignalWorkspaceIncrementalEditorialV1({ ...access, execution_id: args.body.run_id,
      expected_admission_operation_id: args.body.expected_admission_operation_id,
      grant_cap_micro_usd: args.body.grant_cap_micro_usd, admission_not_after: args.body.admission_not_after,
      idempotency_key: args.idempotencyKey, provider_available: workspaceAnalysisAdmissionProviderAvailableV1() });
  } else if (args.body.action === "revoke_incremental_editorial") {
    await revokeSignalWorkspaceIncrementalEditorialV1({ ...access, execution_id: args.body.run_id,
      expected_admission_operation_id: args.body.expected_admission_operation_id, idempotency_key: args.idempotencyKey });
  } else if (args.body.action === "retry_incremental_editorial") {
    await retrySignalWorkspaceIncrementalEditorialV1({ ...access, execution_id: args.body.run_id,
      expected_worker_job_id: args.body.expected_worker_job_id, idempotency_key: args.idempotencyKey,
      provider_available: workspaceAnalysisAdmissionProviderAvailableV1() });
  } else if (args.body.action === "authorize_interpretation") {
    if (!workspaceAnalysisAdmissionProviderAvailableV1(process.env, access.massEnabled)) throw new SignalWorkspaceEngineError("workspace_analysis_interpretation_unavailable", 422);
    await authorizeSignalWorkspaceInterpretationAdmissionV1({ ...access, execution_id: args.body.run_id, idempotency_key: args.idempotencyKey,
      expected_admission_operation_id: args.body.expected_admission_operation_id, grant_cap_micro_usd: args.body.grant_cap_micro_usd,
      admission_not_after: args.body.admission_not_after });
  } else if (args.body.action === "revoke_interpretation") {
    await revokeSignalWorkspaceInterpretationAdmissionV1({ ...access, execution_id: args.body.run_id, idempotency_key: args.idempotencyKey,
      expected_admission_operation_id: args.body.expected_admission_operation_id });
  } else if (args.body.action === "replay_global_consolidation") {
    await resumeWorkspacePaidGlobalConsolidationV2({ database: access.database, workspaceId: args.workspaceId,
      actorUserId: args.actorUserId, executionId: args.body.run_id, idempotencyKey: args.idempotencyKey });
  } else if (args.body.action === "retry_incremental_delivery") {
    // The store selects the existing derivation/projection phase; no numeric or editorial execution is restarted.
    await retrySignalWorkspaceIncrementalDeliveryV1({ ...access, execution_id: args.body.run_id, idempotency_key: args.idempotencyKey });
  } else if (args.body.action === "retry_numeric") {
    // Resume only this zero-provider numeric execution; editorial receipts stay separate.
    await retrySignalWorkspaceNumericUpdateV1({ ...access, execution_id: args.body.run_id, idempotency_key: args.idempotencyKey });
  } else if (args.body.action === "retry_progress") {
    // This resumes only delivery of settled evidence. It cannot renew or
    // restart the editorial execution or authorize provider spending.
    await retrySignalWorkspaceEngineProgressV1({ ...access, execution_id: args.body.run_id, idempotency_key: args.idempotencyKey });
  } else {
    await retrySignalWorkspaceEngineV1({ ...access, execution_id: args.body.run_id, idempotency_key: args.idempotencyKey });
  }
  return loadWorkspaceAnalysisForActorV1({ ...args, database: access.database });
}
