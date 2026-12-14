"use client";
import { UiSection, UiStack, UiProperty, UiProperties } from "../ui/UiSheet";
import { UiChipRow, UiTag } from "../ui/UiTag";
import { UiNotice } from "../ui/UiFeedback";
import { Button as UiButton } from "../ui/primitives/button";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowClockwise } from "@phosphor-icons/react";
import { useLocale, useTranslations } from "next-intl";

import {
  clientBrandContextReconciliationAwaitingSettlementV1,
  clientBrandContextReconciliationCycleV1,
  clientBrandContextReconciliationRetryDelayV1,
  clientBrandContextProcessingCanRetrySemanticV1,
  clientBrandContextProcessingCanConfirmV1,
  clientBrandContextProcessingConfirmationV1,
  clientBrandContextProcessingNeedsExplicitRenewalV1,
  clientBrandContextProcessingPollDelayV1,
  clientBrandContextProcessingPollingCheckpointV1,
  clientBrandContextProcessingRequestV1,
  clientBrandContextProcessingViewForWorkspaceV1,
  clientBrandContextProcessingViewFromQuoteV1,
  latestClientBrandContextProcessingViewV1,
  validClientBrandContextProcessingQuoteViewV1,
  validClientBrandContextProcessingPollingCheckpointV1,
  validClientBrandContextProcessingViewV1,
  type ClientBrandContextProcessingConfirmationV1,
  type ClientBrandContextProcessingPendingRequestV1,
  type ClientBrandContextProcessingQuoteViewV1,
  type ClientBrandContextReconciliationCycleV1,
  type ClientBrandContextProcessingViewV1,
} from "@/lib/data-os/client-brand-context-processing-quote";
import { formatClientProcessingMicroUsdV1 } from "@/lib/data-os/signal-processing-policy-ui";

type ErrorState = "load" | "request" | "forbidden" | null;
type ReconciliationState = "idle" | "checking" | "waiting" | "retrying" | "exhausted";
type Authorization = (request: {
  idempotencyKey: string;
  body: ClientBrandContextProcessingConfirmationV1;
}) => Promise<unknown>;
const pollingCheckpointKey = (workspaceId: string) => `noisia:brand-context-polling:v1:${workspaceId}`;

function initialProcessingView(value: ClientBrandContextProcessingViewV1 | ClientBrandContextProcessingQuoteViewV1 | null,
  workspaceId: string) {
  if (validClientBrandContextProcessingViewV1(value)) return clientBrandContextProcessingViewForWorkspaceV1(value, workspaceId);
  if (validClientBrandContextProcessingQuoteViewV1(value) && value.workspace_id === workspaceId)
    return clientBrandContextProcessingViewFromQuoteV1(value);
  return null;
}

export function ClientBrandContextProcessingQuote({ workspaceId, variant = "full", refreshSignal,
  initial = null, authorize, authorizeFromEndpoint = false, prototypeOnly = false, disabled = false,
  allowCompactAuthorization = false, onAuthorizationAccepted, onProcessingCompleted, onAccessDenied }: {
  workspaceId: string;
  variant?: "full" | "compact";
  refreshSignal?: string;
  initial?: ClientBrandContextProcessingViewV1 | ClientBrandContextProcessingQuoteViewV1 | null;
  /** Dependency injection remains available for isolated UI tests. */
  authorize?: Authorization;
  authorizeFromEndpoint?: boolean;
  /** Topics can prepare their current guides without starting a Claude stage. */
  prototypeOnly?: boolean;
  /** Brand OS embeds the initial bounded authorization without duplicating a full page section. */
  allowCompactAuthorization?: boolean;
  disabled?: boolean;
  onAuthorizationAccepted?: () => void;
  onProcessingCompleted?: () => void;
  onAccessDenied?: () => void;
}) {
  const t = useTranslations("ClientBrandContextProcessing");
  const locale = useLocale();
  const initialView = initialProcessingView(initial, workspaceId);
  const [view, setView] = useState<ClientBrandContextProcessingViewV1 | null>(initialView);
  const [loading, setLoading] = useState(initialView === null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<ErrorState>(null);
  const [expired, setExpired] = useState(false);
  const [reconciliationState, setReconciliationState] = useState<ReconciliationState>("idle");
  const [reconciliationRevision, setReconciliationRevision] = useState(0);
  const request = useRef<AbortController | null>(null);
  const scope = useRef(0);
  const submission = useRef(false);
  const requestKey = useRef<ClientBrandContextProcessingPendingRequestV1 | null>(null);
  const reconciliation = useRef<ClientBrandContextReconciliationCycleV1 | null>(null);
  const pollingAttempts = useRef(0);
  const pollingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const completed = useRef(false);
  const completedCallback = useRef(onProcessingCompleted); completedCallback.current = onProcessingCompleted;
  const denied = useRef(onAccessDenied); denied.current = onAccessDenied;
  const previousWorkspace = useRef<string | null>(null);
  const endpoint = `/api/data-os/signal/${encodeURIComponent(workspaceId)}/brand-context/processing-quote`;
  const reconciliationEndpoint = `/api/data-os/signal/${encodeURIComponent(workspaceId)}/semantic-context/reconcile`;
  const submitAuthorization: Authorization | undefined = authorize ?? (authorizeFromEndpoint
    ? async ({ idempotencyKey, body }) => {
      const response = await fetch(endpoint, { method: "POST", cache: "no-store",
        headers: { "Content-Type": "application/json", "Idempotency-Key": idempotencyKey },
        body: JSON.stringify(body) });
      const result: unknown = await response.json();
      if (!response.ok) throw new Error("brand_context_processing_request_failed");
      return result;
    } : undefined);

  const read = useCallback(async () => {
    request.current?.abort();
    const controller = new AbortController(); request.current = controller;
    const currentScope = ++scope.current;
    setLoading(true); setError(null);
    try {
      const response = await fetch(endpoint, { cache: "no-store", signal: controller.signal });
      if (controller.signal.aborted || currentScope !== scope.current) return;
      if ([401, 403, 404].includes(response.status)) {
        try { sessionStorage.removeItem(pollingCheckpointKey(workspaceId)); } catch { /* Storage is optional. */ }
        setView(null); setExpired(false); setError("forbidden"); denied.current?.(); return;
      }
      const body: unknown = await response.json();
      if (controller.signal.aborted || currentScope !== scope.current) return;
      if (!response.ok) throw new Error();
      const next = validClientBrandContextProcessingViewV1(body) ? body
        : validClientBrandContextProcessingQuoteViewV1(body) ? clientBrandContextProcessingViewFromQuoteV1(body) : null;
      if (!next || next.workspace_id !== workspaceId) throw new Error();
      setView(previous => latestClientBrandContextProcessingViewV1(previous, next, workspaceId));
      if (next.operation?.request_observed) requestKey.current = null;
      setExpired(false);
    } catch {
      if (!controller.signal.aborted && currentScope === scope.current) setError("load");
    } finally {
      if (!controller.signal.aborted && currentScope === scope.current) setLoading(false);
    }
  }, [endpoint, workspaceId]);

  useEffect(() => {
    const previousWorkspaceId = previousWorkspace.current;
    const workspaceChanged = previousWorkspaceId !== workspaceId;
    previousWorkspace.current = workspaceId;
    scope.current += 1; request.current?.abort();
    if (workspaceChanged) {
      if (previousWorkspaceId) {
        try { sessionStorage.removeItem(pollingCheckpointKey(previousWorkspaceId)); }
        catch { /* Storage is optional. */ }
      }
      setView(initialProcessingView(initial, workspaceId));
      setExpired(false); setError(null); setSubmitting(false); submission.current = false; requestKey.current = null;
      reconciliation.current = null; pollingAttempts.current = 0; setReconciliationState("idle");
    }
    void read();
    return () => { scope.current += 1; request.current?.abort(); };
  }, [initial, read, refreshSignal, workspaceId]);

  const current = clientBrandContextProcessingViewForWorkspaceV1(view, workspaceId);
  useEffect(() => {
    const ready = current?.operation?.state === "completed";
    if (ready && !completed.current) { completed.current = true; completedCallback.current?.(); }
    else if (!ready) completed.current = false;
  }, [current?.operation?.state]);
  const sourceStale = current?.operation?.state === "stale" || current?.status === "brand_context_outdated";
  const needsSourceReconciliation = sourceStale && current?.can_start !== true;
  useEffect(() => {
    if (!needsSourceReconciliation) { reconciliation.current = null; return; }
    const cycle = clientBrandContextReconciliationCycleV1(reconciliation.current, workspaceId,
      () => crypto.randomUUID());
    reconciliation.current = cycle;
    const delay = clientBrandContextReconciliationRetryDelayV1(cycle.attempts);
    if (delay === null) { setReconciliationState("exhausted"); return; }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      reconciliation.current = { ...cycle, attempts: cycle.attempts + 1 };
      setReconciliationState("checking");
      void (async () => {
        let retry = true;
        try {
          const response = await fetch(reconciliationEndpoint, {
            method: "POST", cache: "no-store", signal: controller.signal,
            headers: { "Content-Type": "application/json", "Idempotency-Key": cycle.idempotencyKey },
            body: JSON.stringify({ reason: "operator_requested_reconciliation",
              preparation: { idempotency_key: cycle.idempotencyKey } })
          });
          const body: unknown = await response.json().catch(() => null);
          if (controller.signal.aborted) return;
          const awaitingSettlement = clientBrandContextReconciliationAwaitingSettlementV1(body);
          if (!response.ok && !awaitingSettlement && response.status < 500
            && ![408, 425, 429].includes(response.status)) {
            retry = false; setReconciliationState("exhausted"); return;
          }
          if (awaitingSettlement) {
            // The server acknowledged this free reconciliation. A later check is
            // a new command, while transport retries of this request keep its key.
            reconciliation.current = clientBrandContextReconciliationCycleV1(reconciliation.current,
              workspaceId, () => crypto.randomUUID(), true);
            setReconciliationState("waiting");
          } else setReconciliationState(response.ok ? "checking" : "retrying");
          await read();
        } catch {
          if (!controller.signal.aborted) setReconciliationState("retrying");
        } finally {
          if (!controller.signal.aborted && retry) setReconciliationRevision(value => value + 1);
        }
      })();
    }, delay);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [read, reconciliationEndpoint, reconciliationRevision, needsSourceReconciliation, workspaceId]);
  useEffect(() => {
    const delay = clientBrandContextProcessingPollDelayV1(current, pollingAttempts.current);
    if (delay === null) {
      if (!current?.operation || !["queued", "running", "recovering"].includes(current.operation.state))
        pollingAttempts.current = 0;
      return;
    }
    pollingTimer.current = setTimeout(() => {
      pollingTimer.current = null;
      pollingAttempts.current += 1;
      void read();
    }, delay);
    return () => {
      if (pollingTimer.current) clearTimeout(pollingTimer.current);
      pollingTimer.current = null;
    };
  }, [current, read]);
  useEffect(() => {
    if (!current) return;
    const checkpoint = clientBrandContextProcessingPollingCheckpointV1(current);
    try {
      if (checkpoint) sessionStorage.setItem(pollingCheckpointKey(workspaceId), JSON.stringify(checkpoint));
      else sessionStorage.removeItem(pollingCheckpointKey(workspaceId));
    } catch { /* Polling remains available in memory when storage is unavailable. */ }
  }, [current, workspaceId]);
  useEffect(() => {
    const resumePolling = () => {
      if (document.visibilityState !== "visible") {
        if (pollingTimer.current) clearTimeout(pollingTimer.current);
        pollingTimer.current = null;
        return;
      }
      let durable = false;
      try {
        const raw = sessionStorage.getItem(pollingCheckpointKey(workspaceId));
        durable = raw !== null
          && validClientBrandContextProcessingPollingCheckpointV1(JSON.parse(raw), workspaceId);
      } catch { /* The current in-memory view can still resume polling. */ }
      if (!clientBrandContextProcessingPollingCheckpointV1(current) && !durable) return;
      if (pollingTimer.current) clearTimeout(pollingTimer.current);
      pollingTimer.current = null; pollingAttempts.current = 0;
      void read();
    };
    document.addEventListener("visibilitychange", resumePolling);
    return () => document.removeEventListener("visibilitychange", resumePolling);
  }, [current, read, workspaceId]);
  useEffect(() => {
    if (!current?.quote || current.operation
      && !["awaiting_authorization", "guides_pending", "stale", "failed"].includes(current.operation.state)) return;
    const remaining = Date.parse(current.quote.expires_at) - Date.now();
    if (remaining <= 0) { setExpired(true); return; }
    const timer = setTimeout(() => setExpired(true), remaining + 25);
    return () => clearTimeout(timer);
  }, [current]);

  async function confirm() {
    if (disabled || !submitAuthorization || submission.current || !current || !clientBrandContextProcessingCanConfirmV1(current)) return;
    const pending = clientBrandContextProcessingRequestV1(requestKey.current, current, () => crypto.randomUUID());
    requestKey.current = pending; submission.current = true; setSubmitting(true); setError(null);
    const currentScope = scope.current;
    try {
      const result = await submitAuthorization({ idempotencyKey: pending.key,
        body: clientBrandContextProcessingConfirmationV1(pending) });
      if (currentScope !== scope.current) return;
      if (!validClientBrandContextProcessingViewV1(result) || result.workspace_id !== workspaceId) throw new Error();
      setView(previous => latestClientBrandContextProcessingViewV1(previous, result, workspaceId));
      if (result.operation?.request_observed) requestKey.current = null;
      onAuthorizationAccepted?.();
    } catch { if (currentScope === scope.current) setError("request"); }
    finally { submission.current = false; if (currentScope === scope.current) setSubmitting(false); }
  }

  function refresh() {
    if (!needsSourceReconciliation) {
      if (pollingTimer.current) clearTimeout(pollingTimer.current);
      pollingTimer.current = null; pollingAttempts.current = 0; void read(); return;
    }
    reconciliation.current = null;
    setReconciliationState("checking");
    setReconciliationRevision(value => value + 1);
  }

  const displayState = expired ? "temporarily_unavailable" : current?.operation?.state ?? current?.status;
  const needsExplicitRenewal = clientBrandContextProcessingNeedsExplicitRenewalV1(current);
  const canRetrySemantic = clientBrandContextProcessingCanRetrySemanticV1(current);
  const failedWithoutAction = current?.operation?.state === "failed" && !needsExplicitRenewal && !canRetrySemantic;
  const statusState =
    displayState === "completed"
      ? "positive"
      : displayState === "temporarily_unavailable" || displayState === "failed"
        ? "neutral"
        : "warning";
  const showAmounts = Boolean(current?.quote && (!expired || current.operation) && !failedWithoutAction);
  const showConfirmation =
    (variant === "full" || allowCompactAuthorization) &&
    Boolean(
      submitAuthorization &&
        clientBrandContextProcessingCanConfirmV1(current) &&
        (!prototypeOnly ||
          (current?.operation &&
            ["guides_pending", "awaiting_authorization"].includes(current.operation.state))),
    );
  const canConfirm = Boolean(
    !disabled && submitAuthorization && clientBrandContextProcessingCanConfirmV1(current, submitting),
  );
  const money = (value: string | null) =>
    value === null ? t("noStrictMaximum") : formatClientProcessingMicroUsdV1(value, locale);
  const expiry = current?.quote?.expires_at
    ? new Intl.DateTimeFormat(locale, {
        dateStyle: "medium",
        timeStyle: "short",
      }).format(new Date(current.quote.expires_at))
    : null;
  const content = (
    <>
      {loading && !current ? <p role="status">{t("loading")}</p> : null}
      {error ? (
        <UiNotice tone="error">
          {t(
            error === "forbidden"
              ? "forbidden"
              : error === "request"
                ? "requestError"
                : current
                  ? "refreshError"
                  : "loadError",
          )}
        </UiNotice>
      ) : null}
      {current ? (
        <>
          <p role="status">{t(`help.${displayState}`)}</p>
          {needsSourceReconciliation && reconciliationState !== "idle" ? (
            <p role="status">{t(`reconciliation.${reconciliationState}`)}</p>
          ) : null}
          {variant === "full" && current.operation?.state === "failed" ? (
            <p role="status">
              {t(
                needsExplicitRenewal
                  ? "renewal.available"
                  : canRetrySemantic
                    ? "semanticRetry.available"
                    : "failureNoAction",
              )}
            </p>
          ) : null}
          {current.operation?.phase ? <p>{t(`phases.${current.operation.phase}`)}</p> : null}
          {showAmounts && current.quote ? (
            <UiProperties>
              <UiProperty label={t("maximum")}>{money(current.quote.maximum_micro_usd)}</UiProperty>
              <UiProperty label={t("availableToday")}>
                {money(current.quote.available_today_micro_usd)}
              </UiProperty>
            </UiProperties>
          ) : null}
          {expiry && !expired && (!current.operation || showConfirmation) ? (
            <p>{t("expires", { time: expiry })}</p>
          ) : null}
          {!current.operation && !showConfirmation ? <p>{t("informational")}</p> : null}
          {showConfirmation ? (
            <UiStack>
              {current.quote ? (
                <p id="client-brand-context-confirmation-help">
                  {t(
                    needsExplicitRenewal
                      ? "authorizationRenewal"
                      : canRetrySemantic
                        ? "authorizationRetry"
                        : current.operation?.state === "guides_pending"
                          ? "authorizationRefresh"
                          : current.operation?.state === "awaiting_authorization"
                            ? "authorizationPrototypes"
                            : "authorization",
                    {
                      maximum: money(current.quote.maximum_micro_usd),
                      available: money(current.quote.available_today_micro_usd),
                    },
                  )}
                </p>
              ) : null}
              <UiButton
                variant="primary"
                disabled={!canConfirm}
                onClick={() => void confirm()}
                type="button"
                aria-describedby="client-brand-context-confirmation-help"
              >
                {t(
                  submitting
                    ? needsExplicitRenewal
                      ? "renewing"
                      : canRetrySemantic
                        ? "retrying"
                        : "confirming"
                    : needsExplicitRenewal
                      ? "renew"
                      : canRetrySemantic
                        ? "retry"
                        : "confirm",
                )}
              </UiButton>
            </UiStack>
          ) : null}
        </>
      ) : null}
    </>
  );

  if (variant === "compact")
    return (
      <div
        data-client-brand-context-quote
        data-quote-can-start={current?.can_start ? "true" : "false"}
        data-processing-state={displayState}
        aria-busy={loading || submitting}
      >
        <UiStack>
          <UiStack>
            <div>
              <strong>{t("title")}</strong>
              <p>{t("compactBody")}</p>
            </div>
            {displayState ? <UiTag tone={statusState}>{t(`states.${displayState}`)}</UiTag> : null}
          </UiStack>
          {content}
        </UiStack>
      </div>
    );

  return (
    <section
      data-client-brand-context-quote
      data-quote-can-start={current?.can_start ? "true" : "false"}
      data-processing-state={displayState}
      aria-busy={loading || submitting}
    >
      <header>
        <div>
          <UiSection title={t("title")} />
          <p>{t("body")}</p>
        </div>
        <UiChipRow>
          {displayState ? <UiTag tone={statusState}>{t(`states.${displayState}`)}</UiTag> : null}
          <UiButton variant="secondary" disabled={loading} onClick={refresh} type="button">
            <ArrowClockwise aria-hidden size={15} />
            {t("refresh")}
          </UiButton>
        </UiChipRow>
      </header>
      <UiStack>{content}</UiStack>
    </section>
  );
}
