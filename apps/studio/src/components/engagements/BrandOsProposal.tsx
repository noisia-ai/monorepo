"use client";

import { useFormatter, useTranslations } from "next-intl";
import { useState } from "react";

import type { BrandOsApplyResult, BrandOsProposalEstimate, BrandOsProposalResult } from "@/lib/engagements/brand-os-proposal-service";

type Selection = { category: boolean; stance: boolean; lexicon_terms: string[]; questions: string[]; topics: string[] };
type Busy = null | "estimate" | "run" | "apply";

const KNOWN_ERRORS = [
  "engagement_not_approved", "agent_cost_above_limit", "agent_run_in_progress", "agent_run_failed", "agent_call_failed",
  "agent_answer_invalid", "anthropic_key_missing", "anthropic_key_rejected", "engagement_workspace_missing", "engagement_brief_empty", "agent_proposal_stale",
  "agent_estimate_stale", "engagement_category_required", "agent_outcome_unknown", "agent_settle_failed", "agent_spend_forbidden",
  "agent_daily_limit_reached", "engagement_category_required", "engagement_category_invalid"
] as const;
/** After these the money may be gone: the next attempt is a new charge, and only a person starts it. */
const CHARGE_UNKNOWN = ["agent_outcome_unknown", "agent_settle_failed"];

/**
 * Asks the agent to propose the brand's listening setup from the approved
 * brief. The cost is shown before asking, the answer comes back with what it
 * cost, and nothing reaches the brand until the person ticks it and applies.
 */
export function BrandOsProposal({ approved, brandId, engagementId }: { approved: boolean; brandId: string; engagementId: string }) {
  const t = useTranslations("Engagements.proposal");
  const briefs = useTranslations("Briefs.fields");
  const format = useFormatter();
  const [busy, setBusy] = useState<Busy>(null);
  const [estimate, setEstimate] = useState<BrandOsProposalEstimate | null>(null);
  const [result, setResult] = useState<BrandOsProposalResult | null>(null);
  const [selection, setSelection] = useState<Selection>({ category: false, stance: false, lexicon_terms: [], topics: [], questions: [] });
  const [applied, setApplied] = useState<BrandOsApplyResult | null>(null);
  // Whether the brand has a category, as the estimate found it, and the one the person writes here when it has none.
  const [brandHasCategory, setBrandHasCategory] = useState<boolean | null>(null);
  const [ownCategory, setOwnCategory] = useState("");
  // What the brand was filed under, and whether the person has typed in the field: what they typed is never replaced.
  const [categoryHint, setCategoryHint] = useState("");
  const [wroteCategory, setWroteCategory] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // One key per attempt. The same key is sent again if the network fails, so a retry never pays twice.
  const [attempt, setAttempt] = useState(() => crypto.randomUUID());
  // The last attempt went out and nobody knows how it ended. It was counted at its cap.
  const [unknown, setUnknown] = useState(false);

  const base = `/api/brands/${brandId}/engagements/${engagementId}/brand-os-proposal`;
  const usd = (micro: number) => format.number(micro / 1_000_000, { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const fieldLabel = (key: string) => (briefs.has(`${key}.label`) ? briefs(`${key}.label`) : key);

  async function post<T>(path: string, init: { body?: unknown; headers?: Record<string, string> } = {}): Promise<T | null> {
    setError(null);
    try {
      const response = await fetch(`${base}${path}`, {
        method: "POST", headers: { "Content-Type": "application/json", ...init.headers }, body: JSON.stringify(init.body ?? {})
      });
      const json = await response.json().catch(() => null) as { data?: T; error?: string } | null;
      if (!response.ok || !json?.data) {
        const code = json?.error ?? "";
        setError((KNOWN_ERRORS as readonly string[]).includes(code) ? code : "default");
        // A failed attempt that is known to be closed needs its own receipt next time. One whose end
        // is unknown keeps its key, so nothing asks again by itself: the person decides to start over.
        if (CHARGE_UNKNOWN.includes(code)) setUnknown(true);
        // So does a key that was already used for another request.
        if (["agent_run_failed", "agent_call_failed", "agent_answer_invalid", "agent_idempotency_key_conflict"].includes(code)) setAttempt(crypto.randomUUID());
        // The brief or its cost changed since the estimate: the person looks at the cost again before paying.
        if (code === "agent_estimate_stale" || code === "agent_estimate_required") setEstimate(null);
        return null;
      }
      return json.data;
    } catch {
      setError("default");
      return null;
    }
  }

  async function seeCost() {
    setBusy("estimate");
    const found = await post<BrandOsProposalEstimate>("/estimate");
    setEstimate(found);
    if (found) {
      setBrandHasCategory(found.brand_has_category);
      setCategoryHint(found.category_hint ?? "");
    }
    setBusy(null);
  }

  async function ask() {
    if (!estimate) return;
    setBusy("run");
    const answer = await post<BrandOsProposalResult>("", {
      headers: { "Idempotency-Key": attempt }, body: { revision: estimate.revision, cap_micro_usd: estimate.cap_micro_usd }
    });
    if (answer) {
      setResult(answer);
      setApplied(null);
      // Nothing starts ticked. A verified quote says the passage is in the brief, not that the
      // proposal follows from it: the person reads each one and ticks what they agree with.
      setSelection({ category: false, stance: false, lexicon_terms: [], topics: [], questions: [] });
      // When the agent proposed a category that can be accepted, the field starts empty: leaving the agent's unticked must
      // not save, unseen, a category nobody chose. Otherwise it starts from what the brand was filed under.
      if (!wroteCategory) setOwnCategory(answer.proposal.category?.verified ? "" : categoryHint);
    }
    setBusy(null);
  }

  async function apply() {
    if (!result) return;
    setBusy("apply");
    const done = await post<BrandOsApplyResult>("/apply", { body: { run_id: result.run_id, selection, category_value: writesCategory ? ownCategory : undefined } });
    setApplied(done);
    // The brand has its category from now on: there is nothing left to write here.
    if (done?.category_applied) setBrandHasCategory(true);
    setBusy(null);
  }

  const toggle = (list: "lexicon_terms" | "topics" | "questions", value: string) => setSelection((current) => ({
    ...current, [list]: current[list].includes(value) ? current[list].filter((item) => item !== value) : [...current[list], value]
  }));
  const source = (item: { quote: string; source_field: string; verified: boolean }) => (
    <small className={item.verified ? "brief-proposal__source" : "brief-proposal__source brief-proposal__source--unverified"}>
      {item.verified ? t("from", { field: fieldLabel(item.source_field), quote: item.quote }) : t("unverified")}
    </small>
  );
  const ticked = (selection.category ? 1 : 0) + (selection.stance ? 1 : 0) + selection.lexicon_terms.length + selection.topics.length + selection.questions.length;
  const proposal = result?.proposal;
  const nothing = proposal && !proposal.category && !proposal.stance && proposal.lexicon_terms.length + proposal.topics.length + proposal.questions.length === 0;
  // The brand has no category and the person has not taken one from the agent, because it proposed none, proposed one that
  // cannot be accepted, or proposed one they do not agree with: a quote that checks out says the words are in the brief, not
  // that the category is right. They write it here, where they apply, so what was paid for can always be applied in this panel.
  const agentCategoryOffered = Boolean(proposal?.category?.verified);
  const writesCategory = brandHasCategory === false && Boolean(proposal) && !(agentCategoryOffered && selection.category);

  if (!approved) return <p className="brief-history__quiet">{t("needsApproval")}</p>;

  return (
    <div className="brief-proposal">
      <div className="brief-proposal__bar">
        {estimate ? (
          <p className={estimate.allowed ? "brief-feedback" : "brief-feedback brief-feedback--error"}>
            {estimate.allowed
              ? t("cost", { cap: usd(estimate.cap_micro_usd), model: estimate.model })
              : t("aboveLimit", { cap: usd(estimate.cap_micro_usd), limit: usd(estimate.limit_micro_usd) })}
            {estimate.allowed && !estimate.brand_has_category && !result ? ` ${t("noCategoryYet")}` : ""}
          </p>
        ) : <span />}
        {unknown ? (
          <button className="admin-button" disabled={busy !== null} type="button"
            onClick={() => { setAttempt(crypto.randomUUID()); setEstimate(null); setUnknown(false); setError(null); }}>
            {t("startOver")}
          </button>
        ) : estimate?.allowed ? (
          <button className="admin-button admin-button--primary" disabled={busy !== null} onClick={() => void ask()} type="button">
            {busy === "run" ? t("asking") : t("ask", { cap: usd(estimate.cap_micro_usd) })}
          </button>
        ) : (
          <button className="admin-button" disabled={busy !== null} onClick={() => void seeCost()} type="button">
            {busy === "estimate" ? t("estimating") : t("estimate")}
          </button>
        )}
      </div>
      {error ? <p className="brief-feedback brief-feedback--error" role="alert">{t(`errors.${error}`)}</p> : null}

      {result && proposal ? (
        <>
          <p className="brief-feedback" role="status">
            {t("spent", { cost: usd(result.cost_micro_usd), input: result.input_tokens, output: result.output_tokens })}
            {result.replayed ? ` ${t("replayed")}` : ""}
          </p>
          {nothing ? <p className="brief-history__quiet">{t("empty")}</p> : null}

          {proposal.category ? (
            <fieldset className="brief-proposal__group">
              <legend>{t("category")}</legend>
              <label className="brief-proposal__item">
                <input checked={selection.category} disabled={!proposal.category.verified}
                  onChange={() => setSelection((current) => ({ ...current, category: !current.category }))} type="checkbox" />
                <span><strong>{proposal.category.value}</strong>{source(proposal.category)}</span>
              </label>
            </fieldset>
          ) : null}

          {/* Whether the subject is consumed or is a matter people take a position on. Like everything else here, the
              agent only proposes it with the line of the brief it read it from, and it is written when a person ticks it. */}
          {proposal.stance ? (
            <fieldset className="brief-proposal__group">
              <legend>{t("stance")}</legend>
              <label className="brief-proposal__item">
                <input checked={selection.stance} disabled={!proposal.stance.verified}
                  onChange={() => setSelection((current) => ({ ...current, stance: !current.stance }))} type="checkbox" />
                <span><strong>{t(`stanceKind.${proposal.stance.kind}`)}</strong>{source(proposal.stance)}</span>
              </label>
              <small className="brief-proposal__source">{t("stanceHelp")}</small>
            </fieldset>
          ) : null}

          {writesCategory && !nothing ? (
            <fieldset className="brief-proposal__group">
              <legend>{t("ownCategory")}</legend>
              <label className="new-study-field">
                <span>{t(agentCategoryOffered ? "ownCategoryInstead" : "ownCategoryHint")}</span>
                <input className="filter-input new-study-input" disabled={busy !== null} maxLength={160} value={ownCategory}
                  onChange={(event) => { setOwnCategory(event.target.value); setWroteCategory(true); setApplied(null); }} />
              </label>
            </fieldset>
          ) : null}

          {proposal.lexicon_terms.length > 0 ? (
            <fieldset className="brief-proposal__group">
              <legend>{t("lexicon")}</legend>
              {proposal.lexicon_terms.map((item) => (
                <label className="brief-proposal__item" key={item.term}>
                  <input checked={selection.lexicon_terms.includes(item.term)} disabled={!item.verified}
                    onChange={() => toggle("lexicon_terms", item.term)} type="checkbox" />
                  <span><strong>{item.term}</strong>{source(item)}</span>
                </label>
              ))}
            </fieldset>
          ) : null}

          {proposal.topics.length > 0 ? (
            <fieldset className="brief-proposal__group">
              <legend>{t("topics")}</legend>
              {proposal.topics.map((item) => (
                <label className="brief-proposal__item" key={item.key}>
                  <input checked={selection.topics.includes(item.key)} disabled={!item.verified} onChange={() => toggle("topics", item.key)} type="checkbox" />
                  <span><strong>{item.name}</strong><span className="brief-proposal__text">{item.definition}</span>{source(item)}</span>
                </label>
              ))}
            </fieldset>
          ) : null}

          {proposal.questions.length > 0 ? (
            <fieldset className="brief-proposal__group">
              <legend>{t("questions")}</legend>
              {proposal.questions.map((item) => (
                <label className="brief-proposal__item" key={item.key}>
                  <input checked={selection.questions.includes(item.key)} disabled={!item.verified}
                    onChange={() => toggle("questions", item.key)} type="checkbox" />
                  <span>
                    <strong>{item.text}</strong>
                    <span className="brief-proposal__text">{t(`scope.${item.scope}`)}</span>
                    <span className="brief-proposal__text">{item.options.map((option) => option.definition).join(" · ")}</span>
                    {source(item)}
                  </span>
                </label>
              ))}
            </fieldset>
          ) : null}

          {nothing ? null : (
            <div className="brief-proposal__bar">
              <span aria-live="polite" className={applied ? "brief-feedback brief-feedback--success" : "brief-feedback"} role="status">
                {applied ? t("applied", {
                  category: applied.category_applied ? 1 : 0, lexicon: applied.lexicon_added,
                  topics: applied.topics_added.length, questions: applied.questions_added.length
                }) : ""}
                {applied && applied.lexicon_known.length > 0
                  ? ` ${t("wordsKnown", { count: applied.lexicon_known.length, words: applied.lexicon_known.join(", ") })}` : ""}
                {applied && applied.lexicon_no_room.length > 0
                  ? ` ${t("wordsNoRoom", { count: applied.lexicon_no_room.length, words: applied.lexicon_no_room.join(", ") })}` : ""}
                {applied && applied.topics_skipped.length + applied.questions_skipped.length > 0 && !applied.questions_error
                  ? ` ${t("skipped", { count: applied.topics_skipped.length + applied.questions_skipped.length })}` : ""}
                {applied?.questions_error ? ` ${t("questionsError", { reason: applied.questions_error })}` : ""}
                {applied?.stance_applied ? ` ${t("stanceApplied")}` : ""}
                {applied?.stance_kept ? ` ${t("stanceKept")}` : ""}
                {applied?.stance_error ? ` ${t("stanceError", { reason: applied.stance_error })}` : ""}
              </span>
              <button className="admin-button admin-button--primary" disabled={busy !== null || (ticked === 0 && !(writesCategory && ownCategory.trim()))}
                onClick={() => void apply()} type="button">
                {busy === "apply" ? t("applying") : t("apply", { count: ticked })}
              </button>
            </div>
          )}
        </>
      ) : null}
    </div>
  );
}
