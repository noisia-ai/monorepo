"use client";
import { UiDisclosure, UiStack } from "../ui/UiSheet";
import { UiChipRow, UiTag } from "../ui/UiTag";
import { UiNotice } from "../ui/UiFeedback";
import { Button as UiButton } from "../ui/primitives/button";
import { statusTone } from "../admin/AdminWorkspacePrimitives";

import { useCallback, useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import type { SignalWorkspaceEmbeddingsQuoteV1, SignalWorkspaceEmbeddingsStatusV1 } from "@noisia/db";
import { formatAdminNumber } from "./AdminWorkspacePrimitives";
import {
  embeddingCapUsdInput,
  embeddingRequestStorageKey,
  formatEmbeddingMicroUsd,
  latestCorpusEmbeddingSnapshot,
  parseEmbeddingCapMicroUsd,
  parsePendingCorpusEmbeddingRequest,
  type PendingCorpusEmbeddingRequest,
} from "../../lib/data-os/workspace-corpus-embeddings-ui";

type Access = { can_execute: boolean; provider_available: boolean; max_run_cost_micro_usd: number | null; optional_strict_cap?: boolean; request_scope: string };
export type CorpusEmbeddingsStatus = SignalWorkspaceEmbeddingsStatusV1 & Access;
export type CorpusEmbeddingsQuote = SignalWorkspaceEmbeddingsQuoteV1 & Access;
type ErrorKey = "load" | "quote" | "forbidden" | "storage" | "cap" | "stale" | "failed" | "rejected" | "permissions" | "provider";

export function embeddingSelectedCap(quote: CorpusEmbeddingsQuote, capUsd: string): number | null | undefined {
  if (capUsd.trim() === "" && quote.optional_strict_cap && quote.max_run_cost_micro_usd === null) return null;
  const parsed = parseEmbeddingCapMicroUsd(capUsd);
  return parsed !== null && BigInt(parsed) <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(parsed) : undefined;
}
function maximumCap(quote: Access, status: Access): number | null {
  const caps = [quote.max_run_cost_micro_usd, status.max_run_cost_micro_usd].filter((v): v is number => v !== null);
  return caps.length ? Math.min(...caps) : null;
}
function initialCap(quote: CorpusEmbeddingsQuote): string {
  // Nobody types a limit. The quote is already the most the vectors can cost, counted by tokens: that is the ceiling.
  const value = quote.resume_run_id ? quote.required_cap_micro_usd : embeddingQuoteIsCacheOnly(quote) ? 0 : quote.estimated_upper_micro_usd;
  return value === null ? "" : embeddingCapUsdInput(String(value));
}
export function embeddingQuoteCanExecute(quote: CorpusEmbeddingsQuote | null, status: CorpusEmbeddingsStatus | null,
  preparationRunId: string | null, capUsd: string) {
  if (!quote || !validCorpusEmbeddingQuote(quote) || !status) return false;
  const cap = embeddingSelectedCap(quote, capUsd), maximum = maximumCap(quote, status);
  const provider = quote.provider_available && status.provider_available;
  const reuse = embeddingQuoteIsCacheOnly(quote) && cap === 0
    && !status.latest_run?.reserved_micro_usd && !status.latest_run?.observed_exception_micro_usd;
  return Boolean(quote.can_execute && status.can_execute && (provider || reuse)
    && quote.request_scope === status.request_scope && quote.preparation_run_id === preparationRunId
    && !status.active_run && status.latest_run?.status !== "outcome_unknown" && !status.latest_run?.unknown_reserved_micro_usd
    && !(status.latest_run?.status === "failed" && !status.latest_run.retryable && status.latest_run.preparation_run_id === preparationRunId)
    && cap !== undefined && (cap === null || cap >= quote.estimated_upper_micro_usd)
    && (!quote.resume_run_id || cap === quote.required_cap_micro_usd)
    && (maximum === null || cap !== null && cap <= maximum));
}

export function embeddingQuoteIsCacheOnly(quote: CorpusEmbeddingsQuote) {
  return validCorpusEmbeddingQuote(quote) && quote.total_asset_chunks > 0
    && quote.missing_asset_chunks === 0 && quote.cached_asset_chunks === quote.total_asset_chunks
    && quote.full_text_bytes === 0 && quote.tokens_upper === 0 && quote.estimated_upper_micro_usd === 0
    && (quote.required_cap_micro_usd === null || quote.required_cap_micro_usd === 0);
}

function validAccess(value: Access) {
  return typeof value.request_scope === "string" && value.request_scope.length > 0
    && typeof value.can_execute === "boolean" && typeof value.provider_available === "boolean"
    && (value.optional_strict_cap === undefined || typeof value.optional_strict_cap === "boolean")
    && (value.max_run_cost_micro_usd === null ? value.optional_strict_cap === true : Number.isSafeInteger(value.max_run_cost_micro_usd) && value.max_run_cost_micro_usd >= 0);
}

const safeCount = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;
export function validCorpusEmbeddingQuote(value: unknown): value is CorpusEmbeddingsQuote {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const quote = value as CorpusEmbeddingsQuote;
  return quote.contract_version === "signal-workspace-embeddings-quote-v1" && validAccess(quote)
    && typeof quote.preparation_run_id === "string" && uuid.test(quote.preparation_run_id)
    && typeof quote.quote_digest === "string" && /^sha256:[0-9a-f]{64}$/u.test(quote.quote_digest)
    && [quote.estimated_upper_micro_usd, quote.eligible_roots, quote.total_chunk_references,
      quote.total_asset_chunks, quote.cached_asset_chunks, quote.missing_asset_chunks, quote.full_text_bytes, quote.tokens_upper].every(safeCount)
    && quote.cached_asset_chunks + quote.missing_asset_chunks === quote.total_asset_chunks
    && (quote.required_cap_micro_usd === null || safeCount(quote.required_cap_micro_usd))
    && (quote.resume_run_id === null || typeof quote.resume_run_id === "string" && uuid.test(quote.resume_run_id))
    && (quote.resume_run_id === null ? quote.required_cap_micro_usd === null : quote.required_cap_micro_usd !== null || quote.optional_strict_cap === true);
}

function validStatus(value: unknown): value is CorpusEmbeddingsStatus {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const status = value as CorpusEmbeddingsStatus;
  return status.contract_version === "signal-workspace-embeddings-v1" && validAccess(status)
    && typeof status.is_current === "boolean"
    && [status.active_run, status.latest_run, status.latest_completed, status.request_run].every((run) => run === null
      || Boolean(run && typeof run.id === "string" && typeof run.preparation_run_id === "string" && run.counts
        && ["queued", "running", "completed", "failed", "stale", "outcome_unknown", "canceled"].includes(run.status)
        && typeof run.retryable === "boolean" && [run.counts.eligible_roots, run.counts.completed_roots, run.counts.partial_roots,
          run.counts.pending_roots, run.counts.total_chunk_references, run.counts.processed_chunk_references,
          run.counts.total_asset_chunks, run.counts.processed_asset_chunks, run.counts.cache_hits, run.counts.embedded_unique_chunks].every(safeCount)
        && (run.hard_cap_micro_usd === null || safeCount(run.hard_cap_micro_usd))
        && [run.estimated_upper_micro_usd, run.reserved_micro_usd, run.settled_micro_usd,
          run.unknown_reserved_micro_usd, run.observed_exception_micro_usd].every(safeCount)));
}

export function WorkspaceCorpusEmbeddingsControls({ workspaceId, preparationRunId, initialStatus = null, initialQuote = null }: {
  workspaceId: string; preparationRunId: string | null;
  initialStatus?: CorpusEmbeddingsStatus | null; initialQuote?: CorpusEmbeddingsQuote | null;
}) {
  const t = useTranslations("AdminWorkspace.data.corpusEmbeddings");
  const locale = useLocale();
  const [snapshot, setSnapshot] = useState(initialStatus);
  const data = snapshot?.workspace_id === workspaceId ? snapshot : null;
  const [quoteSnapshot, setQuote] = useState(initialQuote);
  const quote = quoteSnapshot?.workspace_id === workspaceId && quoteSnapshot.request_scope === data?.request_scope
    && quoteSnapshot.preparation_run_id === preparationRunId ? quoteSnapshot : null;
  const [cap, setCap] = useState(initialQuote ? initialCap(initialQuote) : "");
  const [pendingSnapshot, setPending] = useState<PendingCorpusEmbeddingRequest | null>(null);
  const pending = pendingSnapshot?.workspace_id === workspaceId && pendingSnapshot.request_scope === data?.request_scope ? pendingSnapshot : null;
  const [reading, setReading] = useState(!initialStatus);
  const [quoting, setQuoting] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<ErrorKey | null>(null);
  const generation = useRef(0);
  const requestScope = useRef<string | null>(initialStatus?.request_scope ?? null);
  const pendingRef = useRef<PendingCorpusEmbeddingRequest | null>(null);
  const reader = useRef<AbortController | null>(null);
  const quoter = useRef<AbortController | null>(null);
  const mutation = useRef<AbortController | null>(null);
  const pendingChecked = useRef(false);
  const currentPreparation = useRef(preparationRunId);
  currentPreparation.current = preparationRunId;
  const endpoint = `/api/data-os/signal/${encodeURIComponent(workspaceId)}/corpus/embeddings`;

  const forgetPending = useCallback(() => {
    const retained = pendingRef.current;
    if (retained) {
      try { sessionStorage.removeItem(embeddingRequestStorageKey(retained.workspace_id, retained.request_scope)); }
      catch { /* The accepted request remains durable in the server. */ }
    }
    pendingRef.current = null; pendingChecked.current = false; setPending(null);
  }, []);

  const clearAccess = useCallback(() => {
    generation.current += 1; reader.current?.abort(); quoter.current?.abort(); mutation.current?.abort();
    mutation.current = null; forgetPending(); requestScope.current = null;
    setSnapshot(null); setQuote(null); setCap(""); setReading(false); setQuoting(false); setSubmitting(false); setError("forbidden");
  }, [forgetPending]);

  const accept = useCallback((next: CorpusEmbeddingsStatus) => {
    if (!validStatus(next)
      || !latestCorpusEmbeddingSnapshot(null, next, workspaceId)) throw new Error("embedding_status_invalid");
    if (requestScope.current && requestScope.current !== next.request_scope) {
      generation.current += 1; mutation.current?.abort(); mutation.current = null; quoter.current?.abort();
      forgetPending(); setQuote(null); setCap(""); setSubmitting(false); setQuoting(false);
      setSnapshot(next);
    } else setSnapshot((previous) => latestCorpusEmbeddingSnapshot(previous, next, workspaceId));
    requestScope.current = next.request_scope;
  }, [workspaceId, forgetPending]);

  const read = useCallback(async function readStatus() {
    reader.current?.abort();
    const controller = new AbortController(); reader.current = controller;
    const started = generation.current;
    const retained = pendingRef.current;
    setReading(true);
    try {
      const params = retained ? `?${new URLSearchParams({ idempotency_key: retained.key })}` : "";
      const response = await fetch(`${endpoint}${params}`, { cache: "no-store", signal: controller.signal });
      if (controller.signal.aborted || started !== generation.current) return;
      if ([401, 403, 404].includes(response.status)) { clearAccess(); return; }
      if (!response.ok) throw new Error();
      const next = await response.json() as CorpusEmbeddingsStatus;
      if (controller.signal.aborted || started !== generation.current) return;
      accept(next);
      if (retained && retained.request_scope === next.request_scope) {
        pendingChecked.current = true;
        if (next.request_run) forgetPending();
      }
      // First obtain the current actor/workspace scope, then recover only its exact key.
      if (!retained && !pendingRef.current) {
        try {
          const raw = sessionStorage.getItem(embeddingRequestStorageKey(workspaceId, next.request_scope));
          if (raw) {
            pendingRef.current = parsePendingCorpusEmbeddingRequest(JSON.parse(raw), workspaceId, next.request_scope);
            setPending(pendingRef.current); pendingChecked.current = false;
            await readStatus(); return;
          }
        } catch { setError("storage"); return; }
      }
      setError(null);
    } catch {
      if (!controller.signal.aborted && started === generation.current) { pendingChecked.current = false; setError("load"); }
    } finally {
      if (!controller.signal.aborted) setReading(false);
    }
  }, [endpoint, workspaceId, accept, clearAccess, forgetPending]);

  useEffect(() => {
    generation.current += 1; requestScope.current = null; pendingRef.current = null; pendingChecked.current = false;
    setPending(null); setError(null); setSubmitting(false);
    return () => { generation.current += 1; reader.current?.abort(); quoter.current?.abort(); mutation.current?.abort(); mutation.current = null; };
  }, [workspaceId]);

  useEffect(() => { void read(); }, [read, preparationRunId]);
  useEffect(() => {
    if (quoteSnapshot && (quoteSnapshot.workspace_id !== workspaceId || quoteSnapshot.preparation_run_id !== preparationRunId)) { setQuote(null); setCap(""); }
  }, [preparationRunId, quoteSnapshot, workspaceId]);
  const active = data?.active_run && ["queued", "running"].includes(data.active_run.status) ? data.active_run : null;
  const activeId = active?.id;
  useEffect(() => {
    if (!activeId) return;
    let canceled = false;
    let timer: ReturnType<typeof setTimeout>;
    const next = () => { timer = setTimeout(async () => { await read(); if (!canceled) next(); }, 4_000); };
    next();
    return () => { canceled = true; clearTimeout(timer); };
  }, [activeId, read]);

  async function calculateQuote() {
    if (!preparationRunId || !data || pendingRef.current || quoter.current || mutation.current || active) return;
    const controller = new AbortController(); quoter.current = controller;
    const started = generation.current; const expectedScope = data.request_scope; const expectedPreparation = preparationRunId;
    setQuoting(true); setQuote(null); setError(null);
    try {
      const response = await fetch(`${endpoint}/quote`, { cache: "no-store", signal: controller.signal });
      if (controller.signal.aborted || started !== generation.current) return;
      if ([401, 403, 404].includes(response.status)) { clearAccess(); return; }
      if (!response.ok) { if (response.status === 409) setError("stale"); else setError("quote"); return; }
      const next = await response.json() as CorpusEmbeddingsQuote;
      if (controller.signal.aborted || started !== generation.current) return;
      if (!validCorpusEmbeddingQuote(next)
        || next.workspace_id !== workspaceId || next.request_scope !== expectedScope
        || next.preparation_run_id !== expectedPreparation || currentPreparation.current !== expectedPreparation) {
        setError("stale"); return;
      }
      setQuote(next); setCap(initialCap(next));
    } catch { if (!controller.signal.aborted && started === generation.current) setError("quote"); }
    finally { if (quoter.current === controller) quoter.current = null; if (!controller.signal.aborted) setQuoting(false); }
  }

  async function start(recover = false) {
    if (mutation.current || !data || !data.can_execute || active
      || data.latest_run?.status === "outcome_unknown" || data.latest_run?.unknown_reserved_micro_usd) return;
    let retained = pendingRef.current;
    if (recover) { if (!retained || !pendingChecked.current || retained.request_scope !== data.request_scope
      || !data.provider_available && (retained.body.hard_cap_micro_usd !== 0
        || data.latest_run?.reserved_micro_usd || data.latest_run?.observed_exception_micro_usd)) return; }
    else {
      if (retained || !quote) return;
      if (!embeddingQuoteCanExecute(quote, data, preparationRunId, cap)) { setError("cap"); return; }
      retained = { version: 1, workspace_id: workspaceId, request_scope: data.request_scope, key: crypto.randomUUID(),
        body: { preparation_run_id: quote.preparation_run_id, quote_digest: quote.quote_digest,
          hard_cap_micro_usd: embeddingSelectedCap(quote, cap) ?? null } };
    }
    if (!retained) return;
    try {
      parsePendingCorpusEmbeddingRequest(retained, workspaceId, data.request_scope);
      sessionStorage.setItem(embeddingRequestStorageKey(workspaceId, data.request_scope), JSON.stringify(retained));
    } catch { setError("storage"); return; }
    pendingRef.current = retained; setPending(retained); pendingChecked.current = false;
    const controller = new AbortController(); mutation.current = controller;
    const started = generation.current;
    setSubmitting(true); setError(null);
    try {
      const response = await fetch(endpoint, { method: "POST", cache: "no-store", signal: controller.signal,
        headers: { "Content-Type": "application/json", "Idempotency-Key": retained.key }, body: JSON.stringify(retained.body) });
      if (controller.signal.aborted || started !== generation.current) return;
      if ([401, 403, 404].includes(response.status)) { clearAccess(); return; }
      if (!response.ok) {
        const failure = await response.json().catch(() => null) as { error?: string } | null;
        if (controller.signal.aborted || started !== generation.current) return;
        if (failure?.error === "workspace_embedding_provider_unavailable") {
          if (!recover) forgetPending();
          setQuote(null); setCap(""); setError("provider");
        } else if (response.status < 500) {
          forgetPending(); setQuote(null); setCap(""); setError(response.status === 409 ? "stale" : "rejected");
        }
        return;
      }
      const next = await response.json() as CorpusEmbeddingsStatus;
      if (controller.signal.aborted || started !== generation.current) return;
      if (next.request_scope !== retained.request_scope) { clearAccess(); return; }
      accept(next);
      // Only a response tied to this idempotency key establishes acceptance.
      if (next.request_run) { forgetPending(); setQuote(null); setCap(""); }
    } catch { /* Keep the exact persisted request; a lost response is not a rejected run. */ }
    finally {
      if (mutation.current === controller) mutation.current = null;
      if (!controller.signal.aborted && started === generation.current) { setSubmitting(false); void read(); }
    }
  }

  const run = active ?? data?.latest_run;
  const unknown = run?.status === "outcome_unknown" || Boolean(run?.unknown_reserved_micro_usd);
  const blockedFailure = run?.status === "failed" && !run.retryable && run.preparation_run_id === preparationRunId;
  const counts = run?.counts;
  const current = Boolean(data?.is_current && run?.status === "completed" && run.preparation_run_id === preparationRunId);
  const money = (value: number) => formatEmbeddingMicroUsd(String(value), locale);
  const number = (value: number) => formatAdminNumber(value, locale);
  const capMicro = parseEmbeddingCapMicroUsd(cap);
  const availableCap = quote ? maximumCap(quote, data ?? quote) : 0;
  const quoteExceedsLimit = Boolean(quote && availableCap !== null && (quote.required_cap_micro_usd ?? quote.estimated_upper_micro_usd) > availableCap);
  const canStart = !reading && !quoting && !submitting && !pending && !error && !unknown
    && embeddingQuoteCanExecute(quote, data, preparationRunId, cap);
  const displayState = run?.status === "completed" && !current ? "stale" : run?.status;
  // The cost is worked out as soon as the text is ready: nobody asks for a quote before being shown one. Once per
  // preparation, so a failed quote is not asked again in a loop; the button asks for it again.
  const quotable = Boolean(preparationRunId && data?.can_execute && !active && !pending && !current && !unknown && !blockedFailure && !quote && !quoting && !error);
  const quoteKey = preparationRunId && data ? `${preparationRunId}:${data.request_scope}` : null;
  const autoQuoted = useRef<string | null>(null);
  useEffect(() => {
    if (!quotable || !quoteKey || autoQuoted.current === quoteKey) return;
    autoQuoted.current = quoteKey; void calculateQuote();
  });

  return (
    <UiDisclosure title={<>
        {t("title")}
        {displayState ? (
          <>
            {" "}
            ·{" "}
            <UiTag tone={statusTone(current && !error ? "good" : "not_available")}>
              {" "}
              {t(error === "load" ? "lastKnown" : `states.${displayState}`)}
            </UiTag>
          </>
        ) : null}
      </>}><div aria-busy={reading || quoting || submitting}><UiStack>
      <p>{t("body")}</p>
      {!data && reading ? <p role="status">{t("loading")}</p> : null}
      {error ? (
        <UiNotice tone="error">{t(`errors.${error === "load" && data ? "refresh" : error}`)}</UiNotice>
      ) : null}
      {counts ? (
        <>
          <p>
            {t("coverage", {
              completed: number(counts.completed_roots),
              total: number(counts.eligible_roots),
              partial: number(counts.partial_roots),
              pending: number(counts.pending_roots),
            })}
          </p>
          {active && counts.eligible_roots > 0 ? (
            <progress
              aria-label={t("progressLabel")}
              max={counts.eligible_roots}
              value={counts.completed_roots}
            />
          ) : null}
          <p>
            {t("chunks", {
              processed: number(counts.processed_chunk_references),
              total: number(counts.total_chunk_references),
            })}
          </p>
        </>
      ) : null}
      {current ? <p>{t("complete")}</p> : null}
      {run && run.preparation_run_id !== preparationRunId ? <p>{t("outdated")}</p> : null}
      {data?.latest_completed && data.latest_completed.id !== run?.id ? (
        <p>{t("previous", { count: number(data.latest_completed.counts.completed_roots) })}</p>
      ) : null}
      {run ? (
        <p>
          {t("settled", { amount: money(run.settled_micro_usd) })}·{" "}
          {t("reserved", { amount: money(run.reserved_micro_usd) })}
          {run.unknown_reserved_micro_usd > 0 ? (
            <> {t("unknownCost", { amount: money(run.unknown_reserved_micro_usd) })}</>
          ) : null}
        </p>
      ) : null}
      {run?.observed_exception_micro_usd ? (
        <UiNotice tone="error">
          {t("costException", { amount: money(run.observed_exception_micro_usd) })}
        </UiNotice>
      ) : null}
      {unknown ? <UiNotice tone="error">{t("unknown")}</UiNotice> : null}
      {run?.status === "failed" && !unknown ? (
        <UiNotice tone="error">
          {t(run.error_code?.includes("forbidden") ? "errors.permissions" : "errors.failed")}
        </UiNotice>
      ) : null}
      {pending && !submitting ? <UiNotice tone="error">{t("requestUnknown")}</UiNotice> : null}
      {data && !data.provider_available ? (
        <p>{t(quote && embeddingQuoteIsCacheOnly(quote) ? "cacheOnly" : "disabled")}</p>
      ) : null}
      {data && !data.can_execute ? <p>{t("readOnly")}</p> : null}
      {quote && !pending ? (
        <>
          <p>
            {t("quoteCoverage", {
              roots: number(quote.eligible_roots),
              chunks: number(quote.total_chunk_references),
            })}
          </p>
          <p>
            {t("cache", {
              cached: number(quote.cached_asset_chunks),
              missing: number(quote.missing_asset_chunks),
            })}
          </p>
          <p>
            <strong>{t("estimate", { amount: money(quote.estimated_upper_micro_usd) })}</strong>
            {capMicro !== null && BigInt(capMicro) <= BigInt(Number.MAX_SAFE_INTEGER) ? (
              <> · {t("cap", { amount: money(Number(capMicro)) })}</>
            ) : null}
          </p>
          {quoteExceedsLimit && availableCap !== null ? (
            <p role="status">{t("quoteExceedsLimit", { amount: money(availableCap) })}</p>
          ) : null}
          {quote.resume_run_id !== null ? (
            <p>{t(quote.required_cap_micro_usd === null ? "optionalCapHelp" : "resumeBudget")}</p>
          ) : null}
          {!quoteExceedsLimit &&
          (embeddingSelectedCap(quote, cap) === undefined ||
            (capMicro !== null &&
              (BigInt(capMicro) < BigInt(quote.estimated_upper_micro_usd) ||
                (availableCap !== null && BigInt(capMicro) > BigInt(availableCap))))) ? (
            <UiNotice tone="error">{t("errors.cap")}</UiNotice>
          ) : null}
        </>
      ) : null}
      <UiChipRow>
        {preparationRunId && data && !active && !pending && !current && !unknown && !blockedFailure ? (
          <UiButton
            variant="secondary"
            type="button"
            disabled={reading || quoting || submitting}
            onClick={() => void calculateQuote()}
          >
            {t(quoting ? "actions.quoting" : "actions.quote")}
          </UiButton>
        ) : null}
        {quote && !pending ? (
          <UiButton variant="primary" type="button" disabled={!canStart} onClick={() => void start()}>
            {t(
              submitting
                ? "actions.requesting"
                : quote.resume_run_id
                  ? quote.required_cap_micro_usd === null
                    ? "actions.resumeUnlimited"
                    : "actions.resume"
                  : quote.missing_asset_chunks === 0 && quote.estimated_upper_micro_usd === 0
                    ? "actions.reuse"
                    : embeddingSelectedCap(quote, cap) === null
                      ? "actions.prepareEstimated"
                      : "actions.prepare",
              {
                amount: money(
                  capMicro !== null && BigInt(capMicro) <= BigInt(Number.MAX_SAFE_INTEGER)
                    ? Number(capMicro)
                    : quote.estimated_upper_micro_usd,
                ),
              },
            )}
          </UiButton>
        ) : null}
        {pending ? (
          <UiButton
            variant="secondary"
            type="button"
            disabled={
              reading ||
              submitting ||
              !pendingChecked.current ||
              !data?.can_execute ||
              (!data?.provider_available &&
                (pending.body.hard_cap_micro_usd !== 0 ||
                  Boolean(data?.latest_run?.reserved_micro_usd) ||
                  Boolean(data?.latest_run?.observed_exception_micro_usd))) ||
              Boolean(active) ||
              unknown
            }
            onClick={() => void start(true)}
          >
            {t(submitting ? "actions.requesting" : "actions.confirm")}
          </UiButton>
        ) : null}
        <UiButton
          variant="secondary"
          type="button"
          disabled={reading || submitting}
          onClick={() => void read()}
        >
          {t("actions.refresh")}
        </UiButton>
      </UiChipRow>
      {preparationRunId && !active && !current ? <p>{t("freeQuote")}</p> : null}
    </UiStack></div></UiDisclosure>
  );
}
