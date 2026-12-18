import { openLimit, sealLimit } from "../api/operation-quote";
import { operationView, type OperationView } from "../api/operation-view";
import {
  type WorkspaceAnalysisStatus,
  type WorkspaceAnalysisRequest,
  type PendingWorkspaceAnalysis,
  parsePendingWorkspaceAnalysis,
  workspaceAnalysisUsesGovernedBudget,
  workspaceAnalysisCanStart,
  workspaceAnalysisDefaultCap,
  workspaceAnalysisUnknown,
  workspaceAnalysisCanRetry,
  workspaceAnalysisCanRetryProgress,
  workspaceAnalysisCanRetryNumeric,
  workspaceAnalysisCanRetryDelivery,
  workspaceAnalysisCanReplay,
  workspaceAnalysisCanReleaseChangedRequest,
  workspaceAnalysisNumericRequestConfirmed,
  workspaceAnalysisDeliveryRequestConfirmed,
  workspaceAnalysisProgressRequestConfirmed,
  workspaceAnalysisUsesIncremental,
  workspaceAnalysisRecoveryFailure,
  workspaceAnalysisCatalogReceiptKey,
  workspaceAnalysisInterpretedComplete,
  workspaceAnalysisHasRecoverablePartialCatalog,
} from "./signal-workspace-analysis-ui";
import {
  isWorkspaceAdmissionAction,
  workspaceAdmissionCanSubmit,
  workspaceAdmissionRequestConfirmed,
} from "./signal-workspace-interpretation-admission-ui";
import {
  isWorkspaceIncrementalEditorialAction,
  workspaceIncrementalEditorialCanSubmit,
  workspaceIncrementalEditorialRequestConfirmed,
  workspaceIncrementalEditorialHasReceipt,
  workspaceIncrementalEditorialPending,
} from "./signal-workspace-incremental-editorial-ui";

type Paid = Extract<
  WorkspaceAnalysisRequest,
  { action: "start" | "authorize_interpretation" | "begin_incremental_editorial" | "renew_incremental_editorial" }
>;
export type ScreenRequest =
  | Exclude<WorkspaceAnalysisRequest, Paid>
  | (OperationView<Paid> & { limit_reference: string });
export type ScreenAdmission = Extract<
  ScreenRequest,
  { action: "authorize_interpretation" | "revoke_interpretation" }
>;
export type ScreenEditorial = Extract<ScreenRequest, { action: `${string}_incremental_editorial` }>;
export type ScreenPending = Omit<PendingWorkspaceAnalysis, "body"> & { body: ScreenRequest };

function scope(workspace: string, actor: string, body: Record<string, unknown>) {
  // The short-lived editorial quote is obtained separately after the page loads.
  const basis = Object.entries(body)
    .filter(([key]) => !["confirmed", "quote_reference"].includes(key))
    .sort(([a], [b]) => a.localeCompare(b));
  return { workspace, actor, action: String(body.action), basis };
}

export function analysisRequest(input: unknown, workspace: string, actor: string): unknown {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("invalid_request");
  const { limit_reference, ...body } = input as Record<string, unknown>;
  if (Object.keys(body).some((key) => /micro_usd/iu.test(key))) throw new Error("invalid_request");
  const field =
    body.action === "start"
      ? "claude_cap_micro_usd"
      : body.action === "begin_incremental_editorial"
        ? "cap_micro_usd"
        : body.action === "renew_incremental_editorial" || body.action === "authorize_interpretation"
          ? "grant_cap_micro_usd"
          : null;
  if (!field) return input;
  return { ...body, [field]: openLimit(scope(workspace, actor, body), limit_reference) };
}

function recovery(status: WorkspaceAnalysisStatus, key: string, body: unknown) {
  const { workspace_id, request_scope } = status;
  const pending = parsePendingWorkspaceAnalysis(
    { version: 1, workspace_id, request_scope, key, body },
    workspace_id,
    request_scope,
  );
  if (!pending) throw new Error("invalid_request");
  const action = pending.body;
  const confirmed = isWorkspaceIncrementalEditorialAction(action)
    ? workspaceIncrementalEditorialRequestConfirmed(status, { ...pending, body: action })
    : isWorkspaceAdmissionAction(action)
      ? workspaceAdmissionRequestConfirmed(status, { ...pending, body: action })
      : action.action === "retry_incremental_delivery"
        ? workspaceAnalysisDeliveryRequestConfirmed(status, pending)
        : action.action === "retry_numeric"
          ? workspaceAnalysisNumericRequestConfirmed(status, pending)
          : action.action === "retry_progress"
            ? workspaceAnalysisProgressRequestConfirmed(status, pending)
            : status.request_run?.status === "ready" || workspaceAnalysisCanReleaseChangedRequest(status);
  const recorded = isWorkspaceIncrementalEditorialAction(action)
    ? workspaceIncrementalEditorialHasReceipt(status, action)
    : isWorkspaceAdmissionAction(action)
      ? !!status.admission?.request
      : action.action === "retry_incremental_delivery"
        ? !!status.update?.request_delivery
        : action.action === "retry_numeric"
          ? !!status.update?.request_numeric
          : !!status.request_run;
  return { key, confirmed, recorded, can_replay: !confirmed && workspaceAnalysisCanReplay(status, pending) };
}

// Keep grant comparison, eligibility and lost-response recovery on the same side as the ledger.
// No capability here substitutes for requestWorkspaceAnalysisForActorV1's fresh authorization.
export function analysisView(
  status: WorkspaceAnalysisStatus,
  actor: string,
  pending?: { key: string; body: unknown },
) {
  const { workspace_id, preflight, admission, incremental_editorial: editorial } = status;
  const { cost, ...preparation } = preflight;
  const run = status.request_run ?? status.active_run ?? status.latest_run;
  const spent = run?.claude_cost;
  const hasReceipt =
    !!spent &&
    !!(
      spent.hard_cap_micro_usd ||
      spent.settled_micro_usd ||
      spent.reserved_micro_usd ||
      spent.unknown_reserved_micro_usd
    );
  const duplicate = !!(
    hasReceipt &&
    spent &&
    admission &&
    run?.execution_id.toLowerCase() === admission.execution_id.toLowerCase() &&
    spent.settled_micro_usd === admission.confirmed_micro_usd &&
    spent.reserved_micro_usd === admission.reserved_micro_usd &&
    spent.terminal_reserved_micro_usd === admission.terminal_reserved_micro_usd
  );
  const governed = workspaceAnalysisUsesGovernedBudget(status);
  function offer<T extends Paid>(request: T) {
    const limit =
      request.action === "start"
        ? (request.claude_cap_micro_usd ?? null)
        : request.action === "begin_incremental_editorial"
          ? request.cap_micro_usd
          : request.grant_cap_micro_usd;
    const body = operationView(request);
    return { ...body, limit_reference: sealLimit(scope(workspace_id, actor, body), limit) };
  }
  const start = workspaceAnalysisCanStart(status, workspaceAnalysisDefaultCap(status))
    ? offer({
        action: "start",
        embedding_run_id: preflight.embedding_run_id!,
        expected_context_digest: preflight.context_digest!,
        expected_catalog_digest: preflight.catalog_digest!,
        claude_cap_micro_usd: governed
          ? null
          : (cost.claude.estimated_upper_micro_usd ?? cost.claude.maximum_cap_micro_usd),
      })
    : null;
  const grant = admission && {
    action: "authorize_interpretation" as const,
    run_id: admission.execution_id,
    expected_admission_operation_id: admission.current?.operation_id ?? null,
    grant_cap_micro_usd: admission.maximum_grant_micro_usd,
    admission_not_after: admission.maximum_admission_not_after,
  };
  const a = editorial?.admission,
    execution = editorial?.execution,
    renewal = execution?.renewal;
  const begin =
    a?.evidence_plan_artifact_id && a.target_unit_digest
      ? {
          action: "begin_incremental_editorial" as const,
          run_id: a.numeric_execution_id,
          expected_evidence_plan_artifact_id: a.evidence_plan_artifact_id,
          expected_numeric_checkpoint_digest: a.numeric_checkpoint_digest,
          expected_target_unit_digest: a.target_unit_digest,
          expected_history_cut_digest: a.history_cut_digest,
          cap_micro_usd: a.maximum_grant_micro_usd,
          admission_not_after: a.maximum_admission_not_after,
        }
      : null;
  const renew = renewal && {
    action: "renew_incremental_editorial" as const,
    run_id: renewal.execution_id,
    expected_admission_operation_id: renewal.expected_admission_operation_id,
    grant_cap_micro_usd: renewal.maximum_grant_micro_usd,
    admission_not_after: renewal.maximum_admission_not_after,
  };
  const editorialOffer = execution?.recorded_recovery_available ? null : renewal?.can_renew ? renew : begin;
  const prep = editorial?.preparation;
  const decisions = {
    start,
    governed,
    unknown: workspaceAnalysisUnknown(status),
    incremental: workspaceAnalysisUsesIncremental(status),
    recovery_failure: workspaceAnalysisRecoveryFailure(status),
    receipt_key: workspaceAnalysisCatalogReceiptKey(status),
    complete: workspaceAnalysisInterpretedComplete(status.latest_complete),
    partial: workspaceAnalysisHasRecoverablePartialCatalog(status.active_run ?? status.latest_run),
    pending_execution: workspaceIncrementalEditorialPending(editorial),
    has_receipt: hasReceipt,
    duplicate,
    unknown_reservation: !!spent?.unknown_reserved_micro_usd,
    terminal: !!spent?.terminal_reserved_micro_usd,
    admission_terminal: !!admission?.terminal_reserved_micro_usd,
    editorial_terminal: !!a?.terminal_reserved_micro_usd,
    execution_terminal: !!execution?.costs.terminal_reserved_micro_usd,
    retry_latest: workspaceAnalysisCanRetry(status, status.latest_run),
    retry_request: workspaceAnalysisCanRetry(status, status.request_run),
    retry_progress: workspaceAnalysisCanRetryProgress(status, status.latest_run),
    retry_numeric: workspaceAnalysisCanRetryNumeric(status),
    retry_delivery: workspaceAnalysisCanRetryDelivery(status),
    grant: grant && workspaceAdmissionCanSubmit(status, grant) ? offer(grant) : null,
    editorial:
      editorialOffer && workspaceIncrementalEditorialCanSubmit(status, editorialOffer)
        ? offer(editorialOffer)
        : null,
    can_prepare:
      !!prep &&
      workspaceIncrementalEditorialCanSubmit(status, {
        action: "prepare_incremental_editorial",
        run_id: prep.numeric_execution_id,
        expected_source_digest: prep.source_digest,
      }),
    retry_editorial:
      !!execution?.dispatch &&
      workspaceIncrementalEditorialCanSubmit(status, {
        action: "retry_incremental_editorial",
        run_id: execution.execution_id,
        expected_worker_job_id: execution.dispatch.worker_job_id,
      }),
    recovery: pending ? recovery(status, pending.key, pending.body) : null,
  };
  return {
    ...operationView(status),
    preflight: { ...operationView(preparation), provider_available: cost.claude.provider_available },
    decisions,
  };
}
export type AnalysisScreen = ReturnType<typeof analysisView>;
