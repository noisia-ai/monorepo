"use client";

import { UiButton } from "../ui/UiButton";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

import { FIRST_ENGAGEMENT_KINDS, type FirstEngagement } from "@/lib/engagements/first-engagement";
import type { OperationView } from "@/lib/api/operation-view";
import type { TranscriptIntakeEstimate as Estimate, TranscriptIntakeResult as Result } from "@/lib/engagements/transcript-intake-service";
import type { IntakeBrandField } from "@/lib/engagements/transcript-to-intake";
import type { TranscriptUploadResult } from "@/lib/engagements/transcript-upload-service";

export type CallBrandFields = Partial<Record<IntakeBrandField, string | string[]>>;
type TranscriptIntakeEstimate = OperationView<Estimate> & { reference: string | null };
type TranscriptIntakeResult = OperationView<Result>;
type Busy = null | "upload" | "estimate" | "run";

const KNOWN_ERRORS = [
  "transcript_empty", "transcript_not_text", "transcript_pdf_unsupported", "transcript_too_large", "transcript_too_long",
  "transcript_storage_unconfigured", "transcript_storage_failed", "transcript_forbidden", "transcript_no_text", "transcript_not_ready",
  "transcript_not_found", "agent_cost_above_limit", "agent_run_in_progress", "agent_run_failed", "agent_call_failed", "agent_answer_invalid",
  "anthropic_key_missing", "anthropic_key_rejected", "agent_estimate_stale", "agent_outcome_unknown", "agent_settle_failed", "agent_spend_forbidden",
  "agent_daily_limit_reached"
];
/** After these the money may be gone: the next attempt is a new charge, and only a person starts it. */
const CHARGE_UNKNOWN = ["agent_outcome_unknown", "agent_settle_failed"];
/**
 * Where the browser remembers which call this form was working with, and for
 * which kind of brief: only the two, never the call or what was read. It is
 * what lets a reloaded page show a paid reading again. It lasts as long as the tab.
 */
const REMEMBERED = "noisia:new-brand:call";
type Remembered = { kind: string; transcript_id: string };
function remember(value: Remembered | null) {
  try {
    if (value) window.sessionStorage.setItem(REMEMBERED, JSON.stringify(value));
    else window.sessionStorage.removeItem(REMEMBERED);
  } catch {
    // A browser that keeps nothing only loses the convenience.
  }
}
function remembered(): Remembered | null {
  try {
    const value = JSON.parse(window.sessionStorage.getItem(REMEMBERED) ?? "null") as Partial<Remembered> | null;
    return value && typeof value.kind === "string" && typeof value.transcript_id === "string" ? { kind: value.kind, transcript_id: value.transcript_id } : null;
  } catch {
    return null;
  }
}
/** The answers that mean the remembered call can never be recovered: refused, not found, already with a brand, or not a kind of brief. */
const GONE = [400, 403, 404, 409, 422];
/** The brand was created with its call: there is nothing left to go back to. */
export function forgetRememberedCall() { remember(null); }

/** After these the attempt is closed, or its key belongs to another request: the next one needs its own receipt. */
const ATTEMPT_CLOSED = ["agent_run_failed", "agent_call_failed", "agent_answer_invalid", "agent_idempotency_key_conflict"];

/**
 * The first engagement of a brand that is being created, and the call it
 * came from. A fresh estimate must allow the reading before it starts.
 * Only selections made by the person reach the form.
 */
export function CallIntake({ disabled, onBrandFields, onBusyChange, onChange, value }: {
  disabled: boolean;
  /** Told while the call is being saved, priced or read, so the form is not sent in the middle of it. */
  onBusyChange: (busy: boolean) => void;
  /** Places the accepted brand fields in the form. Returns the ones it could not place. */
  onBrandFields: (fields: CallBrandFields) => IntakeBrandField[];
  /** Changes the engagement from what it is at that moment, so a name typed while a request travels is never overwritten. */
  onChange: (update: (current: FirstEngagement) => FirstEngagement) => void;
  value: FirstEngagement;
}) {
  const t = useTranslations("Engagements.call");
  const briefs = useTranslations("Briefs");
  const [call, setCall] = useState<TranscriptUploadResult | null>(null);
  const [pasted, setPasted] = useState("");
  const [busy, setBusy] = useState<Busy>(null);
  const [estimate, setEstimate] = useState<TranscriptIntakeEstimate | null>(null);
  const [result, setResult] = useState<TranscriptIntakeResult | null>(null);
  const [ticks, setTicks] = useState<{ brand: string[]; brief: string[] }>({ brand: [], brief: [] });
  const [passed, setPassed] = useState<{ brand: number; brief: number; unplaced: IntakeBrandField[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  // One key per attempt at reading one call for one kind of brief. The same key is sent again if the network fails, and
  // again if the person leaves that kind and comes back to it: the stored answer returns and nothing is paid twice.
  const [seed] = useState(() => crypto.randomUUID());
  const [retries, setRetries] = useState<Record<string, number>>({});
  const slot = `${call?.id ?? "none"}:${value.kind}`;
  const attempt = `${seed}:${slot}:${retries[slot] ?? 0}`;
  const newAttempt = () => setRetries((current) => ({ ...current, [slot]: (current[slot] ?? 0) + 1 }));
  // The last attempt went out and nobody knows how it ended. It was counted at its cap.
  const [unknown, setUnknown] = useState(false);
  // The form is asking what this tab held before a reload. Until that answers, the call and the kind of brief
  // cannot be changed: a late answer would otherwise put the old call back over a new one.
  const [recovering, setRecovering] = useState(false);

  useEffect(() => { onBusyChange(busy !== null || recovering); }, [busy, onBusyChange, recovering]);

  // After a reload: the call this tab had uploaded and, if it was already read for that kind of brief, the reading
  // as it was stored. Nothing is asked of the agent and nothing is paid. A call that is gone, or already has a
  // brand, is simply forgotten.
  useEffect(() => {
    const before = remembered();
    if (!before) return;
    let stale = false;
    setRecovering(true);
    void (async () => {
      try {
        const response = await fetch(`/api/brands/call-transcripts/${before.transcript_id}?kind=${encodeURIComponent(before.kind)}`);
        const json = await response.json().catch(() => null) as { data?: { reading: TranscriptIntakeResult | null; transcript: TranscriptUploadResult } } | null;
        if (stale) return;
        // The call is forgotten only when the answer is final: it is gone, it already has a brand, or it has no text.
        // A server that could not answer just now leaves it remembered, so the next reload can still bring back
        // a reading that was paid for.
        if (GONE.includes(response.status) || (response.ok && json?.data && json.data.transcript.status !== "text_ready")) { remember(null); return; }
        if (!response.ok || !json?.data) return;
        const { reading, transcript } = json.data;
        setCall(transcript);
        setResult(reading);
        onChange((current) => ({
          ...current, kind: before.kind, transcript_id: transcript.id, run_id: reading?.run_id ?? null, answers: {}, agent_fields: []
        }));
      } catch {
        // The form works without what it remembered.
      } finally {
        if (!stale) setRecovering(false);
      }
    })();
    return () => { stale = true; };
    // Once, when the form opens: it is about what the tab held before, not about what changes afterwards.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const briefLabel = (key: string) => (briefs.has(`fields.${key}.label`) ? briefs(`fields.${key}.label`) : key);
  const shown = (field: string | null, item: string | string[]) => (Array.isArray(item)
    ? item.map((entry) => (field && briefs.has(`options.${field}.${entry}`) ? briefs(`options.${field}.${entry}`) : entry)).join(", ")
    : item);

  async function send<T>(path: string, init: RequestInit): Promise<T | null> {
    setError(null);
    try {
      const response = await fetch(`/api/brands/call-transcripts${path}`, { method: "POST", ...init });
      const json = await response.json().catch(() => null) as { data?: T; error?: string } | null;
      if (!response.ok || !json?.data) {
        const code = json?.error ?? "";
        setError(KNOWN_ERRORS.includes(code) ? code : "default");
        // An attempt whose end is unknown keeps its key, so nothing asks again by itself: the person decides to start over.
        if (CHARGE_UNKNOWN.includes(code)) setUnknown(true);
        if (ATTEMPT_CLOSED.includes(code)) newAttempt();
        // Only a new gesture retries with a fresh signed quote.
        if (code === "agent_estimate_stale" || code === "agent_estimate_required") setEstimate(null);
        return null;
      }
      return json.data;
    } catch {
      setError("default");
      return null;
    }
  }
  const json = (body: unknown, headers: Record<string, string> = {}): RequestInit =>
    ({ headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) });

  /** What was read and accepted belongs to one call and one kind of brief. A new call or another kind starts clean. */
  function startOver(next: Partial<FirstEngagement>) {
    setEstimate(null); setResult(null); setTicks({ brand: [], brief: [] }); setPassed(null); setUnknown(false); setError(null);
    onChange((current) => ({ ...current, answers: {}, agent_fields: [], run_id: null, ...next }));
    // The tab remembers the call it is on and the kind of brief it would be read for.
    const transcript_id = "transcript_id" in next ? next.transcript_id ?? null : call?.id ?? null;
    remember(transcript_id ? { transcript_id, kind: next.kind ?? value.kind } : null);
  }

  async function upload(file: File) {
    setBusy("upload");
    const body = new FormData();
    body.append("file", file);
    const saved = await send<TranscriptUploadResult>("", { body });
    if (saved && saved.status !== "text_ready") {
      // A scan, or a file that could not be read: it was kept, but there is nothing for the agent to read.
      setError("transcript_no_text");
    } else if (saved) {
      setCall(saved);
      setPasted("");
      startOver({ transcript_id: saved.id });
    }
    setBusy(null);
  }

  // A quote cannot start work after the reader leaves or switches briefs.
  const session=useRef(0);
  useEffect(()=>()=>{session.current++;setBusy(null);},[slot]);
  async function ask() {
    if(busy || unknown || !call)return;
    const current=session.current;
    setBusy("estimate");
    try {
      const estimate=await send<TranscriptIntakeEstimate>(`/${call.id}/intake/estimate`, json({ kind: value.kind }));
      if(current!==session.current)return;
      setEstimate(estimate);
      if(!estimate?.allowed || !estimate.reference)return;
      setBusy("run");
      const answer = await send<TranscriptIntakeResult>(`/${call.id}/intake`,
        json({ kind: value.kind, reference: estimate.reference }, { "Idempotency-Key": attempt }));
      if (current === session.current && answer) {
        setResult(answer);
        setPassed(null);
        // Nothing starts ticked. A backed passage says the words are in the call, not that the
        // proposal follows from them: the person reads each one and ticks what they agree with.
        setTicks({ brand: [], brief: [] });
        onChange((current) => ({ ...current, transcript_id: answer.transcript_id, run_id: answer.run_id, answers: {}, agent_fields: [] }));
      }
    } finally {
      if (current === session.current) setBusy(null);
    }
  }

  function pass() {
    if (!result) return;
    const brand = result.proposal.brand.filter((item) => item.verified && ticks.brand.includes(item.field));
    const brief = result.proposal.brief.filter((item) => item.verified && ticks.brief.includes(item.field));
    const unplaced = onBrandFields(Object.fromEntries(brand.map((item) => [item.field, item.value])));
    onChange((current) => ({
      ...current, transcript_id: result.transcript_id, run_id: result.run_id,
      answers: Object.fromEntries(brief.map((item) => [item.field, item.value])), agent_fields: brief.map((item) => item.field)
    }));
    setPassed({ brand: brand.length - unplaced.length, brief: brief.length, unplaced });
  }

  const toggle = (list: "brand" | "brief", field: string) => {
    setPassed(null);
    setTicks((current) => ({ ...current, [list]: current[list].includes(field) ? current[list].filter((item) => item !== field) : [...current[list], field] }));
  };
  // A passage that is in the call is shown even when the value cannot be accepted: the person sees what was said and what was added to it.
  const source = (field: string | null, item: { quote: string; unquoted?: string[]; unsaid?: string[]; verified: boolean }) => (
    <small className={item.verified ? "brief-proposal__source" : "brief-proposal__source brief-proposal__source--unverified"}>
      {item.verified ? t("from", { quote: item.quote })
        : item.unsaid?.length ? `${t("from", { quote: item.quote })} ${t("nameNotSaid", { count: item.unsaid.length, names: item.unsaid.join(", ") })}`
          : item.unquoted?.length ? `${t("from", { quote: item.quote })} ${t("optionNotInQuote", { count: item.unquoted.length, options: shown(field, item.unquoted) })}`
            : t("unverified")}
    </small>
  );
  const proposal = result?.proposal;
  const nothing = proposal && proposal.brand.length + proposal.brief.length === 0;
  const locked = disabled || busy !== null || recovering;

  return (
    <section className="admin-section admin-intake-section">
      <div className="new-study-section-head">
        <p className="vitals-eyebrow">{t("eyebrow")}</p>
        <h2 className="ui-section-title">{t("title")}</h2>
      </div>
      <small className="new-study-hint">{t("hint")}</small>

      <div className="new-study-grid">
        <label className="new-study-field">
          <span>{t("kind")}</span>
          <select className="filter-input new-study-input" disabled={locked} value={value.kind}
            onChange={(event) => startOver({ kind: event.target.value })}>
            {FIRST_ENGAGEMENT_KINDS.map((kind) => <option key={kind} value={kind}>{briefs(`templates.${kind}.title`)}</option>)}
          </select>
        </label>
        <label className="new-study-field">
          <span>{t("name")}</span>
          <input className="filter-input new-study-input" disabled={disabled} maxLength={200} placeholder={t("namePlaceholder")} value={value.title}
            onChange={(event) => { const title = event.target.value; onChange((current) => ({ ...current, title })); }} />
        </label>
      </div>

      {call ? (
        <div className="brief-proposal__bar">
          <p className="brief-feedback" role="status">{t("saved", { name: call.file_name, chars: call.text_chars ?? 0 })}</p>
          <button className="admin-button" disabled={locked} type="button"
            onClick={() => { setCall(null); startOver({ transcript_id: null }); }}>
            {t("change")}
          </button>
        </div>
      ) : (
        <div className="new-study-grid">
          <label className="new-study-field">
            <span>{t("file")}</span>
            <input accept=".pdf,.txt,.md,.vtt,.srt,application/pdf,text/plain" className="filter-input new-study-input" disabled={locked} type="file"
              onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void upload(file); }} />
            <small className="new-study-hint">{busy === "upload" ? t("uploading") : t("fileHint")}</small>
          </label>
          <label className="new-study-field">
            <span>{t("paste")}</span>
            <textarea className="filter-input new-study-textarea" disabled={locked} rows={4} value={pasted}
              onChange={(event) => setPasted(event.target.value)} />
            <button className="admin-button" disabled={locked || !pasted.trim()} type="button"
              onClick={() => void upload(new File([pasted], "call.txt", { type: "text/plain" }))}>
              {t("usePasted")}
            </button>
          </label>
        </div>
      )}

      {call ? (
        <div className="brief-proposal__bar">
          {estimate && !result ? (
            <p className={estimate.allowed ? "brief-feedback" : "brief-feedback brief-feedback--error"}>
              {estimate.allowed
                ? t("cost", { model: estimate.model })
                : t("aboveLimit")}
            </p>
          ) : <span />}
          {result ? (
            // This call was read for this kind of brief. Reading it again would only return the same reading: another call or another kind starts over.
            <button className="admin-button" disabled type="button">{t("alreadyRead")}</button>
          ) : unknown ? (
            <button className="admin-button" disabled={locked} type="button"
              onClick={() => { newAttempt(); setEstimate(null); setUnknown(false); setError(null); }}>
              {t("startOver")}
            </button>
          ) : (
          <UiButton variant="primary" disabled={locked} onClick={() => void ask()} type="button">
            {busy==="estimate"?t("estimating"):busy==="run"?t("asking"):t("ask")}
          </UiButton>
        )}
        </div>
      ) : null}
      {error ? <p className="brief-feedback brief-feedback--error" role="alert">{t(`errors.${error}`)}</p> : null}

      {result && proposal ? (
        <>
          <p className="brief-feedback" role="status">
            {t("spent")}
            {result.replayed ? ` ${t("replayed")}` : ""}
          </p>
          {nothing ? <p className="brief-history__quiet">{t("empty")}</p> : null}

          {!nothing && <UiButton disabled={locked} onClick={()=>setTicks({
            brand:proposal.brand.filter(item=>item.verified).map(item=>item.field),
            brief:proposal.brief.filter(item=>item.verified).map(item=>item.field)
          })}>{t("acceptAll")}</UiButton>}
          {proposal.brand.length > 0 ? (
            <fieldset className="brief-proposal__group">
              <legend>{t("brand")}</legend>
              {proposal.brand.map((item) => (
                <label className="brief-proposal__item" key={item.field}>
                  <input checked={ticks.brand.includes(item.field)} disabled={!item.verified || disabled}
                    onChange={() => toggle("brand", item.field)} type="checkbox" />
                  <span><strong>{t(`brandFields.${item.field}`)}</strong><span className="brief-proposal__text">{shown(null, item.value)}</span>{source(null, item)}</span>
                </label>
              ))}
            </fieldset>
          ) : null}

          {proposal.brief.length > 0 ? (
            <fieldset className="brief-proposal__group">
              <legend>{t("brief")}</legend>
              {proposal.brief.map((item) => (
                <label className="brief-proposal__item" key={item.field}>
                  <input checked={ticks.brief.includes(item.field)} disabled={!item.verified || disabled}
                    onChange={() => toggle("brief", item.field)} type="checkbox" />
                  <span><strong>{briefLabel(item.field)}</strong><span className="brief-proposal__text">{shown(item.field, item.value)}</span>{source(item.field, item)}</span>
                </label>
              ))}
            </fieldset>
          ) : null}

          {nothing ? null : (
            <div className="brief-proposal__bar">
              <span aria-live="polite" className={passed ? "brief-feedback brief-feedback--success" : "brief-feedback"} role="status">
                {passed ? t("passed", { brand: passed.brand, brief: passed.brief }) : ""}
                {passed && passed.unplaced.length > 0
                  ? ` ${t("unplaced", { fields: passed.unplaced.map((field) => t(`brandFields.${field}`)).join(", ") })}` : ""}
              </span>
              <button className="admin-button admin-button--primary" disabled={locked || ticks.brand.length + ticks.brief.length === 0}
                onClick={pass} type="button">
                {t("pass", { count: ticks.brand.length + ticks.brief.length })}
              </button>
            </div>
          )}
        </>
      ) : null}
    </section>
  );
}
