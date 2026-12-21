"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { workspaceNumericAdmissionPoll } from "@/lib/data-os/signal-workspace-analysis-update-ui";
import { workspaceAnalysisStorageKey } from "@/lib/data-os/signal-workspace-analysis-ui";
import { isWorkspaceAdmissionAction, isWorkspaceIncrementalEditorialAction, validScreen, latestScreen, parseScreenPending,
  type AnalysisScreen, type ScreenPending, type ScreenRequest, type ScreenAdmission, type ScreenEditorial } from "@/lib/data-os/workspace-analysis-screen";

export function useWorkspaceAnalysis({ workspaceId, catalogVersion, disabled = false, initial = null }: {
  workspaceId: string; catalogVersion: string; disabled?: boolean; initial?: AnalysisScreen | null;
}) {
  const [snapshot, setSnapshot] = useState<AnalysisScreen | null>(() => initial ? latestScreen(null, initial, workspaceId) : null);
  const data = snapshot?.workspace_id === workspaceId ? snapshot : null;
  const current = useRef(data); current.current = data;
  const [pending, setPending] = useState<ScreenPending | null>(null);
  const pendingRef = useRef(pending); pendingRef.current = pending;
  const [acceptedKey,setAcceptedKey] = useState<string|null>(null);
  const [checkedKey, setCheckedKey] = useState<string | null>(null);
  const [reading, setReading] = useState(!data), [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const version = useRef(catalogVersion); version.current = catalogVersion;
  const [verifiedVersion, setVerifiedVersion] = useState<string | null>(data ? catalogVersion : null);
  const epoch = useRef(0);
  const reader = useRef<AbortController | null>(null), writer = useRef<AbortController | null>(null);
  const endpoint = `/api/data-os/signal/${encodeURIComponent(workspaceId)}/topics/analysis`;

  const forget = useCallback(() => {
    const old = pendingRef.current;
    if (old) try { sessionStorage.removeItem(workspaceAnalysisStorageKey(old.workspace_id, old.request_scope)); } catch { /* Read-only state remains available. */ }
    pendingRef.current = null; setPending(null); setAcceptedKey(null); setCheckedKey(null);
  }, []);
  const revoke = useCallback(() => {
    epoch.current++; reader.current?.abort(); writer.current?.abort();
    reader.current = null; writer.current = null;
    forget(); current.current = null; setSnapshot(null); setVerifiedVersion(null);
    setReading(false); setSubmitting(false); setError("forbidden");
  }, [forget]);
  const accept = useCallback((value: unknown, expectedVersion: string, confirmedKey?: string) => {
    if (!validScreen(value) || value.workspace_id !== workspaceId) throw new Error("load");
    if (current.current && current.current.request_scope !== value.request_scope) {
      epoch.current++; writer.current?.abort(); writer.current = null; forget(); setSubmitting(false);
    }
    const next = latestScreen(current.current, value, workspaceId);
    if (!next || next !== value) return;
    current.current = next; setSnapshot(next); setVerifiedVersion(expectedVersion);
    if (confirmedKey && confirmedKey === pendingRef.current?.key && next.decisions.recovery?.key === confirmedKey) {
      setCheckedKey(confirmedKey);
      const { confirmed } = next.decisions.recovery;
      if (confirmed) forget();
    }
    if (!pendingRef.current) {
      try {
        const saved = sessionStorage.getItem(workspaceAnalysisStorageKey(workspaceId, next.request_scope));
        const restored = saved ? parseScreenPending(JSON.parse(saved), workspaceId, next.request_scope) : null;
        if (restored) { pendingRef.current = restored; setPending(restored); setCheckedKey(null); }
      } catch { /* Never create a replacement request when storage cannot be read. */ }
    }
  }, [forget, workspaceId]);
  const read = useCallback(async (rejection?:string) => {
    reader.current?.abort(); const controller = new AbortController(); reader.current = controller;
    const ticket = epoch.current, expectedVersion = version.current;
    const request = pendingRef.current?.workspace_id === workspaceId ? pendingRef.current : null;
    setReading(true);
    try {
      const response = await fetch(endpoint + (request ? `?idempotency_key=${encodeURIComponent(request.key)}` : ""),
        { cache: "no-store", signal: controller.signal, headers: request ? { "X-Noisia-Pending-Action": JSON.stringify(request.body) } : {} });
      if (controller.signal.aborted || ticket !== epoch.current) return;
      if ([401, 403, 404].includes(response.status)) { revoke(); return; }
      if (!response.ok) throw new Error("load");
      const value: unknown = await response.json();
      if (controller.signal.aborted || ticket !== epoch.current || expectedVersion !== version.current) return;
      accept(value, expectedVersion, request?.key); setError(rejection ?? null);
    } catch { if (!controller.signal.aborted && ticket === epoch.current) setError("load"); }
    finally { if (reader.current === controller) { reader.current = null; setReading(false); } }
  }, [accept, endpoint, revoke, workspaceId]);

  useEffect(() => {
    const lifecycleEpoch = epoch;
    epoch.current++; reader.current?.abort(); writer.current?.abort(); reader.current = null; writer.current = null;
    pendingRef.current = null; setPending(null); setAcceptedKey(null); setCheckedKey(null);
    current.current = null; setSnapshot(null); setVerifiedVersion(null); setSubmitting(false); setError(null);
    return () => { lifecycleEpoch.current++; reader.current?.abort(); writer.current?.abort(); };
  }, [workspaceId]);
  useEffect(() => { void read(); }, [read, catalogVersion]);
  useEffect(() => {
    if (pending && pending.key !== checkedKey && !reading && !submitting && error !== "load") void read();
  }, [pending, checkedKey, reading, submitting, error, read]);
  const active = data?.active_run?.execution_id
    ?? (data?.latest_run?.materialization_pending ? data.latest_run.execution_id : null)
    ?? (data?.update?.has_pending_work ? data.update.numeric.execution_id : null)
    ?? data?.decisions.pending_execution;
  const admission = workspaceNumericAdmissionPoll(data?.numeric_readiness);
  const admissionKey = admission?.key, admissionKind = admission?.kind;
  const admissionReads = useRef({ key: "", count: 0 });
  useEffect(() => {
    if (admissionReads.current.key !== admissionKey) admissionReads.current = { key: admissionKey ?? "", count: 0 };
    if ((!active && !admissionKey) || error || submitting) return;
    let stopped = false, inFlight = false; let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      if (stopped || inFlight) return;
      inFlight = true;
      try {
        if (document.visibilityState === "visible") {
          if (!active && admissionKind === "bounded") {
            if (admissionReads.current.count >= 6) return;
            admissionReads.current.count++;
          }
          await read();
        }
      } finally { inFlight = false; if (!stopped && (active || admissionKind !== "bounded" || admissionReads.current.count < 6)) timer = setTimeout(() => void poll(), 4_000); }
    };
    const visible = () => { if (document.visibilityState === "visible") { clearTimeout(timer); void poll(); } };
    timer = setTimeout(() => void poll(), 4_000); document.addEventListener("visibilitychange", visible);
    return () => { stopped = true; clearTimeout(timer); document.removeEventListener("visibilitychange", visible); };
  }, [active, admissionKey, admissionKind, error, submitting, read]);

  const submit = useCallback(async (body: ScreenRequest, replay?: ScreenPending) => {
    const status = current.current;
    if (!status || writer.current || (disabled || version.current !== verifiedVersion) && body.action !== "revoke_interpretation" && body.action !== "revoke_incremental_editorial"
      && !(replay && (isWorkspaceAdmissionAction(body) || isWorkspaceIncrementalEditorialAction(body))) || error === "load") return;
    const request: ScreenPending = replay ?? { version: 1, workspace_id: workspaceId,
      request_scope: status.request_scope, key: crypto.randomUUID(), body };
    if (!parseScreenPending(request, workspaceId, status.request_scope)) { setError("request"); return; }
    try { sessionStorage.setItem(workspaceAnalysisStorageKey(workspaceId, status.request_scope), JSON.stringify(request)); }
    catch { setError("storage"); return; }
    pendingRef.current = request; setPending(request); setCheckedKey(null);
    const controller = new AbortController(); writer.current = controller;
    const ticket = epoch.current, expectedVersion = version.current;
    let rejection:string|undefined;
    setSubmitting(true); setError(null);
    try {
      const response = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json", "Idempotency-Key": request.key },
        body: JSON.stringify(request.body), signal: controller.signal });
      if (controller.signal.aborted || ticket !== epoch.current) return;
      if ([401, 403, 404].includes(response.status)) { revoke(); return; }
      const value: unknown = await response.json().catch(() => null);
      if (controller.signal.aborted || ticket !== epoch.current) return;
      if (!response.ok) {
        rejection=analysisRejection(response.status,value);
        if(rejection) forget();
        setError(rejection ?? "request");
      } else if(response.status===202 && request.body.action==="start" && value && typeof value==="object" && "accepted" in value && value.accepted===true){
        setAcceptedKey(request.key);
      } else if (expectedVersion === version.current) { accept(value, expectedVersion, request.key); }
    } catch { if (!controller.signal.aborted && ticket === epoch.current) setError("request"); }
    finally {
      if (writer.current === controller) { writer.current = null; setSubmitting(false); }
      if (!controller.signal.aborted && ticket === epoch.current) void read(rejection);
    }
  }, [accept, disabled, endpoint, error, forget, read, revoke, verifiedVersion, workspaceId]);

  const confirmed = pending && checkedKey === pending.key;
  const retryRun = pending && (pending.body.action === "retry_incremental_delivery" || pending.body.action === "retry_numeric" || isWorkspaceAdmissionAction(pending.body) || isWorkspaceIncrementalEditorialAction(pending.body)) ? null : confirmed ? data?.request_run ?? null : !pending ? data?.latest_run ?? null : null;
  const canRetry = !disabled && !submitting && !reading && error !== "load" && verifiedVersion === catalogVersion
    && Boolean(retryRun && (confirmed ? data?.decisions.retry_request : data?.decisions.retry_latest));
  const canRetryProgress = !disabled && !submitting && !reading && error !== "load" && verifiedVersion === catalogVersion
    && (!pending || Boolean(confirmed && pending.body.action !== "retry_numeric" && pending.body.action !== "retry_incremental_delivery" && !isWorkspaceAdmissionAction(pending.body) && !isWorkspaceIncrementalEditorialAction(pending.body) && data?.request_run))
    && Boolean(data?.decisions.retry_progress);
  const canRetryNumeric = !disabled && !submitting && !reading && error !== "load" && verifiedVersion === catalogVersion
    && (!pending || Boolean(confirmed && pending.body.action !== "retry_numeric" && pending.body.action !== "retry_incremental_delivery" && !isWorkspaceAdmissionAction(pending.body) && !isWorkspaceIncrementalEditorialAction(pending.body) && data?.request_run))
    && Boolean(data?.decisions.retry_numeric);
  const canRetryDelivery = !disabled && !submitting && !reading && error !== "load" && verifiedVersion === catalogVersion
    && (!pending || Boolean(confirmed && pending.body.action !== "retry_numeric" && pending.body.action !== "retry_incremental_delivery"
      && !isWorkspaceAdmissionAction(pending.body) && !isWorkspaceIncrementalEditorialAction(pending.body) && data?.request_run))
    && Boolean(data?.decisions.retry_delivery);
  const canStart = !disabled && !submitting && !reading && !pending && error !== "load" && verifiedVersion === catalogVersion
    && Boolean(data?.decisions.start);
  const canReplay = (!disabled || pending && (isWorkspaceAdmissionAction(pending.body) || isWorkspaceIncrementalEditorialAction(pending.body))) && !submitting && !reading && Boolean(confirmed && data && pending && error !== "load"
    && (verifiedVersion === catalogVersion || isWorkspaceAdmissionAction(pending.body) || isWorkspaceIncrementalEditorialAction(pending.body)) && data.decisions.recovery?.key === pending.key && data.decisions.recovery.can_replay);
  const start = useCallback(async () => {
    if (canStart && data?.decisions.start) await submit(data.decisions.start);
  }, [canStart, data, submit]);
  const retry = useCallback(async () => {
    if (canRetry && retryRun) await submit({ action: data?.global_receipt_replay?.execution_id === retryRun.execution_id
      ? "replay_global_consolidation" : "retry", run_id: retryRun.execution_id });
  }, [canRetry, data, retryRun, submit]);
  const retryProgress = useCallback(async () => {
    if (canRetryProgress && data?.latest_run) await submit({ action: "retry_progress", run_id: data.latest_run.execution_id });
  }, [canRetryProgress, data, submit]);
  const retryNumeric = useCallback(async () => {
    if (canRetryNumeric && data?.update) await submit({ action: "retry_numeric", run_id: data.update.numeric.execution_id });
  }, [canRetryNumeric, data, submit]);
  const retryDelivery = useCallback(async () => {
    if (canRetryDelivery && data?.update) await submit({ action: "retry_incremental_delivery", run_id: data.update.numeric.execution_id });
  }, [canRetryDelivery, data, submit]);
  const replay = useCallback(async () => {
    if (canReplay && pending) await submit(pending.body, pending);
  }, [canReplay, pending, submit]);
  const admissionIntentClear = !pending || Boolean(confirmed && !isWorkspaceAdmissionAction(pending.body)
    && pending.body.action !== "retry_numeric" && pending.body.action !== "retry_incremental_delivery" && !isWorkspaceIncrementalEditorialAction(pending.body) && data?.request_run);
  const admissionAvailable = !submitting && !reading && error !== "load" && admissionIntentClear;
  const canAuthorizeAdmission = admissionAvailable && !disabled && verifiedVersion === catalogVersion;
  const canRevokeAdmission = admissionAvailable && Boolean(data?.admission?.can_revoke);
  const submitAdmission = useCallback(async (body: ScreenAdmission) => {
    if (!data || !(body.action === "revoke_interpretation" ? canRevokeAdmission : canAuthorizeAdmission)
      || body.action === "authorize_interpretation" && body.limit_reference !== data.decisions.grant?.limit_reference) return;
    await submit(body);
  }, [canAuthorizeAdmission, canRevokeAdmission, data, submit]);
  const canSubmitIncremental = admissionAvailable && !disabled && verifiedVersion === catalogVersion;
  const canRevokeIncremental = admissionAvailable && Boolean(data?.incremental_editorial?.admission?.operation?.can_revoke);
  const submitIncremental = useCallback(async (body: ScreenEditorial) => {
    if (!data || !(body.action === "revoke_incremental_editorial" ? canRevokeIncremental : canSubmitIncremental)
      || (body.action === "begin_incremental_editorial" || body.action === "renew_incremental_editorial") && body.limit_reference !== data.decisions.editorial?.limit_reference
      || body.action === "prepare_incremental_editorial" && !data.decisions.can_prepare
      || body.action === "retry_incremental_editorial" && !data.decisions.retry_editorial) return;
    await submit(body);
  }, [canRevokeIncremental, canSubmitIncremental, data, submit]);
  return { data, pending, accepted: pending?.key===acceptedKey, reading, submitting, error, canStart, canRetry, canRetryProgress, canRetryNumeric, canRetryDelivery, canReplay,
    canAuthorizeAdmission, canRevokeAdmission, submitAdmission, canSubmitIncremental, canRevokeIncremental, submitIncremental,
    read, start, retry, retryProgress, retryNumeric, retryDelivery, replay, verified: verifiedVersion === catalogVersion };
}

// A proxy can return a structured body after a successful admission.
// Only explicit, pre-admission validation failures release a pending key.
const refused = new Set([
  "workspace_analysis_category_required","workspace_analysis_request_invalid",
  "workspace_analysis_interpretation_cap_invalid","idempotency_key_required",
  "workspace_engine_interpretation_admission_cap_or_deadline_invalid",
]);
export function analysisRejection(status:number, body:unknown) {
  if(![400,422].includes(status))return undefined;
  if(body && typeof body==="object" && "error" in body && typeof body.error==="string" && refused.has(body.error))
    return body.error;
  return undefined;
}
