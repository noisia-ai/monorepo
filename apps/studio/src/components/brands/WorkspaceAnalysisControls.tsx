"use client";
import { UiChipRow } from "../ui/UiTag";
import { UiSheet, UiSection, UiStack } from "../ui/UiSheet";
import { UiButton, UiLinkButton } from "../ui/UiButton";

import { useEffect, useRef } from "react";

import { useTranslations } from "next-intl";
import { workspaceAnalysisErrorKey } from "@/lib/data-os/signal-workspace-analysis-ui";
import { isWorkspaceAdmissionAction, isWorkspaceIncrementalEditorialAction, type AnalysisScreen as WorkspaceAnalysisStatus } from "@/lib/data-os/workspace-analysis-screen";
import { workspaceAnalysisAssociationReceipt, workspaceAnalysisUpdateState, workspaceNumericReadinessMessage } from "@/lib/data-os/signal-workspace-analysis-update-ui";
import { WorkspaceInterpretationAdmissionControls } from "./WorkspaceInterpretationAdmissionControls";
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
  const t = useTranslations("AdminWorkspace.topics.analysis");
  const analysis = useWorkspaceAnalysis({ workspaceId, catalogVersion, disabled, initial });
  const refreshAnalysis=analysis.read;
  const refreshedFacets=useRef(facetsReceipt);
  useEffect(()=>{
    if(disabled||refreshedFacets.current===facetsReceipt)return;
    refreshedFacets.current=facetsReceipt;void refreshAnalysis();
  },[facetsReceipt,disabled,refreshAnalysis]);
  const status = analysis.data;
  const governedBudget = status?.decisions.governed;
  const hideLegacyActions = suppressLegacyActions && !governedBudget;
  const usesIncremental = status?.decisions.incremental;
  const run = status?.request_run ?? status?.active_run ?? status?.latest_run ?? null;
  const complete = status?.latest_complete ?? null;
  const admissionReceiptAlreadyVisible = status?.decisions.duplicate;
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
  const interpretedComplete = status?.decisions.complete;
  const noGroups = interpretedComplete && complete?.expected_interpretation_units === 0;
  const onComplete = useRef(onCompleted);
  onComplete.current = onCompleted;
  const onCatalog = useRef(onCatalogAvailable);
  onCatalog.current = onCatalogAvailable;
  const currentRun = status?.active_run ?? status?.latest_run;
  // The requested execution and the last saved catalog can both lag the live bar.
  const progressRun = status?.active_run ?? run;
  const materialization = currentRun?.status === "ready" ? null : currentRun?.materialization_progress;
  const recoverablePartialCatalog = status?.decisions.partial;
  const currentComplete = currentRun?.status === "ready" && currentRun.execution_id === complete?.execution_id;
  const catalogCount =
    currentComplete && (currentRun.materialization_pending || currentRun.materialization_error_code)
      ? null
      : currentComplete && currentRun.materialization_progress?.interpretation_complete
        ? currentRun.materialization_progress.topic_count
        : (complete?.materialized_topics ?? null);
  const catalogReceipt = status?.decisions.receipt_key;
  const refreshingCatalog = useRef<{ key: string; controller: AbortController } | null>(null);
  useEffect(() => () => { refreshingCatalog.current?.controller.abort(); refreshingCatalog.current = null; }, [workspaceId, status?.request_scope]);
  const notified = useRef<string | null>(null);
  const preflight = status?.preflight;
  const unknown = status?.decisions.unknown;
  const recoveryFailure = status?.decisions.recovery_failure;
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
          {progressRun?.fit_completed && progressRun.status !== "ready" ? (
            <p role="status">
              {t(materialization ? "fitCompleteProgressSaved" : "fitCompletePending")}
              {!materialization && progressRun.expected_interpretation_units > 0 ? (
                <>
                  {" "}
                  {t("interpretationProgress", {
                    done: progressRun.interpreted_units, total: progressRun.expected_interpretation_units
                  })}
                </>
              ) : null}
            </p>
          ) : null}
          {currentRun && materialization ? (
            <div role="status">
              <strong>{t("partialCatalog", { count: materialization.topic_count })}</strong>
              <p>{t("materializedProgress", {
                done: currentRun.interpreted_units, total: currentRun.expected_interpretation_units
              })}</p>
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
          {run && status?.decisions.has_receipt ? (
            <div data-analysis-receipt>
              {status.decisions.unknown_reservation ? (
                <p>{t("unknownAmount")}</p>
              ) : null}
              {status.decisions.terminal ? (
                <p>{t("terminalAmount")}</p>
              ) : null}
            </div>
          ) : null}
          {preflight?.state==="ready" && !preflight.provider_available ? <p>{t("noInterpretation")}</p> : null}
          {unknown ? (
            <p role="status">{t("unknown")}</p>
          ) : run?.status === "failed" ? (
            <p role="alert">{t(`errors.${workspaceAnalysisErrorKey(run.error_code ?? "failed", run.failure_cause_code)}`)}</p>
          ) : null}

          {status && analysis.pending && !status.decisions.recovery?.recorded ? (
            <p role="status">{analysis.accepted ? t("receipt") : t("pending")}</p>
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
                : run?.status==="failed" && analysis.canStart ? t("retry")
                : !unknown && !recoveryFailure && preflight?.state === "ready" && status?.decisions.start && !governedBudget ? t("startWithCap") : t("start")}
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
