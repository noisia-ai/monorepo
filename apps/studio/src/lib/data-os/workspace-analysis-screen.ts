import { z } from "zod";
import type {
  AnalysisScreen,
  ScreenPending,
  ScreenRequest,
  ScreenAdmission,
  ScreenEditorial,
} from "./workspace-analysis-view";
import { latestCorpusEmbeddingSnapshot } from "./workspace-corpus-embeddings-ui";
export type { AnalysisScreen, ScreenPending, ScreenRequest, ScreenAdmission, ScreenEditorial };

export const isWorkspaceAdmissionAction = (value: ScreenRequest): value is ScreenAdmission =>
  value.action === "authorize_interpretation" || value.action === "revoke_interpretation";
export const isWorkspaceIncrementalEditorialAction = (value: ScreenRequest): value is ScreenEditorial =>
  value.action.endsWith("_incremental_editorial");

// Only the exact issued action can be kept locally and sent back for reconciliation.
// The server rechecks the receipt and all identifiers before allowing a retry.
const uuid = z.string().uuid(),
  digest = z.string().regex(/^sha256:[0-9a-f]{64}$/u);
const limit_reference = z.string().regex(/^oq1\.[\w-]{48}$/u);
const grant = { limit_reference, admission_not_after: z.string().datetime() };
const confirmed = {
  quote_reference: z.string().regex(/^iq1\.\d{10}\.[a-f0-9]{64}\.[a-f0-9]{64}$/u),
  confirmed: z.literal(true),
};
const body = z.union([
  z
    .object({
      action: z.literal("start"),
      embedding_run_id: uuid,
      expected_context_digest: digest,
      expected_catalog_digest: digest,
      limit_reference,
    })
    .strict(),
  z
    .object({
      action: z.enum([
        "retry",
        "retry_progress",
        "retry_numeric",
        "retry_incremental_delivery",
        "replay_global_consolidation",
      ]),
      run_id: uuid,
    })
    .strict(),
  z
    .object({
      action: z.enum(["revoke_interpretation", "revoke_incremental_editorial"]),
      run_id: uuid,
      expected_admission_operation_id: uuid,
    })
    .strict(),
  z
    .object({
      action: z.literal("authorize_interpretation"),
      run_id: uuid,
      expected_admission_operation_id: uuid.nullable(),
      ...grant,
    })
    .strict(),
  z
    .object({ action: z.literal("prepare_incremental_editorial"), run_id: uuid, expected_source_digest: digest })
    .strict(),
  z
    .object({
      action: z.literal("retry_incremental_editorial"),
      run_id: uuid,
      expected_worker_job_id: z.string().regex(/^[\x20-\x7e]{1,160}$/u),
    })
    .strict(),
  z
    .object({
      action: z.literal("renew_incremental_editorial"),
      run_id: uuid,
      expected_admission_operation_id: uuid,
      ...grant,
      ...confirmed,
    })
    .strict(),
  z
    .object({
      action: z.literal("begin_incremental_editorial"),
      run_id: uuid,
      expected_evidence_plan_artifact_id: uuid,
      expected_numeric_checkpoint_digest: digest,
      expected_target_unit_digest: digest,
      expected_history_cut_digest: digest,
      ...grant,
      ...confirmed,
    })
    .strict(),
]);
export function parseScreenPending(value: unknown, workspace: string, scope: string): ScreenPending | null {
  const result = z
    .object({
      version: z.literal(1),
      key: z.string().regex(/^[A-Za-z0-9._:-]{8,200}$/u),
      workspace_id: z.literal(workspace),
      request_scope: z.literal(scope),
      body,
    })
    .strict()
    .safeParse(value);
  return result.success ? (result.data as ScreenPending) : null;
}
export function validScreen(value: unknown): value is AnalysisScreen {
  return z
    .object({
      contract_version: z.literal("signal-workspace-analysis-v1"),
      workspace_id: z.string().min(1),
      observed_at: z.string().datetime(),
      request_scope: z.string().min(1),
      can_execute: z.boolean(),
      preflight: z.object({ state: z.string(), provider_available: z.boolean() }),
      decisions: z.object({
        governed: z.boolean(),
        unknown: z.boolean(),
        retry_latest: z.boolean(),
        start: body.nullable(),
        grant: body.nullable(),
        recovery: z
          .object({
            key: z.string(),
            confirmed: z.boolean(),
            recorded: z.boolean(),
            can_replay: z.boolean(),
          })
          .nullable(),
      }),
    })
    .safeParse(value).success;
}
export function latestScreen(current: AnalysisScreen | null, next: AnalysisScreen, workspaceId: string) {
  if (!validScreen(next)) return current?.workspace_id === workspaceId ? current : null;
  return latestCorpusEmbeddingSnapshot(
    current?.request_scope === next.request_scope ? current : null,
    next,
    workspaceId,
  );
}
