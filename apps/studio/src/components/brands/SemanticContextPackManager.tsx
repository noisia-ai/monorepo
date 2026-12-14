"use client";
import { UiSheet, UiSection, UiStack, UiProperty, UiProperties, UiDisclosure } from "../ui/UiSheet";
import { UiChipRow, UiTag } from "../ui/UiTag";
import { UiNotice } from "../ui/UiFeedback";
import { UiSkeleton } from "../ui/UiEmpty";
import { Overlay } from "../ui/primitives/surfaces";
import { Button as UiButton } from "../ui/primitives/button";

import type { SignalBrandContextPreparationV1 } from "@noisia/db";
import { useBrandContextPreparation } from "./BrandContextPreparationNotice";

import { ArrowClockwise, Check, CircleNotch, MagicWand, TreeStructure, Warning } from "@phosphor-icons/react";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";

import {
  AdminFeedbackState,
  formatAdminDate,
  formatAdminNumber,
} from "@/components/admin/AdminWorkspacePrimitives";

import { ClientBrandContextProcessingQuote } from "@/components/brands/ClientBrandContextProcessingQuote";
import { SemanticContextReviewWorkbench } from "@/components/brands/SemanticContextReviewWorkbench";
import {
  canPrepareSignalSemanticContextTerminalSuccessorV1,
  canStartSignalSemanticContextProposalGenerationV1,
  isSignalSemanticContextRunSessionCurrentV1,
  parseSignalSemanticContextRunSessionReferenceV1,
  signalSemanticContextRejectedRevalidationCountValuesV1,
  serializeSignalSemanticContextRunSessionReferenceV1,
} from "@/lib/data-os/signal-semantic-context-run-session";

type Counts = { pending: number; approved: number; rejected: number; merged: number };
type Lifecycle = "draft" | "published";

type Generation = {
  generation_key: string;
  generation_version: number;
  lifecycle_state: Lifecycle;
  counts: Counts;
  primary_locale: string;
  locale_variants: string[];
  markets: string[];
  timezone: string;
  created_at: string;
  published_at: string | null;
};

type Readiness = {
  lifecycle_state: Lifecycle | "missing";
  unavailable_reason: null;
  generation: Generation | null;
  open_draft: { generation_key: string; generation_version: number; counts: Counts } | null;
  counts: Counts;
  locale_coverage: { primary_locale: string | null; locale_variants: string[]; markets: string[] };
  drift_state: "current" | "stale" | "missing";
  drift_reasons: string[];
  ready_for_context_aware_discovery: boolean;
  limitations: string[];
};

type ReviewSummaryResponse = {
  readiness: Readiness;
  generation: Generation | null;
  latest_proposal_run: ProposalRun | null;
};

type Preflight = {
  generation_key: string;
  provider: {
    key: string;
    model: string;
    model_version: string;
    pricing_version: string;
    pricing_unit: "usd_per_million_tokens";
    input_usd_per_million_tokens: string;
    output_usd_per_million_tokens: string;
  };
  maximum_provider_calls: 1;
  maximum_proposals: number;
  capacity: {
    minimum_useful_proposals: number;
    target_proposals: number;
    maximum_proposals: number;
    output_token_budget: number;
    counts: {
      aliases: number;
      products: number;
      competitors: number;
      locale_variants: number;
      markets: number;
      structured_terms: number;
      knowledge_blocks: number;
      evidence_source_kinds: number;
    };
  } | null;
  estimated_input_tokens_upper_bound: number | null;
  max_output_tokens: number | null;
  estimated_max_cost_micro_usd: string;
  recommended_hard_cap_micro_usd: string | null;
  platform_hard_cap_micro_usd: string | null;
  runtime: { queue_configured: boolean; worker_alive: boolean; recovery_alive: boolean };
  drift: { state?: string; reasons?: string[] };
  readiness: "ready" | "blocked";
  blockers: string[];
  writes_performed: false;
  provider_calls: 0;
  preflight_digest: string;
};

export function brandContextGenerationCommand(
  preview: Pick<Preflight, "generation_key" | "readiness" | "preflight_digest" | "estimated_max_cost_micro_usd"
    | "recommended_hard_cap_micro_usd" | "platform_hard_cap_micro_usd"> | null,
  key: string | undefined
) {
  if (!key || !preview || preview.generation_key !== key || preview.readiness !== "ready" || !preview.preflight_digest) return null;
  const estimate = preview.estimated_max_cost_micro_usd;
  const cap = preview.recommended_hard_cap_micro_usd ?? estimate;
  const platform = preview.platform_hard_cap_micro_usd ?? cap;
  if (![estimate, cap, platform].every(value => /^[1-9][0-9]{0,17}$/u.test(value))
    || BigInt(estimate) > BigInt(cap) || BigInt(cap) > BigInt(platform)) return null;
  return {
    generation_key: key,
    preflight_digest: preview.preflight_digest,
    confirmation: "GENERATE_PENDING_SEMANTIC_CONTEXT_PROPOSALS",
    hard_cap_micro_usd: cap
  };
}

type ProposalRun = {
  run_key: string;
  status: "queued" | "processing" | "validating" | "completed" | "failed" | "stale" | "dead_letter";
  progress: number | null;
  provider: { key: string; model: string; model_version: string; pricing_version: string };
  budget: { hard_cap_micro_usd: string; reservation_micro_usd: string; settled_micro_usd: string | null };
  provider_call_count: number;
  proposal_count: number;
  automatic_disposition: {
    policy_version: string;
    ready: number;
    exceptions: number;
    provider_prose_used_as_evidence: false;
  } | null;
  error: { code: string; message: string } | null;
  paid_response_revalidation: {
    status: "completed" | "rejected";
    proposal_count_before: number;
    normalized_proposal_count: number;
    proposals_appended: number;
    proposals_pending: number;
    proposals_approved: 0;
    provider_calls_added: 0;
    additional_cost_micro_usd: "0";
    error: { code: string; message: string } | null;
    recorded_at: string;
  } | null;
};

type GenerationBoundRun = {
  generationKey: string;
  value: ProposalRun;
};

type DrawerState = { mode: "generate" } | null;

export function signalSemanticContextPackEmptyStateV1(args: {
  initialLoading: boolean;
  error: string | null;
  hasGeneration: boolean;
  unavailableReason: Readiness["unavailable_reason"] | null;
}) {
  if (args.initialLoading || args.hasGeneration) return null;
  if (args.error) return "error" as const;
  return "ready_to_prepare" as const;
}

const terminalRunStates = new Set<ProposalRun["status"]>(["completed", "failed", "stale", "dead_letter"]);

function idempotencyKey(action: string) {
  return `semantic-context:${action}:${crypto.randomUUID()}`;
}

function microUsd(value: string | null | undefined) {
  if (!value || !/^\d+$/u.test(value)) return "USD —";
  const amount = BigInt(value);
  const whole = amount / 1_000_000n;
  const decimal = (amount % 1_000_000n).toString().padStart(6, "0").replace(/0+$/u, "");
  return `USD ${whole.toString()}${decimal ? `.${decimal}` : ""}`;
}

export function formatSignalSemanticContextUsdPerMillionTokensV1(value: string, locale: string) {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < 0) return "USD —";
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency: "USD",
    currencyDisplay: "code",
    minimumFractionDigits: 0,
    maximumFractionDigits: 6
  }).format(amount);
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { cache: "no-store", ...init });
  if ([401, 403, 404].includes(response.status)) throw Object.assign(new Error("request_unavailable"), {status: response.status});
  const payload = await response.json().catch(() => null) as ({ error?: string; message?: string } & T) | null;
  if (!response.ok) throw Object.assign(
    new Error(payload?.message ?? payload?.error ?? "request_failed"),
    { status: response.status, code: payload?.error ?? "request_failed" }
  );
  return payload as T;
}

const recoverableBrandContextAuthorityErrorsV1 = new Set([
  "brand_os_snapshot_required",
  "brand_os_snapshot_stale"
]);

export function isRecoverableBrandContextAuthorityErrorV1(value: unknown) {
  return Boolean(
    value
    && typeof value === "object"
    && "code" in value
    && recoverableBrandContextAuthorityErrorsV1.has(String(value.code))
  );
}

export function SemanticContextPackManager({ workspaceId, allowProcessingAuthorization = false }: {
  workspaceId: string; allowProcessingAuthorization?: boolean;
}) {
  const t = useTranslations("AdminWorkspace.brandOs.semanticContext");
  const locale = useLocale();
  const base = `/api/data-os/signal/${workspaceId}/semantic-context`;
  const preparationIntent = useBrandContextPreparation(false);
  const [preparation, setPreparation] = useState<SignalBrandContextPreparationV1 | null>(null);
  const [preparationLoading, setPreparationLoading] = useState(true);
  const [preparationError, setPreparationError] = useState(false);
  const preparationLoadSequence = useRef(0);
  const summaryLoadSequence = useRef(0);
  const runStorageKey = `noisia:semantic-context-run:${workspaceId}`;
  const [readiness, setReadiness] = useState<Readiness | null>(null);
  const [generation, setGeneration] = useState<Generation | null>(null);
  const [preflight, setPreflight] = useState<Preflight | null>(null);
  const [boundRun, setBoundRun] = useState<GenerationBoundRun | null>(null);
  const [drawer, setDrawer] = useState<DrawerState>(null);
  const [terminalSuccessorOpen, setTerminalSuccessorOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [initialLoading, setInitialLoading] = useState(true);
  const preflightOpenerRef = useRef<HTMLButtonElement | null>(null);
  const activeGenerationKey = generation?.generation_key ?? null;
  const run = boundRun?.generationKey === activeGenerationKey ? boundRun.value : null;
  const [estimate, setEstimate] = useState<{ workspace: string; generation: string; amount: string } | null>(null);
  const estimateGeneration = allowProcessingAuthorization && preparation?.state === "awaiting_authorization"
    && !run && preparation.generation_key === activeGenerationKey ? activeGenerationKey : null;
  useEffect(() => {
    setEstimate(null);
    if (!estimateGeneration) return;
    const controller = new AbortController();
    // A read-only preview of the semantic stage. The combined quote below owns admission and both ceilings.
    void requestJson<Preflight>(`${base}/preflight`, { signal: controller.signal }).then(preview => {
      if (!controller.signal.aborted && preview.generation_key === estimateGeneration
          && /^[1-9]\d*$/u.test(preview.estimated_max_cost_micro_usd)) {
        setEstimate({ workspace: workspaceId, generation: estimateGeneration, amount: preview.estimated_max_cost_micro_usd });
      }
    }).catch(() => { /* Keep the server quote and never fabricate a zero estimate. */ });
    return () => controller.abort();
  }, [base, estimateGeneration, workspaceId]);
  const automaticMode = Boolean(run?.automatic_disposition || preparation?.generation_key === activeGenerationKey);
  const emptyState = signalSemanticContextPackEmptyStateV1({
    initialLoading,
    error,
    hasGeneration: generation !== null,
    unavailableReason: readiness?.unavailable_reason ?? null
  });

  const load = useCallback(async () => {
    const sequence = ++summaryLoadSequence.current;
    setError(null);
    try {
      const summary = await requestJson<ReviewSummaryResponse>(`${base}/review/summary`);
      if (sequence !== summaryLoadSequence.current) return;
      const nextReadiness = summary.readiness;
      setReadiness(nextReadiness);
      const key = summary.generation?.generation_key;
      if (!key) {
        setGeneration(null);
        setBoundRun(null);
        return;
      }
      setGeneration(summary.generation);
      setBoundRun(summary.latest_proposal_run
        ? { generationKey: key, value: summary.latest_proposal_run }
        : null);
    } catch (loadError) {
      if (sequence !== summaryLoadSequence.current) return;
      if (isRecoverableBrandContextAuthorityErrorV1(loadError)) {
        setReadiness(null);
        setGeneration(null);
        setBoundRun(null);
        setError(null);
        return;
      }
      if (loadError instanceof Error && "status" in loadError && [401, 403, 404].includes(Number(loadError.status))) {
        preparationLoadSequence.current += 1;
        setPreparation(null); setGeneration(null); setReadiness(null); setBoundRun(null); setPreparationError(true); setPreparationLoading(false);
      }
      setError(loadError instanceof Error && !("status" in loadError) ? loadError.message : t("errors.load"));
    } finally {
      if (sequence === summaryLoadSequence.current) setInitialLoading(false);
    }
  }, [base, t]);

  const loadPreparation = useCallback(async () => {
    const sequence = ++preparationLoadSequence.current;
    try { const result = await requestJson<{preparation:{current:SignalBrandContextPreparationV1|null}}>(`${base}/reconcile`);
      if (sequence !== preparationLoadSequence.current) return;
      setPreparation(result.preparation.current); setPreparationError(false);
    } catch (statusError) {
      if (sequence === preparationLoadSequence.current) {
        if (isRecoverableBrandContextAuthorityErrorV1(statusError)) {
          setPreparation(null);
          setPreparationError(false);
        } else {
          setPreparationError(true);
        }
        if (!isRecoverableBrandContextAuthorityErrorV1(statusError)
          && statusError instanceof Error && "status" in statusError && [401, 403, 404].includes(Number(statusError.status))) {
          summaryLoadSequence.current += 1;
          setPreparation(null); setGeneration(null); setReadiness(null); setBoundRun(null); setInitialLoading(false);
          setError(t("automatic.statusUnavailable"));
        }
      }
    }
    finally { if (sequence === preparationLoadSequence.current) setPreparationLoading(false); }
  }, [base, t]);
  useEffect(() => { void load(); void loadPreparation(); }, [load, loadPreparation]);
  const preparationPending = Boolean(preparation && ["queued", "generating", "activating", "preparing_prototypes"].includes(preparation.state));
  useEffect(() => {
    if (!preparationPending) return;
    let cancelled = false;
    let timer: number;
    async function poll() {
      if (document.visibilityState === "visible") { await loadPreparation(); await load(); }
      if (!cancelled) timer = window.setTimeout(() => void poll(), 3000);
    }
    timer = window.setTimeout(() => void poll(), 3000);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [preparationPending, loadPreparation, load]);

  useEffect(() => {
    if (initialLoading) return;
    const saved = parseSignalSemanticContextRunSessionReferenceV1(
      window.sessionStorage.getItem(runStorageKey)
    );
    if (!activeGenerationKey || !saved
      || !isSignalSemanticContextRunSessionCurrentV1(saved, activeGenerationKey)) {
      window.sessionStorage.removeItem(runStorageKey);
      return;
    }
    if (!run || terminalRunStates.has(run.status) || saved.run_key !== run.run_key) {
      window.sessionStorage.removeItem(runStorageKey);
    }
  }, [activeGenerationKey, initialLoading, run, runStorageKey]);

  useEffect(() => {
    if (!run || terminalRunStates.has(run.status)) {
      if (run) window.sessionStorage.removeItem(runStorageKey);
      return;
    }
    const timer = window.setTimeout(() => {
      void requestJson<ProposalRun>(`${base}/proposals/${encodeURIComponent(run.run_key)}`)
        .then((nextRun) => {
          if (activeGenerationKey) {
            setBoundRun({ generationKey: activeGenerationKey, value: nextRun });
            if (nextRun.status === "completed") void load();
          }
        })
        .catch((runError) => setError(runError instanceof Error ? runError.message : t("errors.run")));
    }, 2_500);
    return () => window.clearTimeout(timer);
  }, [activeGenerationKey, base, load, run, runStorageKey, t]);

  const counts = generation?.counts ?? { pending: 0, approved: 0, rejected: 0, merged: 0 };
  const elementCount = counts.pending + counts.approved + counts.rejected + counts.merged;
  const canStartProposalGeneration = !preparationLoading && !preparationError && !preparation && canStartSignalSemanticContextProposalGenerationV1({
    lifecycleState: generation?.lifecycle_state ?? null,
    elementCount,
    hasServerDiscoveredRun: run !== null
  });
  const canPrepareTerminalSuccessor = !preparationLoading && !preparationError && !preparationPending && canPrepareSignalSemanticContextTerminalSuccessorV1({
    lifecycleState: generation?.lifecycle_state ?? null,
    elementCount,
    runStatus: run?.status ?? null,
    providerCallCount: run?.provider_call_count ?? 0
  });

  async function reconcileContext(reasonOverride?: "terminal_provider_run") {
    const driftReason = readiness?.drift_reasons.find((reason) =>
      ["brand_os_drift", "knowledge_drift", "locale_market_drift"].includes(reason));
    const reason = reasonOverride ?? driftReason
      ?? (preflight?.blockers.includes("provider_lineage_required") ? "provider_lineage_missing"
        : preflight?.blockers.includes("provider_lineage_drift") ? "provider_lineage_changed"
          : "operator_requested_reconciliation");
    if (busy || preparationPending || preparationLoading || preparationError) return;
    const busyKey = reasonOverride ? "terminal-successor" : "reconcile";
    setBusy(busyKey); setError(null);
    try {
      const action = `reconcile:${workspaceId}`;
      const requestIdentity = {reason, generation_key: activeGenerationKey};
      const intent = preparationIntent.forUnfundedRequest(action, requestIdentity);
      await requestJson(`${base}/reconcile`, { method: "POST", headers: {
        "Content-Type": "application/json", "Idempotency-Key": intent.idempotency_key
      }, body: JSON.stringify({ reason, preparation: intent,
        ...(reasonOverride ? { expected_generation_key: activeGenerationKey } : {}) }) });
      preparationIntent.accepted(action);
      window.sessionStorage.removeItem(runStorageKey);
      setBoundRun(null); setDrawer(null); setPreflight(null);
      setTerminalSuccessorOpen(false); await Promise.all([load(), loadPreparation()]);
    } catch (reconcileError) {
      const code = reconcileError && typeof reconcileError === "object" && "code" in reconcileError
        ? String(reconcileError.code) : null;
      if (code === "brand_context_quote_changed") setError(t("errors.quoteChanged"));
      else setError(reconcileError instanceof Error ? reconcileError.message : t("errors.reconcile"));
    } finally { setBusy(null); }
  }

  async function loadPreflight() {
    setBusy("preflight"); setError(null);
    try { setPreflight(await requestJson<Preflight>(`${base}/preflight`)); setDrawer({ mode: "generate" }); }
    catch (preflightError) { setError(preflightError instanceof Error ? preflightError.message : t("errors.preflight")); }
    finally { setBusy(null); }
  }

  const command = brandContextGenerationCommand(preflight, generation?.generation_key);
  async function startProposalRun() {
    if (!command || !generation || busy) return;
    setBusy("generate"); setError(null);
    try {
      const nextRun = await requestJson<ProposalRun>(`${base}/proposals`, { method: "POST", headers: { "Content-Type": "application/json", "Idempotency-Key": idempotencyKey("generate") }, body: JSON.stringify(command) });
      setBoundRun({ generationKey: generation.generation_key, value: nextRun });
      window.sessionStorage.setItem(runStorageKey,
        serializeSignalSemanticContextRunSessionReferenceV1(generation.generation_key, nextRun.run_key));
      setDrawer(null);
    } catch (runError) { setError(runError instanceof Error ? runError.message : t("errors.generate")); }
    finally { setBusy(null); }
  }

  async function retryProposalRun() {
    if (!run || run.status !== "failed" || !generation) return;
    setBusy("retry-run"); setError(null);
    try {
      const nextRun = await requestJson<ProposalRun>(`${base}/proposals/${encodeURIComponent(run.run_key)}/retry`, { method: "POST", headers: { "Content-Type": "application/json", "Idempotency-Key": idempotencyKey("retry-run") }, body: "{}" });
      setBoundRun({ generationKey: generation.generation_key, value: nextRun });
      window.sessionStorage.setItem(runStorageKey,
        serializeSignalSemanticContextRunSessionReferenceV1(generation.generation_key, nextRun.run_key));
    } catch (retryError) { setError(retryError instanceof Error ? retryError.message : t("errors.run")); }
    finally { setBusy(null); }
  }

  const sectionActions = (
    <UiChipRow>
      <UiButton
        variant="secondary"
        disabled={Boolean(busy)}
        onClick={() => {
          void load();
          void loadPreparation();
        }}
        type="button"
      >
        <ArrowClockwise aria-hidden size={14} />
        {t("actions.refresh")}
      </UiButton>
      {canPrepareTerminalSuccessor ? (
        <UiButton
          variant="secondary"
          disabled={Boolean(busy)}
          onClick={() => setTerminalSuccessorOpen(true)}
          type="button"
        >
          <TreeStructure aria-hidden size={15} />
          {t("actions.prepareSuccessor")}
        </UiButton>
      ) : null}
      {canStartProposalGeneration ? (
        <UiButton
          variant="primary"
          disabled={Boolean(busy)}
          onClick={(event) => {
            preflightOpenerRef.current = event.currentTarget;
            void loadPreflight();
          }}
          type="button"
        >
          <MagicWand aria-hidden size={15} />
          {t("actions.generate")}
        </UiButton>
      ) : null}
    </UiChipRow>
  );

  return (
    <>
      <UiSheet>
        <UiSection
          title={t("title")}
          description={t(automaticMode ? "automatic.subtitle" : "subtitle")}
          actions={sectionActions}
        >
          <UiStack>
            {initialLoading ? <UiSkeleton label={t("title")} /> : null}
            {busy === "preflight" ? (
              <div aria-busy="true" aria-live="polite" role="status">
                <UiStack>
                  <CircleNotch aria-hidden size={18} />
                  <span>{t("generation.loadingPreflight")}</span>
                </UiStack>
              </div>
            ) : null}
            {emptyState === "error" ? (
              <UiStack>
                <strong>{t("errors.title")}</strong>
                <UiNotice tone="error">{error!}</UiNotice>
                <UiButton variant="secondary" onClick={() => void load()} type="button">
                  {t("actions.retry")}
                </UiButton>
              </UiStack>
            ) : null}
            {emptyState === "ready_to_prepare" ? (
              <UiStack>
                <strong>{t("empty.title")}</strong>
                <UiNotice tone="info">{t("empty.body")}</UiNotice>
                <UiButton
                  variant="primary"
                  disabled={Boolean(busy) || preparationPending || preparationLoading || preparationError}
                  onClick={() => void reconcileContext()}
                  type="button"
                >
                  {busy === "reconcile" ? t("actions.preparing") : t("actions.prepare")}
                </UiButton>
              </UiStack>
            ) : null}
            {preparationError && emptyState !== "error" ? (
              <div role="alert">
                <UiStack>
                  <p>{t("automatic.statusUnavailable")}</p>
                </UiStack>
              </div>
            ) : null}
            {!preparationLoading && !preparationError ? (
              <UiStack>
                {preparation ? (
                  <div role={preparation.state === "failed" ? "alert" : "status"}>
                    <UiStack>
                      <div>
                        <strong>{t(`automatic.preparation.${preparation.state}`)}</strong>
                        <p>
                          {t(
                            preparation.state === "ready"
                              ? "automatic.readyBody"
                              : preparation.state === "awaiting_authorization"
                                ? "automatic.awaitingBody"
                                : preparation.state === "failed"
                                  ? "automatic.failedBody"
                                  : "automatic.preparationBody",
                          )}
                        </p>
                      </div>
                    </UiStack>
                  </div>
                ) : null}
                {estimate &&
                estimate.workspace === workspaceId &&
                estimate.generation === estimateGeneration ? (
                  <PreflightRow label={t("generation.estimate")} value={microUsd(estimate.amount)} />
                ) : null}
                {!preparationPending &&
                preparation?.state === "awaiting_authorization" &&
                allowProcessingAuthorization ? (
                  <ClientBrandContextProcessingQuote
                    workspaceId={workspaceId}
                    variant="compact"
                    allowCompactAuthorization
                    authorizeFromEndpoint
                    disabled={Boolean(busy)}
                    onAuthorizationAccepted={() => {
                      void loadPreparation();
                      void load();
                    }}
                  />
                ) : !preparationPending && !preparation ? (
                  <>
                    {generation ? (
                      <UiButton
                        variant="primary"
                        disabled={Boolean(busy)}
                        onClick={() => void reconcileContext()}
                        type="button"
                      >
                        <ArrowClockwise aria-hidden size={14} />
                        {t("automatic.continue")}
                      </UiButton>
                    ) : null}
                  </>
                ) : !preparationPending ? (
                  <UiDisclosure title={t("automatic.regenerate")}>
                    <UiButton
                      variant="secondary"
                      disabled={Boolean(busy)}
                      onClick={() => void reconcileContext()}
                      type="button"
                    >
                      <ArrowClockwise aria-hidden size={14} />
                      {t("automatic.regenerate")}
                    </UiButton>
                  </UiDisclosure>
                ) : null}
              </UiStack>
            ) : null}
            {!initialLoading && generation ? (
              <>
                <UiProperties>
                  {[
                    {
                      label: t("summary.state"),
                      value: t(
                        automaticMode
                          ? `automatic.${generation.lifecycle_state}`
                          : `states.${generation.lifecycle_state}`,
                      ),
                      hint: t("summary.version", { version: generation.generation_version }),
                    },
                    {
                      label: t(automaticMode ? "automatic.exceptions" : "summary.pending"),
                      value: formatAdminNumber(counts.pending, locale),
                      hint: t(automaticMode ? "automatic.exceptionsHint" : "summary.pendingHint"),
                    },
                    {
                      label: t(automaticMode ? "automatic.ready" : "summary.approved"),
                      value: formatAdminNumber(counts.approved, locale),
                      hint: t(automaticMode ? "automatic.readyHint" : "summary.approvedHint"),
                    },
                    {
                      label: t("summary.coverage"),
                      value: generation.primary_locale,
                      hint: t("summary.markets", { count: generation.markets.length }),
                    },
                  ].map((item) => (
                    <UiProperty key={item.label} label={item.label}>
                      <UiStack gap={2}>
                        <strong>{item.value}</strong>
                        {item.hint}
                      </UiStack>
                    </UiProperty>
                  ))}
                </UiProperties>
                {readiness?.drift_state === "stale" ? (
                  <div data-tone="warning">
                    <UiStack>
                      <Warning aria-hidden size={18} />
                      <div>
                        <strong>{t("drift.title")}</strong>
                        <p>{t("drift.body")}</p>
                      </div>
                    </UiStack>
                  </div>
                ) : null}
                {error ? (
                  <div data-tone="danger" role="alert">
                    <UiStack>
                      <Warning aria-hidden size={18} />
                      <div>
                        <strong>{t("errors.title")}</strong>
                        <p>{error}</p>
                      </div>
                    </UiStack>
                  </div>
                ) : null}
                {run ? (
                  automaticMode && run.status === "completed" ? (
                    <UiDisclosure title={t("automatic.resultDetails")}>
                      <RunBanner
                        busy={busy === "retry-run"}
                        onRetry={() => void retryProposalRun()}
                        run={run}
                        t={t}
                      />
                    </UiDisclosure>
                  ) : (
                    <RunBanner
                      busy={busy === "retry-run"}
                      onRetry={() => void retryProposalRun()}
                      run={run}
                      t={t}
                    />
                  )
                ) : null}
                {canStartProposalGeneration ? (
                  <UiStack>
                    <MagicWand aria-hidden size={24} />
                    <div>
                      <strong>{t("draftEmpty.title")}</strong>
                      <p>{t("draftEmpty.body")}</p>
                    </div>
                    <UiButton
                      variant="primary"
                      disabled={Boolean(busy)}
                      onClick={(event) => {
                        preflightOpenerRef.current = event.currentTarget;
                        void loadPreflight();
                      }}
                      type="button"
                    >
                      {t("actions.calculate")}
                    </UiButton>
                  </UiStack>
                ) : null}
                {elementCount > 0 ? (
                  <UiStack>
                    <SemanticContextReviewWorkbench
                      automaticMode={automaticMode}
                      generationKey={generation.generation_key}
                      key={generation.generation_key}
                      draftWritable={generation.lifecycle_state === "draft"}
                      onMutation={load}
                      reviewWritable={generation.lifecycle_state === "draft" || automaticMode}
                      workspaceId={workspaceId}
                    />
                    {generation.lifecycle_state === "published" ? (
                      <UiStack>
                        <p>
                          {t("publish.publishedAt", {
                            date: formatAdminDate(generation.published_at, locale, {
                              dateStyle: "medium",
                              timeStyle: "short",
                            }),
                          })}
                        </p>
                        <UiTag tone={"positive"}>
                          {t(automaticMode ? "automatic.published" : "states.published")}
                        </UiTag>
                      </UiStack>
                    ) : null}
                  </UiStack>
                ) : null}
              </>
            ) : null}
          </UiStack>
        </UiSection>
      </UiSheet>

      {drawer?.mode === "generate" && preflight ? (
        <Overlay
          kind="sheet" returnFocusRef={preflightOpenerRef}
          open
          title={t("generation.title")}
          onOpenChange={(open) => {
            if (!open)
              (() => {
                if (!busy) {
                  setDrawer(null);
                }
              })();
          }}
        >
          <UiStack>
            <p>{t("eyebrow")}</p>
            <UiStack>
              <p>{t("generation.body")}</p>
              <UiStack>
                <PreflightRow label={t("generation.model")} value={preflight.provider.model} />
                <PreflightRow
                  label={t("generation.calls")}
                  value={String(preflight.maximum_provider_calls)}
                />
                {preflight.capacity ? (
                  <>
                    <PreflightRow
                      label={t("generation.minimumUseful")}
                      value={formatAdminNumber(preflight.capacity.minimum_useful_proposals, locale)}
                    />
                    <PreflightRow
                      label={t("generation.targetProposals")}
                      value={formatAdminNumber(preflight.capacity.target_proposals, locale)}
                    />
                    <PreflightRow
                      label={t("generation.maximumProposals")}
                      value={formatAdminNumber(preflight.capacity.maximum_proposals, locale)}
                    />
                    <PreflightRow
                      label={t("generation.outputTokenBudget")}
                      value={formatAdminNumber(preflight.capacity.output_token_budget, locale)}
                    />
                  </>
                ) : null}
                <PreflightRow
                  label={t("generation.pricingVersion")}
                  value={preflight.provider.pricing_version}
                />
                <PreflightRow
                  label={t("generation.inputRate")}
                  value={t("generation.perMillionTokens", {
                    rate: formatSignalSemanticContextUsdPerMillionTokensV1(
                      preflight.provider.input_usd_per_million_tokens,
                      locale,
                    ),
                  })}
                />
                <PreflightRow
                  label={t("generation.outputRate")}
                  value={t("generation.perMillionTokens", {
                    rate: formatSignalSemanticContextUsdPerMillionTokensV1(
                      preflight.provider.output_usd_per_million_tokens,
                      locale,
                    ),
                  })}
                />
                <PreflightRow
                  label={t("generation.estimate")}
                  value={microUsd(preflight.estimated_max_cost_micro_usd)}
                />
                <PreflightRow
                  label={t("generation.hardCap")}
                  value={microUsd(
                    preflight.recommended_hard_cap_micro_usd ?? preflight.estimated_max_cost_micro_usd,
                  )}
                />
                <PreflightRow
                  label={t("generation.runtime")}
                  value={
                    preflight.runtime.queue_configured &&
                    preflight.runtime.worker_alive &&
                    preflight.runtime.recovery_alive
                      ? t("generation.runtimeReady")
                      : t("generation.runtimeBlocked")
                  }
                />
              </UiStack>
              {preflight.capacity ? (
                <p>
                  {t("generation.capacityExplanation", {
                    aliases: preflight.capacity.counts.aliases,
                    products: preflight.capacity.counts.products,
                    competitors: preflight.capacity.counts.competitors,
                    locales: preflight.capacity.counts.locale_variants,
                    markets: preflight.capacity.counts.markets,
                    structured: preflight.capacity.counts.structured_terms,
                    knowledge: preflight.capacity.counts.knowledge_blocks,
                  })}
                </p>
              ) : null}
              {preflight.blockers.length ? (
                <div data-tone="warning">
                  <UiStack>
                    <Warning aria-hidden size={18} />
                    <div>
                      <strong>{t("generation.blocked")}</strong>
                      {preflight.blockers.map((blocker) => (
                        <p key={blocker}>{blockerLabel(blocker, t)}</p>
                      ))}
                      {preflight.blockers.some((blocker) =>
                        [
                          "provider_lineage_required",
                          "provider_lineage_drift",
                          "semantic_context_draft_stale",
                        ].includes(blocker),
                      ) ? (
                        <UiButton
                          variant="secondary"
                          disabled={Boolean(busy)}
                          onClick={() => void reconcileContext()}
                          type="button"
                        >
                          {busy === "reconcile" ? t("actions.reconciling") : t("actions.reconcile")}
                        </UiButton>
                      ) : null}
                    </div>
                  </UiStack>
                </div>
              ) : null}
              {error ? <UiNotice tone="error">{error}</UiNotice> : null}
              <UiButton
                variant="primary"
                disabled={!command || Boolean(busy)}
                onClick={() => void startProposalRun()}
                type="button"
              >
                {busy === "generate" ? (
                  <CircleNotch aria-hidden size={15} />
                ) : (
                  <MagicWand aria-hidden size={15} />
                )}
                {t("actions.confirmGenerate")}
              </UiButton>
            </UiStack>
          </UiStack>
        </Overlay>
      ) : null}

      <Overlay
        kind="dialog"
        open={terminalSuccessorOpen}
        title={t("terminalSuccessor.title")}
        onOpenChange={(open) => {
          if (!busy) setTerminalSuccessorOpen(open);
        }}
        footer={
          <UiChipRow>
            <UiButton type="button" disabled={Boolean(busy)} onClick={() => setTerminalSuccessorOpen(false)}>
              {t("actions.cancel")}
            </UiButton>
            <UiButton
              type="button"
              variant="primary"
              disabled={!canPrepareTerminalSuccessor || Boolean(busy)}
              onClick={() => void reconcileContext("terminal_provider_run")}
            >
              {t("terminalSuccessor.confirm")}
            </UiButton>
          </UiChipRow>
        }
      >
        <UiStack>
          <strong>{t("terminalSuccessor.message")}</strong>
          <p>{t("terminalSuccessor.body")}</p>
        </UiStack>
      </Overlay>
    </>
  );
}

function PreflightRow({ label, value }: { label: string; value: string }) {
  return (
    <UiProperties>
      <UiProperty label={label}>{value}</UiProperty>
    </UiProperties>
  );
}

function RunBanner({
  busy,
  onRetry,
  run,
  t,
}: {
  busy: boolean;
  onRetry: () => void;
  run: ProposalRun;
  t: ReturnType<typeof useTranslations>;
}) {
  const tone =
    run.status === "completed"
      ? "positive"
      : run.status === "failed" || run.status === "dead_letter"
        ? "barrier"
        : run.status === "stale"
          ? "warning"
          : "neutral";
  const retryAllowed = run.status === "failed" && run.provider_call_count === 0;
  const revalidation = run.paid_response_revalidation;
  const rejectedRevalidationCounts =
    revalidation?.status === "rejected"
      ? signalSemanticContextRejectedRevalidationCountValuesV1(revalidation)
      : null;
  const detail = terminalRunStates.has(run.status)
    ? run.status === "completed"
      ? t(run.automatic_disposition ? "automatic.completedDetail" : "run.completedDetail")
      : run.status === "stale"
        ? t("run.staleDetail")
        : run.status === "dead_letter"
          ? t("run.deadLetterDetail")
          : run.provider_call_count > 0
            ? run.error?.code === "semantic_context_provider_response_truncated"
              ? t("run.truncatedDetail")
              : t("run.validationFailedDetail")
            : t("run.retryableFailedDetail")
    : t("run.progress", { progress: run.progress ?? 0 });
  return (
    <div role={run.status === "failed" || run.status === "dead_letter" ? "alert" : "status"}>
      <UiStack>
        <UiStack>
          <span>
            {terminalRunStates.has(run.status) ? (
              run.status === "completed" ? (
                <Check aria-hidden size={16} />
              ) : (
                <Warning aria-hidden size={16} />
              )
            ) : (
              <CircleNotch aria-hidden size={16} />
            )}
          </span>
          <div>
            <strong>{t(`run.${run.status}`)}</strong>
            <p>{detail}</p>
            {revalidation ? (
              <p>
                {revalidation.status === "completed"
                  ? t("run.revalidationCompletedDetail", { count: revalidation.proposals_pending })
                  : t("run.revalidationRejectedDetail", rejectedRevalidationCounts!)}
              </p>
            ) : null}
          </div>
        </UiStack>
        <UiChipRow>
          {revalidation ? (
            <UiTag tone={revalidation.status === "completed" ? "positive" : "warning"}>
              {revalidation.status === "completed"
                ? t("run.revalidationCompleted")
                : t("run.revalidationRejected")}
            </UiTag>
          ) : null}
          {run.status === "completed" && run.automatic_disposition ? (
            <>
              <UiTag tone={"positive"}>{t("run.ready", { count: run.automatic_disposition.ready })}</UiTag>
              <UiTag tone={run.automatic_disposition.exceptions ? "warning" : "positive"}>
                {t("run.exceptions", { count: run.automatic_disposition.exceptions })}
              </UiTag>
            </>
          ) : (
            <UiTag tone={tone}>
              {run.status === "completed"
                ? t("run.proposals", { count: run.proposal_count })
                : t(`run.badges.${run.status}`)}
            </UiTag>
          )}
          {retryAllowed ? (
            <UiButton variant="secondary" disabled={busy} onClick={onRetry} type="button">
              <ArrowClockwise aria-hidden size={14} />
              {t("actions.retrySafe")}
            </UiButton>
          ) : null}
        </UiChipRow>
      </UiStack>
    </div>
  );
}

function blockerLabel(value: string, t: ReturnType<typeof useTranslations>) {
  const known = new Set([
    "semantic_context_draft_required",
    "semantic_context_generation_run_exists",
    "provider_lineage_required",
    "provider_lineage_drift",
    "semantic_context_draft_stale",
    "provider_configuration_unavailable",
    "proposal_queue_unavailable",
    "proposal_worker_unavailable",
    "proposal_recovery_unavailable",
    "semantic_context_input_token_budget_exceeded",
    "semantic_context_capacity_contract_insufficient",
    "semantic_context_model_output_capacity_unsupported",
    "semantic_context_configured_output_capacity_insufficient",
    "platform_hard_cap_insufficient",
    "hard_cap_insufficient",
  ]);
  return known.has(value) ? t(`blockers.${value}`) : t("blockers.unknown");
}
