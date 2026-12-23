"use client";

import { UiSection } from "@/components/ui/UiSheet";
import { UiButton } from "@/components/ui/UiButton";
import { useLocale, useTranslations } from "next-intl";
import { formatWorkspaceAdmissionExpiry } from "@/lib/data-os/signal-workspace-interpretation-admission-ui";
import type { AnalysisScreen as WorkspaceAnalysisStatus, ScreenAdmission as WorkspaceInterpretationAdmissionRequest } from "@/lib/data-os/workspace-analysis-screen";

export function WorkspaceInterpretationAdmissionControls({ status, canAuthorize, canRevoke, submitting, pendingRequest = null, receiptsAlreadyVisible = false, showAuthorization = true, onSubmit }: {
  status: WorkspaceAnalysisStatus; canAuthorize: boolean; canRevoke: boolean; submitting: boolean;
  pendingRequest?: WorkspaceInterpretationAdmissionRequest | null; receiptsAlreadyVisible?: boolean; showAuthorization?: boolean;
  onSubmit: (body: WorkspaceInterpretationAdmissionRequest) => Promise<unknown>;
}) {
  const t = useTranslations("AdminWorkspace.topics.analysis.admissionGrant"), locale = useLocale();
  const admission = status.admission;
  if (!admission || !admission.requires_authorization && !admission.current && !admission.request) return null;
  const deadline = formatWorkspaceAdmissionExpiry(admission.maximum_admission_not_after, admission.budget_timezone, locale);
  const body = status.decisions.grant;
  const blocked = admission.blocked_reason === "workspace_engine_interpretation_admission_forbidden" ? "permissionRequired"
    : admission.blocked_reason === "workspace_engine_inputs_stale" ? "inputsChanged"
      : admission.blocked_reason === "workspace_engine_interpretation_admission_cap_exceeded" ? "budgetUnavailable" : "unavailable";
  const enabled = Boolean(canAuthorize && body);
  return <UiSection><div className="admin-drawer-form" data-interpretation-admission={admission.current?.action ?? "none"}>
    <strong>{t("title")}</strong>
    {!receiptsAlreadyVisible ? <p className="admin-drawer-form__hint">{t("receipts")}
      {status.decisions.admission_terminal ? <> {t("terminal")}</> : null}</p> : null}
    {admission.current ? <p className="admin-drawer-form__hint">{t(admission.current.action === "revoke_interpretation" ? "revoked" : "recorded", {
      expiry: formatWorkspaceAdmissionExpiry(admission.current.admission_not_after, admission.current.budget_timezone, locale), zone: admission.current.budget_timezone
    })}</p> : null}
    {pendingRequest?.action === "authorize_interpretation" ? <p role="status">{t("pendingGrant", {
      expiry: formatWorkspaceAdmissionExpiry(pendingRequest.admission_not_after,
        pendingRequest.run_id.toLowerCase() === admission.execution_id.toLowerCase() ? admission.budget_timezone : "UTC", locale),
      zone: pendingRequest.run_id.toLowerCase() === admission.execution_id.toLowerCase() ? admission.budget_timezone : "UTC"
    })}</p> : pendingRequest?.action === "revoke_interpretation" ? <p role="status">{t("pendingStop")}</p> : null}
    {showAuthorization && admission.can_authorize && !pendingRequest ? <>
      <p className="admin-drawer-form__hint">{t("sameRun")}</p>
      <p>{t("cap")}</p>
      <p>{t("expires", { expiry: deadline, zone: admission.budget_timezone })}</p>
      <p className="admin-drawer-form__hint">{t("limits")}{" "}{t("partial")}</p>
      {!admission.provider_available ? <p role="status">{t("providerDisabled")}</p> : null}
      {!body && admission.provider_available ? <p className="workspace-form__error" role="alert">{t("invalidCap")}</p> : null}
      <div className="admin-form-actions"><UiButton variant="primary" type="button" disabled={!enabled || submitting}
        onClick={() => { if (body && enabled) void onSubmit(body); }}>{t("authorize")}</UiButton></div>
    </> : showAuthorization && admission.requires_authorization && !pendingRequest ? <p className="admin-drawer-form__hint" role="status">{t(blocked)}</p> : null}
    {admission.can_revoke && admission.current?.action === "authorize_interpretation" ? <>
      <p className="admin-drawer-form__hint">{t("stopEffect")}</p>
      <UiButton type="button" disabled={!canRevoke || submitting} onClick={() => { if (admission.current && canRevoke) void onSubmit({
        action: "revoke_interpretation", run_id: admission.execution_id, expected_admission_operation_id: admission.current.operation_id
      }); }}>{t("revoke")}</UiButton>
    </> : null}
  </div></UiSection>;
}
