"use client";
import { UiChipRow } from "../ui/UiTag";
import { UiSheet, UiSection, UiStack, UiProperties, UiProperty, UiDisclosure } from "../ui/UiSheet";
import { UiLabeledInput } from "../ui/UiField";
import { UiButton, UiLinkButton } from "../ui/UiButton";

import { useEffect, useRef } from "react";

import { useLocale, useTranslations } from "next-intl";
import { formatEmbeddingMicroUsd, parseEmbeddingCapMicroUsd } from "@/lib/data-os/workspace-corpus-embeddings-ui";
import { workspaceAnalysisUsesGovernedBudget, workspaceAnalysisCatalogReceiptKey, workspaceAnalysisErrorKey, workspaceAnalysisHasRecoverablePartialCatalog, workspaceAnalysisRecoveryFailure, workspaceAnalysisInterpretedComplete, workspaceAnalysisUnknown, workspaceAnalysisUsesIncremental, type WorkspaceAnalysisStatus } from "@/lib/data-os/signal-workspace-analysis-ui";
import { workspaceAnalysisAssociationReceipt, workspaceAnalysisUpdateState, workspaceNumericReadinessMessage } from "@/lib/data-os/signal-workspace-analysis-update-ui";
import { isWorkspaceAdmissionAction } from "@/lib/data-os/signal-workspace-interpretation-admission-ui";
import { WorkspaceInterpretationAdmissionControls } from "./WorkspaceInterpretationAdmissionControls";
import { isWorkspaceIncrementalEditorialAction, workspaceIncrementalEditorialHasReceipt } from "@/lib/data-os/signal-workspace-incremental-editorial-ui";
import { WorkspaceIncrementalEditorialControls } from "./WorkspaceIncrementalEditorialControls";
import { ClientBrandContextProcessingQuote } from "./ClientBrandContextProcessingQuote";
import { useWorkspaceAnalysis } from "./useWorkspaceAnalysis";

export function WorkspaceAnalysisControls({
  brandId,
  workspaceId,
  catalogVersion,
  disabled = false,
  suppressLegacyActions = false,
  initial = null,
  onCompleted,
  onCatalogAvailable,
  onAssociationsAvailable,
  signalHref,
  facetsReceipt,
}: {
  brandId: string;
  workspaceId: string;
  catalogVersion: string;
  disabled?: boolean;
  suppressLegacyActions?: boolean;
  onAssociationsAvailable?: (receipt: string) => unknown;
  signalHref?: string;
  initial?: WorkspaceAnalysisStatus | null;
  onCompleted?: () => unknown;
  onCatalogAvailable?: (signal: AbortSignal) => Promise<unknown>;
  facetsReceipt?: string | null;
}) {
  const t = useTranslations("AdminWorkspace.topics.analysis"), locale = useLocale();
  const analysis = useWorkspaceAnalysis({ workspaceId, catalogVersion, disabled, initial });
  const refreshAnalysis=analysis.read;
  const refreshedFacets=useRef(facetsReceipt);
  useEffect(()=>{
    if(disabled||refreshedFacets.current===facetsReceipt)return;
    refreshedFacets.current=facetsReceipt;void refreshAnalysis();
  },[facetsReceipt,disabled,refreshAnalysis]);
  const status = analysis.data;
  const governedBudget = workspaceAnalysisUsesGovernedBudget(status);
  const hideLegacyActions = suppressLegacyActions && !governedBudget;
  const usesIncremental = workspaceAnalysisUsesIncremental(status);
  const run = status?.request_run ?? status?.active_run ?? status?.latest_run ?? null;
  const complete = status?.latest_complete ?? null;
  // Deduplicate only identical receipts from the same execution; distinct or newer
  // admission amounts must stay visible alongside the historical run receipt.
  const admissionReceiptAlreadyVisible = Boolean(run && status?.admission
    && run.execution_id.toLowerCase() === status.admission.execution_id.toLowerCase()
    && run.claude_cost.settled_micro_usd === status.admission.confirmed_micro_usd
    && run.claude_cost.reserved_micro_usd === status.admission.reserved_micro_usd
    && run.claude_cost.terminal_reserved_micro_usd === status.admission.terminal_reserved_micro_usd
    && ((run.claude_cost.hard_cap_micro_usd ?? 0) > 0 || run.claude_cost.settled_micro_usd > 0
      || run.claude_cost.reserved_micro_usd > 0 || run.claude_cost.unknown_reserved_micro_usd > 0));
  const update = status?.update;
  const admission = status?.numeric_readiness;
  const admissionMessage = admission ? workspaceNumericReadinessMessage(admission) : null;
  const incrementalIntent = analysis.pending && isWorkspaceIncrementalEditorialAction(analysis.pending.body) ? analysis.pending.body : null;
  const deliveryReplay = Boolean(analysis.canReplay && analysis.pending?.body.action === "retry_incremental_delivery");
  const updateState = update ? analysis.error === "load" ? "unverified" : workspaceAnalysisUpdateState(update) : null;
  const associations = workspaceAnalysisAssociationReceipt(workspaceId, status?.request_scope ?? "", update);
  const onAssociations = useRef(onAssociationsAvailable);
  onAssociations.current = onAssociationsAvailable;
  const notifiedAssociations = useRef<string | null>(null);
  useEffect(() => {
    if (!associations || disabled || analysis.error || !analysis.verified || associations === notifiedAssociations.current) return;
    notifiedAssociations.current = associations;
    void onAssociations.current?.(associations);
  }, [associations, disabled, analysis.error, analysis.verified]);
  const interpretedComplete = workspaceAnalysisInterpretedComplete(complete);
  const noGroups = interpretedComplete && complete?.expected_interpretation_units === 0;
  const onComplete = useRef(onCompleted);
  onComplete.current = onCompleted;
  const onCatalog = useRef(onCatalogAvailable);
  onCatalog.current = onCatalogAvailable;
  const currentRun = status?.active_run ?? status?.latest_run;
  const materialization = currentRun?.status === "ready" ? null : currentRun?.materialization_progress;
  const recoverablePartialCatalog = workspaceAnalysisHasRecoverablePartialCatalog(currentRun);
  const currentComplete = currentRun?.status === "ready" && currentRun.execution_id === complete?.execution_id;
  const catalogCount =
    currentComplete && (currentRun.materialization_pending || currentRun.materialization_error_code)
      ? null
      : currentComplete && currentRun.materialization_progress?.interpretation_complete
        ? currentRun.materialization_progress.topic_count
        : (complete?.materialized_topics ?? null);
  const catalogReceipt = workspaceAnalysisCatalogReceiptKey(status);
  const refreshingCatalog = useRef<{ key: string; controller: AbortController } | null>(null);
  useEffect(() => () => { refreshingCatalog.current?.controller.abort(); refreshingCatalog.current = null; }, [workspaceId, status?.request_scope]);
  const notified = useRef<string | null>(null);
  const money = (value: number) => formatEmbeddingMicroUsd(String(value), locale);
  const preflight = status?.preflight;
  const unknown = workspaceAnalysisUnknown(status);
  const recoveryFailure = workspaceAnalysisRecoveryFailure(status);
  const selectedCap = parseEmbeddingCapMicroUsd(analysis.cap);
  const capNumber = selectedCap !== null && BigInt(selectedCap) <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(selectedCap) : null;
  useEffect(() => {
    if (!catalogReceipt || disabled || analysis.error || !analysis.verified
      || notified.current === catalogReceipt || refreshingCatalog.current?.key === catalogReceipt) return;
    const callback = onCatalog.current ?? (complete ? onComplete.current : undefined);
    if (!callback) return;
    refreshingCatalog.current?.controller.abort();
    const controller = new AbortController();
    refreshingCatalog.current = { key: catalogReceipt, controller };
    void Promise.resolve().then(() => callback(controller.signal)).then(() => {
      if (!controller.signal.aborted) notified.current = catalogReceipt;
    })
      .catch(() => {
        /* The catalog owner reports failures and keeps the last readable catalog. */
      })
      .finally(() => { if (refreshingCatalog.current?.key === catalogReceipt) refreshingCatalog.current = null; });
  }, [catalogReceipt, complete, disabled, analysis.error, analysis.verified, status?.observed_at]);

  return (
    <UiSheet label={t("title")}>
      <UiSection
        title={t(hideLegacyActions ? "legacyTitle" : "title")}
        description={t(hideLegacyActions ? "legacyBody" : "body")}
      >
        <UiStack>
          {!status && analysis.reading ? <p role="status">{t("loading")}</p> : null}
          {admission && admissionMessage ? (
            <div role="status" data-numeric-readiness={admission.state}>
              <strong>{t("admission.title")}</strong>
              <p>{analysis.error === "load" ? t("update.unverified") : t(`admission.${admissionMessage}`)}</p>
              {["prepareText", "prepareAnalysis", "waiting_preparation", "waiting_embeddings"].includes(admissionMessage) ? (
                <UiLinkButton href={`/go/brand/${encodeURIComponent(brandId)}/data/mentions#corpus-readiness`}>
                  {t("openData")}
                </UiLinkButton>
              ) : null}
              {["prepareText", "prepareAnalysis"].includes(admissionMessage) ? (
                <p>{t("admission.paidPreparation")}</p>
              ) : null}
            </div>
          ) : null}
          {update && updateState ? (
            <div role="status" data-analysis-update={updateState}>
              <strong>{t(`update.${updateState}`)}</strong>
              {updateState === "numeric" ? (
                <div>
                  <progress aria-label={t("update.numeric")} max={100} value={update.numeric.progress} />
                  <span>{update.numeric.progress}%</span>
                </div>
              ) : updateState === "projecting" && update.projection ? (
                <p>
                  {t("update.rootProgress", { done: update.projection.processed_roots, total: update.projection.expected_roots })}
                </p>
              ) : null}
              {updateState === "failed" ? (
                <p role="alert">
                  {t(update.numeric.status === "failed"
          ? "update.failureNumeric" : update.delivery?.phase === "derivation" ? "update.failureDerivation"
          : update.delivery?.phase === "projection" || update.projection?.status === "failed" ? "update.failureProjection" : "update.failureDerivation")}
                </p>
              ) : null}
              {analysis.canRetryDelivery || deliveryReplay ? (
                <>
                  <p>{t("update.retryDeliveryBody")}</p>
                  <UiButton
                    variant="primary"
                    type="button"
                    onClick={() => void (deliveryReplay ? analysis.replay() : analysis.retryDelivery())}
                  >
                    {t("update.retryDelivery")}
                  </UiButton>
                </>
              ) : null}
              {update.serving ? (
                <>
                  {updateState !== "ready" ? <p>{t("update.previousServing")}</p> : null}
                  {update.serving.interpretation_coverage ? (
                    <p>
                      {t("update.interpretation", {
            done: update.serving.interpretation_coverage.interpreted_unit_count,
            total: update.serving.interpretation_coverage.expected_unit_count
          })}
                    </p>
                  ) : null}
                  {update.serving.discovery_coverage && update.serving.discovery_coverage.pending_roots > 0 ? (
                    <p>
                      {t("update.discoveryPending", { count: update.serving.discovery_coverage.pending_roots })}
                    </p>
                  ) : null}
                  {signalHref ? (
                    <UiLinkButton href={signalHref}>{t("update.openSignal")}</UiLinkButton>
                  ) : null}
                </>
              ) : (
                <p>{t("update.noServing")}</p>
              )}
            </div>
          ) : null}
          {status?.incremental_editorial ? (
            <WorkspaceIncrementalEditorialControls status={status}
        canSubmit={analysis.canSubmitIncremental} canRevoke={analysis.canRevokeIncremental} submitting={analysis.submitting}
        pendingRequest={incrementalIntent} canReplay={Boolean(incrementalIntent && analysis.canReplay)} onReplay={analysis.replay} onSubmit={analysis.submitIncremental} />
          ) : null}
          {preflight && preflight.state !== "ready" ? (
            <p role="status">
              {update ? <>{t("update.newAnalysis")} </> : null}
              {t(preflight.state)}
              {preflight.state !== "missing_context" ? (
                <>
                  {" "}
                  <UiLinkButton href={`/go/brand/${encodeURIComponent(brandId)}/data/mentions#corpus-readiness`}>
                    {t("openData")}
                  </UiLinkButton>
                </>
              ) : null}
            </p>
          ) : null}
          {update && run ? <strong>{t("update.editorial")}</strong> : null}
          {status?.execution_mode === "operator_cli" ? <p role="status">{t("operatorCli")}</p> : null}
          {status?.active_run ? (
            <div role="status">
              <span>{t(`phases.${status.active_run.phase}`)}</span>
              <progress aria-label={t(`phases.${status.active_run.phase}`)} max={100} value={status.active_run.progress} />
              <strong>{status.active_run.progress}%</strong>
            </div>
          ) : null}
          {run?.fit_completed && run.status !== "ready" ? (
            <p role="status">
              {t(materialization ? "fitCompleteProgressSaved" : "fitCompletePending")}
              {!materialization && run.expected_interpretation_units > 0 ? (
                <>
                  {" "}
                  {t("interpretationProgress", {
          done: run.interpreted_units, total: run.expected_interpretation_units
        })}
                </>
              ) : null}
            </p>
          ) : null}
          {materialization ? (
            <div role="status">
              <strong>{t("partialCatalog", { count: materialization.topic_count })}</strong>
              <p>{t("materializedProgress", { done: materialization.interpreted_unit_count, total: materialization.expected_interpretation_unit_count })}</p>
              <p>
                {recoverablePartialCatalog ? t("failedPartialCatalog")
          : !materialization.interpretation_complete ? t("partialCoverage") : t("classificationCoverage")}
                {disabled ? <> {t("catalogRefreshDeferred")}</> : null}
              </p>
            </div>
          ) : status?.latest_run?.materialization_pending ? (
            <p role="status">{t("catalogUpdating")}</p>
          ) : null}
          {currentRun?.materialization_error_code ? <p role="alert">{t("catalogSaveFailed")}</p> : null}
          {complete ? (
            <p role="status">
              <strong>{t(complete.result_kind === "insufficient_population" ? "insufficient" : noGroups ? "noGroups" : interpretedComplete ? "completed" : "computed")}</strong>{" "}
              {t(complete.result_kind === "insufficient_population" ? "insufficientBody" : noGroups ? "noGroupsBody" : interpretedComplete ? "completedBody" : "computedBody")}
              {interpretedComplete && complete.result_kind !== "insufficient_population" && catalogCount !== null ? (
                <> {t("catalogTopics", { count: catalogCount })}</>
              ) : null}
              {status?.active_run ? (
                <> {t("previous")}</>
              ) : !complete.is_current ? (
                <> {t("outdated")}</>
              ) : null}
            </p>
          ) : null}
          {analysis.error === "load" && status ? <p role="status">{t("unverified")}</p> : null}
          {run && ((run.claude_cost.hard_cap_micro_usd ?? 0) > 0 || run.claude_cost.settled_micro_usd > 0 || run.claude_cost.reserved_micro_usd > 0 || run.claude_cost.unknown_reserved_micro_usd > 0) ? (
            <div data-analysis-receipt>
              <UiProperties>
                {run.claude_cost.hard_cap_micro_usd !== null ? (
                  <UiProperty label={t("receiptLabels.cap")}>
                    {money(run.claude_cost.hard_cap_micro_usd)}
                  </UiProperty>
                ) : null}
                <UiProperty label={t("receiptLabels.confirmed")}>
                  {money(run.claude_cost.settled_micro_usd)}
                </UiProperty>
                <UiProperty label={t("receiptLabels.reserved")}>
                  {money(run.claude_cost.reserved_micro_usd)}
                </UiProperty>
              </UiProperties>
              {run.claude_cost.unknown_reserved_micro_usd > 0 ? (
                <p>{t("unknownAmount", { amount: money(run.claude_cost.unknown_reserved_micro_usd) })}</p>
              ) : null}
              {run.claude_cost.terminal_reserved_micro_usd > 0 ? (
                <p>{t("terminalAmount", { amount: money(run.claude_cost.terminal_reserved_micro_usd) })}</p>
              ) : null}
            </div>
          ) : null}
          {!hideLegacyActions && !usesIncremental && preflight?.state === "ready" && !analysis.pending && !status?.active_run && !unknown && !recoveryFailure && !update?.has_pending_work ? (
            <>
              <p>
                {preflight.cost.claude.advisory_estimate ? (
                  t("estimateAdvisory", { amount: money(preflight.cost.claude.advisory_estimate.estimated_micro_usd), roots: preflight.cost.claude.advisory_estimate.roots, groups: preflight.cost.claude.advisory_estimate.assumed_groups })
                ) : preflight.cost.claude.estimated_upper_micro_usd === null ? (
                  <>
                    {t("estimateUnknown")}
                    {capNumber !== null && capNumber > 0 ? (
                      <> {t("spendingLimit", { amount: money(capNumber) })}</>
                    ) : null}
                  </>
                ) : (
                  t("estimate", { amount: money(preflight.cost.claude.estimated_upper_micro_usd) })
                )}
                {governedBudget && preflight.cost.claude.maximum_cap_micro_usd !== null ? (
                  <> {t("spendingLimit", { amount: money(preflight.cost.claude.maximum_cap_micro_usd) })}</>
                ) : null}
                {!preflight.cost.claude.provider_available ? <> {t("noInterpretation")}</> : null}
              </p>
              {preflight.cost.voyage.estimated_upper_micro_usd > 0 ? (
                <p>
                  {t("voyageEstimate", {
          amount: money(preflight.cost.voyage.estimated_upper_micro_usd)
        })}
                </p>
              ) : null}
              {preflight.cost.claude.provider_available && !governedBudget ? (
                <UiDisclosure title={t("changeCap")}>
                  {!governedBudget ? (
                    <UiLabeledInput
                      label={t("cap", { amount: money(preflight.cost.claude.maximum_cap_micro_usd ?? 0) })}
                      inputMode="decimal"
                      value={analysis.cap}
                      disabled={disabled || analysis.submitting}
                      onChange={analysis.setCap}
                    />
                  ) : null}
                </UiDisclosure>
              ) : null}
            </>
          ) : null}
          {unknown ? (
            <p role="status">{t("unknown")}</p>
          ) : run?.status === "failed" ? (
            <p role="alert">{t(`errors.${workspaceAnalysisErrorKey(run.error_code ?? "failed")}`)}</p>
          ) : null}

          {status && analysis.pending && (isWorkspaceIncrementalEditorialAction(analysis.pending.body) ? !workspaceIncrementalEditorialHasReceipt(status, analysis.pending.body) : isWorkspaceAdmissionAction(analysis.pending.body) ? !status?.admission?.request : analysis.pending.body.action === "retry_incremental_delivery" ? !status?.update?.request_delivery : analysis.pending.body.action === "retry_numeric" ? !status?.update?.request_numeric : !status?.request_run) ? (
            <p role="status">{t("pending")}</p>
          ) : null}
          {analysis.error ? (
            <p role="alert">{t(`errors.${workspaceAnalysisErrorKey(analysis.error)}`)}</p>
          ) : null}
          {disabled ? <p>{t("saveFirst")}</p> : status && !status.can_execute ? <p>{t("readOnly")}</p> : null}
          {analysis.canRetry && status?.global_receipt_replay?.execution_id === run?.execution_id ? (
            <p>{t("paidGlobalReplay")}</p>
          ) : null}
          {analysis.canRetry && run?.transport_recovery_eligible ? <p>{t("transportRetry")}</p> : null}
          {analysis.canRetryNumeric ||
          (analysis.canReplay && analysis.pending?.body.action === "retry_numeric") ? (
            <p>{t("update.retryBody")}</p>
          ) : null}
          <UiChipRow>
            {analysis.canRetryNumeric ? (
              <UiButton variant="primary" type="button" onClick={() => void analysis.retryNumeric()}>
                {t("update.retry")}
              </UiButton>
            ) : null}
            {analysis.canRetryProgress ? (
              <UiButton type="button" onClick={() => void analysis.retryProgress()}>
                {t("retryCatalogSave")}
              </UiButton>
            ) : null}
            {analysis.canRetry && !hideLegacyActions ? (
              <UiButton variant="primary" type="button" onClick={() => void analysis.retry()}>
                {t("retry")}
              </UiButton>
            ) : analysis.canReplay && !deliveryReplay && !incrementalIntent ? (
              <UiButton variant="primary" type="button" onClick={() => void analysis.replay()}>
                {t(analysis.pending && isWorkspaceAdmissionAction(analysis.pending.body) ? "admissionGrant.replay" : analysis.pending?.body.action === "retry_incremental_delivery" ? "update.retryDelivery" : analysis.pending?.body.action === "retry_numeric" ? "update.retry" : analysis.pending?.body.action === "retry_progress" ? "retryCatalogSave" : "resend")}
              </UiButton>
            ) : !usesIncremental && !hideLegacyActions ? (
              <UiButton
                variant="primary"
                type="button"
                disabled={!analysis.canStart}
                onClick={() => void analysis.start()}
              >
                {analysis.submitting ? t("submitting")
                : !unknown && !recoveryFailure && preflight?.state === "ready" && capNumber !== null && capNumber > 0 ? t("startWithCap", { amount: money(capNumber) }) : t("start")}
              </UiButton>
            ) : null}
            <UiButton
              type="button"
              disabled={analysis.reading || analysis.submitting}
              onClick={() => void analysis.read()}
            >
              {t(analysis.pending ? "recover" : "refresh")}
            </UiButton>
          </UiChipRow>
          {status?.admission && !run?.native_interpretation_retry_eligible &&
          (!hideLegacyActions || status.admission.current?.action === "authorize_interpretation" ||
            (analysis.pending && isWorkspaceAdmissionAction(analysis.pending.body))) ? (
            <WorkspaceInterpretationAdmissionControls
        status={status} canAuthorize={analysis.canAuthorizeAdmission && !hideLegacyActions}
        canRevoke={analysis.canRevokeAdmission} submitting={analysis.submitting} receiptsAlreadyVisible={admissionReceiptAlreadyVisible}
        showAuthorization={!hideLegacyActions}
        pendingRequest={analysis.pending && isWorkspaceAdmissionAction(analysis.pending.body) ? analysis.pending.body : null} onSubmit={analysis.submitAdmission} />
          ) : null}
          {status && preflight?.state === "missing_context" ? (
            <ClientBrandContextProcessingQuote workspaceId={workspaceId}
        variant="full" prototypeOnly authorizeFromEndpoint disabled={disabled || analysis.submitting}
        refreshSignal={catalogVersion} onAuthorizationAccepted={() => void analysis.read()}
        onProcessingCompleted={() => void analysis.read()} />
          ) : null}
        </UiStack>
      </UiSection>
    </UiSheet>
  );
}
