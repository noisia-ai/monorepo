"use client";

import { type ClipboardEvent, type FormEvent, type KeyboardEvent, type ReactNode, useCallback, useEffect, useId, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";

import { useBrandContextPreparation } from "./BrandContextPreparationNotice";
import { CallIntake, forgetRememberedCall, type CallBrandFields } from "@/components/engagements/CallIntake";
import { emptyFirstEngagement, firstEngagementIntake } from "@/lib/engagements/first-engagement";
import type { IntakeBrandField } from "@/lib/engagements/transcript-to-intake";
import { WorkspaceTimezoneField } from "@/components/admin/WorkspaceTimezoneField";
import { browserWorkspaceTimezone, DEFAULT_WORKSPACE_TIMEZONE } from "@/lib/timezone-catalog";
import { Icon } from "@/components/ui/Icon";
import { COUNTRY_OPTIONS } from "@/lib/country-catalog";
import { closestIndustry, industryNamed, INDUSTRY_OPTIONS, INDUSTRY_SEARCH_ALIASES, subindustriesForIndustry } from "@/lib/industry-catalog";
import { slugify } from "@/lib/slug";
import { BRAND_KNOWLEDGE_NOTES_MAX_CHARS } from "@/lib/data-os/brand-automatic-knowledge";
import {
  acceptResearchedList, emptyResearchAcceptance, sameBrandName, withdrawResearchAcceptance, type ResearchAcceptance
} from "@/lib/data-os/research-acceptance";

export type ComboOption = {
  value: string;
  label: string;
  keywords?: readonly string[];
};

export type BrandFormSurface = "study" | "workspace";

type BrandIntakeAiDraft = {
  strategic_description: string;
  aliases: string[];
  competitors: string[];
  knowledge_base_notes: string;
  research_assumptions: string[];
};

const industryOptions = INDUSTRY_OPTIONS.map((industry) => ({
  value: industry,
  label: industry,
  keywords: INDUSTRY_SEARCH_ALIASES.get(industry) ?? []
}));

type BrandResearchEstimate = { allowed: boolean; cap_micro_usd: number; limit_micro_usd: number; max_web_searches: number; model: string };
type BrandResearchReceipt = { cost_micro_usd: number; replayed: boolean; web_searches: number };
/** After these the attempt is closed, or its key belongs to another request: the next one needs its own receipt. */
const RESEARCH_ATTEMPT_CLOSED = ["agent_run_failed", "agent_call_failed", "agent_answer_invalid", "agent_idempotency_key_conflict"];
/** After these the money may be gone: the next attempt is a new charge, and only a person starts it. */
const RESEARCH_CHARGE_UNKNOWN = ["agent_outcome_unknown", "agent_settle_failed"];

/** What the call said the industry is, with the closest one of the catalog for the person to confirm. */
export function IndustryFromCall({ closest, disabled, onUse, said }: {
  closest: string | null; disabled?: boolean; onUse: (industry: string) => void; said: string;
}) {
  const t = useTranslations("BrandOs.form");
  return (
    <p className="brief-feedback" role="status">
      {closest ? t("industryFromCallClosest", { said, closest }) : t("industryFromCallNone", { said })}
      {closest ? " " : null}
      {closest ? (
        <button className="admin-button" disabled={disabled} onClick={() => onUse(closest)} type="button">{t("industryUseClosest", { closest })}</button>
      ) : null}
    </p>
  );
}

export function BrandOsForm({ agentSpendAllowed = false, clientContext, mfpOptInAllowed = false }: {
  /** Whether this person may make a paid call of the intake agent. The server decides again; this only says what to offer. */
  agentSpendAllowed?: boolean;
  clientContext?: { organizationId: string; organizationName: string };
  mfpOptInAllowed?: boolean;
}) {
  const t = useTranslations("BrandOs.form");
  const tCall = useTranslations("Engagements.call");
  const locale = useLocale();
  const router = useRouter();
  const preparation = useBrandContextPreparation(false);
  // The brand's first engagement and the call it came from. Only the team sees it; a client creating its own brand has none.
  const [firstEngagement, setFirstEngagement] = useState(() => emptyFirstEngagement());
  // The call is being saved, priced or read. Creating the brand now would leave the call and a paid reading behind.
  const [callBusy, setCallBusy] = useState(false);
  const [brandValue, setBrandValue] = useState("");
  const [displayNameValue, setDisplayNameValue] = useState("");
  const [organizationValue, setOrganizationValue] = useState("");
  const [countryValues, setCountryValues] = useState(["MX"]);
  const [industryValue, setIndustryValue] = useState("");
  const [subindustryValues, setSubindustryValues] = useState<string[]>([]);
  // What the call said the industry is, when the catalog has no such name. Shown until the person chooses one.
  const [callIndustry, setCallIndustry] = useState<{ closest: string | null; said: string } | null>(null);
  const [descriptionValue, setDescriptionValue] = useState("");
  const [aliasValues, setAliasValues] = useState<string[]>([]);
  const [competitorValues, setCompetitorValues] = useState<string[]>([]);
  const [knowledgeNotesValue, setKnowledgeNotesValue] = useState("");
  const [timezoneValue, setTimezoneValue] = useState(DEFAULT_WORKSPACE_TIMEZONE);
  const [mfpOptIn, setMfpOptIn] = useState(false);
  useEffect(() => { setTimezoneValue(browserWorkspaceTimezone()); }, []);
  const [aiDraft, setAiDraft] = useState<BrandIntakeAiDraft | null>(null);
  const [aiStatus, setAiStatus] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [aiError, setAiError] = useState<string | null>(null);
  // The most the research can cost, for exactly what would be sent. It is shown before the paid call and sent with it.
  const [aiEstimate, setAiEstimate] = useState<(BrandResearchEstimate & { refine: string; signature: string }) | null>(null);
  const [aiReceipt, setAiReceipt] = useState<BrandResearchReceipt | null>(null);
  // What the form took from the paid research, and the brand that research was about.
  const [research, setResearch] = useState<ResearchAcceptance | null>(null);
  // The brand whose accepted research was just taken out of the form, to say so.
  const [aiWithdrawnBrand, setAiWithdrawnBrand] = useState<string | null>(null);
  // The last research went out and nobody knows how it ended. It was counted at its cap.
  const [aiUnknown, setAiUnknown] = useState(false);
  const [aiRefineInstruction, setAiRefineInstruction] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const subindustryOptions = useMemo(
    () => subindustriesForIndustry(industryValue).map((subindustry) => ({ value: subindustry, label: subindustry })),
    [industryValue]
  );

  function updateIndustry(value: string) {
    setIndustryValue(value);
  }

  const organizationName = clientContext?.organizationName ?? organizationValue.trim();
  const aiContextReady = brandValue.trim().length >= 2
    && organizationName.length >= 2
    && industryValue.trim().length >= 2
    && subindustryValues.length > 0;
  const generateIntakeDraft = useCallback(async (refineInstruction = "") => {
    if (!aiContextReady || !agentSpendAllowed) return;
    const refine = refineInstruction.trim();
    const payload = {
      brand: brandValue.trim(),
      display_name: displayNameValue.trim(),
      organization_name: organizationName,
      countries: countryValues,
      industry: industryValue.trim(),
      subindustries: subindustryValues,
      description: descriptionValue,
      aliases: aliasValues,
      competitors: competitorValues,
      knowledge_notes: knowledgeNotesValue,
      locale,
      refine_instruction: refine || undefined
    };
    const signature = JSON.stringify(payload);
    const refusal = (code: unknown) => new Error(typeof code === "string" && t.has(`aiErrors.${code}`) ? t(`aiErrors.${code}`) : t("aiError"));
    setAiStatus("loading");
    setAiError(null);
    try {
      // The first click asks what this exact research would cost at most. Counting is free and nothing is researched yet.
      if (aiEstimate?.signature !== signature) {
        const res = await fetch("/api/brands/intake-suggestions?estimate=1", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: signature
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok || !json.estimate) throw refusal(json?.error);
        setAiEstimate({ ...(json.estimate as BrandResearchEstimate), refine, signature });
        setAiReceipt(null);
        setAiStatus("idle");
        return;
      }
      if (!aiEstimate.allowed) { setAiStatus("idle"); return; }
      // The second click pays. The key belongs to this exact request: sending it again returns the stored answer.
      const intent = preparation.forUnfundedRequest("brand-research", payload);
      const res = await fetch("/api/brands/intake-suggestions", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": intent.idempotency_key },
        body: JSON.stringify({ ...payload, cap_micro_usd: aiEstimate.cap_micro_usd })
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (RESEARCH_ATTEMPT_CLOSED.includes(json?.error)) preparation.accepted("brand-research");
        if (RESEARCH_CHARGE_UNKNOWN.includes(json?.error)) setAiUnknown(true);
        // What was typed since the cost was shown made the call dearer: the cost is shown again before paying.
        if (json?.error === "agent_estimate_stale" || json?.error === "agent_estimate_required") setAiEstimate(null);
        throw refusal(json?.error);
      }
      preparation.accepted("brand-research");
      // A second research of the same brand adds to what the first one gave; one of another brand starts its own account.
      setResearch((current) => (current && sameBrandName(current.brand, payload.brand) ? current : emptyResearchAcceptance(payload.brand)));
      setAiWithdrawnBrand(null);
      setAiDraft(json.suggestions as BrandIntakeAiDraft);
      setAiReceipt((json.receipt ?? null) as BrandResearchReceipt | null);
      setAiEstimate(null);
      setAiStatus("ready");
    } catch (err) {
      setAiStatus("error");
      setAiError(err instanceof Error ? err.message : t("aiError"));
    }
  }, [
    agentSpendAllowed,
    aiContextReady,
    aiEstimate,
    aliasValues,
    brandValue,
    competitorValues,
    countryValues,
    descriptionValue,
    displayNameValue,
    industryValue,
    knowledgeNotesValue,
    locale,
    organizationName,
    preparation,
    subindustryValues,
    t
  ]);

  const usd = (micro: number) => new Intl.NumberFormat(locale, { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(micro / 1_000_000);
  /** The cost that was shown for this very button, if it still stands. */
  const shownCost = (refine: string) => (aiEstimate && aiEstimate.refine === refine.trim() ? aiEstimate : null);
  const researchLocked = !aiContextReady || aiStatus === "loading" || !agentSpendAllowed;
  /** After an attempt of unknown end, the button only clears it: asking again is a new charge the person starts on purpose. */
  function startResearchOver() {
    preparation.accepted("brand-research");
    setAiEstimate(null);
    setAiUnknown(false);
    setAiError(null);
    setAiStatus("idle");
  }

  function acceptListSuggestions(current: string[], suggestions: string[], setter: (values: string[]) => void) {
    setter(acceptResearchedList(current, suggestions).values);
  }

  /** Accepts a list the research suggested, and remembers which of its values came from it. */
  function acceptResearchedSuggestions(field: "aliases" | "competitors", current: string[], suggestions: string[], setter: (values: string[]) => void) {
    const { values, added } = acceptResearchedList(current, suggestions);
    setter(values);
    setResearch((accepted) => (accepted ? { ...accepted, [field]: Array.from(new Set([...accepted[field], ...added])) } : accepted));
  }

  /**
   * The form now names another brand than the one that was researched. What
   * was accepted from that research goes, with the suggestions still on
   * screen: it was about another brand. Returns the lists as they are left,
   * for whoever is about to add to them in the same step.
   */
  function leaveResearchedBrand(nextBrand: string) {
    const kept = { aliases: aliasValues, competitors: competitorValues };
    if (!research || !nextBrand.trim() || sameBrandName(research.brand, nextBrand)) return kept;
    const cleaned = withdrawResearchAcceptance(
      { aliases: aliasValues, competitors: competitorValues, description: descriptionValue, notes: knowledgeNotesValue }, research);
    setAliasValues(cleaned.aliases);
    setCompetitorValues(cleaned.competitors);
    setDescriptionValue(cleaned.description);
    setKnowledgeNotesValue(cleaned.notes);
    if (cleaned.withdrawn > 0 || aiDraft) setAiWithdrawnBrand(research.brand);
    setResearch(null);
    setAiDraft(null);
    setAiEstimate(null);
    return { aliases: cleaned.aliases, competitors: cleaned.competitors };
  }

  function updateAiDraft(patch: Partial<BrandIntakeAiDraft>) {
    setAiDraft((current) => (current ? { ...current, ...patch } : current));
  }

  /** Places what the person accepted from the call. A value the form's lists do not have is left for the person to choose. */
  function placeCallBrandFields(fields: CallBrandFields): IntakeBrandField[] {
    const unplaced: IntakeBrandField[] = [];
    const text = (field: IntakeBrandField) => (typeof fields[field] === "string" ? (fields[field] as string).trim() : "");
    const items = (field: IntakeBrandField) => (Array.isArray(fields[field]) ? fields[field] as string[] : []);
    // The call may name another brand than the one that was researched before it was read.
    const lists = text("brand_name") ? leaveResearchedBrand(text("brand_name")) : { aliases: aliasValues, competitors: competitorValues };
    if (text("organization_name")) setOrganizationValue(text("organization_name"));
    if (text("brand_name")) setBrandValue(text("brand_name"));
    if (text("description")) setDescriptionValue(text("description"));
    if (text("industry")) {
      const industry = industryNamed(text("industry"));
      if (industry) setIndustryValue(industry); else unplaced.push("industry");
      // An industry the catalog does not have is never saved by itself: the person sees what was said and the closest one there is.
      setCallIndustry(industry ? null : { said: text("industry"), closest: closestIndustry(text("industry")) });
    }
    if (items("countries").length > 0) {
      const countries = items("countries").filter((code) => COUNTRY_OPTIONS.some((option) => option.value === code));
      if (countries.length > 0) setCountryValues(countries); else unplaced.push("countries");
    }
    if (items("aliases").length > 0) acceptListSuggestions(lists.aliases, items("aliases"), setAliasValues);
    if (items("competitors").length > 0) acceptListSuggestions(lists.competitors, items("competitors"), setCompetitorValues);
    return unplaced;
  }

  function preventImplicitSubmit(event: KeyboardEvent<HTMLFormElement>) {
    const target = event.target as HTMLElement | null;
    if (event.key !== "Enter") return;
    if (target?.tagName === "TEXTAREA" || target?.tagName === "BUTTON") return;
    event.preventDefault();
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    if (callBusy) { setError(tCall("waitForCall")); return; }
    const first = clientContext ? { intake: undefined } : firstEngagementIntake(firstEngagement);
    if ("error" in first) { setError(tCall("titleRequired")); return; }
    setIsSubmitting(true);

    const form = new FormData(event.currentTarget);
    const name = brandValue.trim();
    const slug = slugify(String(form.get("slug") ?? "").trim() || name);
    const rawCompetitors = competitorValues.join("\n");
    const rawAliases = aliasValues.join("\n");
    const rawKnowledgeNotes = knowledgeNotesValue.trim();
    const payload = {
      slug,
      name,
      display_name: displayNameValue.trim() || name,
      industry: industryValue.trim(),
      industry_sub: subindustryValues.join(", "),
      countries: countryValues,
      description: descriptionValue.trim(),
      brand_seed_handles: extractSeeds(rawAliases, 32),
      competitors: extractSeeds(rawCompetitors, 24),
      knowledge_notes: rawKnowledgeNotes,
      timezone: timezoneValue,
      status: "active"
    };
    const requestPayload = clientContext ? payload : {
      ...payload,
      organization_name: organizationValue.trim(),
      ...(mfpOptInAllowed && mfpOptIn ? {mfp_opt_in:true} : {})
    };

    try {
      // The first engagement is part of what is being asked: changing it is a new request with its own key.
      const createPayload = first.intake ? { ...requestPayload, intake: first.intake } : requestPayload;
      const intent = preparation.forUnfundedRequest("create-brand", createPayload);
      const res = await fetch("/api/brands", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": intent.idempotency_key },
        body: JSON.stringify({ ...createPayload, preparation: intent })
      });
      const json = await res.json().catch(() => ({}));
      // A reading of the call started elsewhere is still open: nothing was created, and the reason is said.
      if (!res.ok && json?.error === "transcript_reading_in_progress") throw new Error(tCall("waitForCall"));
      if (!res.ok) throw new Error(formatApiError(json, t("fallbackCreateError"), t("fieldFallback"), t("invalidFallback")));
      preparation.accepted("create-brand");
      forgetRememberedCall();
      // A brand born with its first engagement opens on that engagement's brief, where the accepted answers can be read and approved.
      const briefHref = json.intake?.engagement_id && typeof json.data?.slug === "string"
        ? `/brands/${encodeURIComponent(json.data.slug)}/briefs/${json.intake.engagement_id}` : null;
      router.push(clientContext
        ? `/signal/${encodeURIComponent(json.signal_workspace.slug)}/manage/brand-os`
        : briefHref ?? `/studio/brands/${json.data.id}/brand-os`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("fallbackCreateError"));
      setIsSubmitting(false);
    }
  }

  return (
    <form className="new-study-shell brand-os-shell admin-brand-intake" onKeyDown={preventImplicitSubmit} onSubmit={onSubmit}>
      {clientContext ? null : (
        <CallIntake disabled={isSubmitting} onBrandFields={placeCallBrandFields} onBusyChange={setCallBusy} onChange={setFirstEngagement}
          value={firstEngagement} />
      )}
      <section className="admin-section admin-intake-section admin-intake-section--raised">
        <div className="new-study-section-head">
          <p className="vitals-eyebrow">{t("identityEyebrow")}</p>
          <h2>{t("identityTitle")}</h2>
        </div>

        <div className="new-study-grid">
          <label className="new-study-field">
            <span>{t("brand")}</span>
            <input className="filter-input new-study-input" name="name" required minLength={2} maxLength={160} value={brandValue}
              onBlur={() => { leaveResearchedBrand(brandValue); }} onChange={(event) => setBrandValue(event.target.value)} />
          </label>
          <label className="new-study-field">
            <span>{t("displayName")}</span>
            <input className="filter-input new-study-input" name="display_name" maxLength={160} value={displayNameValue} onChange={(event) => setDisplayNameValue(event.target.value)} />
          </label>
        </div>

        <div className="new-study-grid">
          <label className={`new-study-field${clientContext ? " new-study-field--wide" : ""}`}>
            <span>{t("organization")}</span>
            {clientContext
              ? <span className="filter-input new-study-input" aria-readonly="true">{clientContext.organizationName}</span>
              : <input className="filter-input new-study-input" name="organization_name" required minLength={2} maxLength={180} value={organizationValue} onChange={(event) => setOrganizationValue(event.target.value)} />}
          </label>
          {!clientContext ? <label className="new-study-field">
              <span>{t("slug")}</span>
              <input className="filter-input new-study-input" name="slug" placeholder={t("slugPlaceholder")} />
            </label> : null}
        </div>

        <div className="new-study-grid">
          <TokenCatalogField
            label={t("countries")}
            name="countries"
            options={COUNTRY_OPTIONS}
            placeholder={t("countryPlaceholder")}
            values={countryValues}
            onChange={setCountryValues}
          />
          <CatalogCombobox
            label={t("industry")}
            name="industry"
            options={industryOptions}
            placeholder={t("industryPlaceholder")}
            required
            value={industryValue}
            onChange={updateIndustry}
          />
        </div>
        {callIndustry && !industryValue.trim()
          ? <IndustryFromCall closest={callIndustry.closest} disabled={isSubmitting} onUse={updateIndustry} said={callIndustry.said} /> : null}

        <div className="new-study-grid">
          <WorkspaceTimezoneField value={timezoneValue} onChange={setTimezoneValue} surface="study" disabled={isSubmitting} />
          <div aria-hidden="true" />
        </div>
        {mfpOptInAllowed ? <label className="admin-checkbox">
          <input type="checkbox" checked={mfpOptIn} disabled={isSubmitting}
            onChange={event=>setMfpOptIn(event.target.checked)} />
          <span>{t("mfpOptIn")}</span>
        </label> : null}

        <div className="new-study-grid">
          <TokenCatalogField
            allowCustom
            disabled={!industryValue.trim()}
            disabledHint={t("subindustryDisabled")}
            label={t("subindustry")}
            name="industry_sub"
            options={subindustryOptions}
            placeholder={t("subindustryPlaceholder")}
            values={subindustryValues}
            onChange={setSubindustryValues}
          />
          <div aria-hidden="true" />
        </div>
        <div className="brand-ai-start">
          <div>
            <p className="vitals-eyebrow">{t("aiEyebrow")}</p>
            <strong>{t("aiStartTitle")}</strong>
            <small>{t("aiBudgetHint")}</small>
            {agentSpendAllowed ? null : <small>{t("aiAdminOnly")}</small>}
            {aiEstimate ? (
              <small role="status">
                {aiEstimate.allowed
                  ? t("aiCost", { cap: usd(aiEstimate.cap_micro_usd), model: aiEstimate.model, searches: aiEstimate.max_web_searches })
                  : t("aiAboveLimit", { cap: usd(aiEstimate.cap_micro_usd), limit: usd(aiEstimate.limit_micro_usd) })}
              </small>
            ) : null}
            {aiReceipt ? (
              <small role="status">
                {t("aiSpent", { cost: usd(aiReceipt.cost_micro_usd), searches: aiReceipt.web_searches })}{aiReceipt.replayed ? ` ${t("aiReplayed")}` : ""}
              </small>
            ) : null}
            {aiWithdrawnBrand ? <small role="status">{t("aiWithdrawn", { brand: aiWithdrawnBrand })}</small> : null}
            {aiStatus === "error" && (
              <span className="brand-ai-inline-error" role="alert">
                <Icon name="alert" size={13} /> {aiError ?? t("aiError")}
              </span>
            )}
          </div>
          <button
            className="admin-button"
            type="button"
            disabled={researchLocked}
            onClick={() => {
              if (aiUnknown) startResearchOver(); else void generateIntakeDraft();
            }}
          >
            <Icon name={aiStatus === "loading" ? "spinner" : "sparkle"} size={14} /> {aiUnknown
              ? t("aiStartOver")
              : shownCost("")?.allowed ? t("aiStartConfirm", { cap: usd(shownCost("")!.cap_micro_usd) }) : t("aiStart")}
          </button>
        </div>
      </section>

      <section className="admin-section admin-intake-section">
        <div className="new-study-section-head">
          <p className="vitals-eyebrow">{t("seedsEyebrow")}</p>
          <h2>{t("seedsTitle")}</h2>
        </div>

        <div className="new-study-grid">
          <TokenInputField
            label={t("aliases")}
            name="brand_seed_handles"
            placeholder={t("aliasesPlaceholder")}
            values={aliasValues}
            loading={aiStatus === "loading" && aliasValues.length === 0}
            suggestionTitle={t("aiAliasesTitle")}
            suggestionValues={aiDraft?.aliases}
            suggestionLabels={{ accept: t("aiAccept"), discard: t("aiDiscard") }}
            onAcceptSuggestion={() => {
              acceptResearchedSuggestions("aliases", aliasValues, aiDraft?.aliases ?? [], setAliasValues);
              updateAiDraft({ aliases: [] });
            }}
            onDiscardSuggestion={() => updateAiDraft({ aliases: [] })}
            onChange={setAliasValues}
          />
          <TokenInputField
            label={t("competitors")}
            name="competitors"
            placeholder={t("competitorsPlaceholder")}
            values={competitorValues}
            loading={aiStatus === "loading" && competitorValues.length === 0}
            suggestionTitle={t("aiCompetitorsTitle")}
            suggestionValues={aiDraft?.competitors}
            suggestionLabels={{ accept: t("aiAccept"), discard: t("aiDiscard") }}
            onAcceptSuggestion={() => {
              acceptResearchedSuggestions("competitors", competitorValues, aiDraft?.competitors ?? [], setCompetitorValues);
              updateAiDraft({ competitors: [] });
            }}
            onDiscardSuggestion={() => updateAiDraft({ competitors: [] })}
            onChange={setCompetitorValues}
          />
        </div>

        <SmartTextareaField
          label={t("description")}
          loading={aiStatus === "loading" && !descriptionValue.trim()}
          maxLength={12000}
          name="description"
          suggestionText={aiDraft?.strategic_description}
          suggestionTitle={t("aiDescriptionTitle")}
          suggestionLabels={{ accept: t("aiAccept"), discard: t("aiDiscard") }}
          value={descriptionValue}
          onAcceptSuggestion={() => {
            setDescriptionValue(aiDraft?.strategic_description ?? "");
            setResearch((accepted) => (accepted ? { ...accepted, description: aiDraft?.strategic_description ?? null } : accepted));
            updateAiDraft({ strategic_description: "" });
          }}
          onDiscardSuggestion={() => updateAiDraft({ strategic_description: "" })}
          onChange={setDescriptionValue}
        />

        <small className="new-study-hint">
          {t("competitorsHint")}
        </small>

        <SmartTextareaField
          label={t("notes")}
          loading={aiStatus === "loading" && !knowledgeNotesValue.trim()}
          maxLength={BRAND_KNOWLEDGE_NOTES_MAX_CHARS}
          name="knowledge_notes"
          placeholder={t("notesPlaceholder")}
          suggestionText={aiDraft?.knowledge_base_notes}
          suggestionTitle={t("aiKnowledgeTitle")}
          suggestionLabels={{ accept: t("aiAccept"), discard: t("aiDiscard") }}
          value={knowledgeNotesValue}
          onAcceptSuggestion={() => {
            setKnowledgeNotesValue(aiDraft?.knowledge_base_notes ?? "");
            setResearch((accepted) => (accepted ? { ...accepted, notes: aiDraft?.knowledge_base_notes ?? null } : accepted));
            updateAiDraft({ knowledge_base_notes: "", research_assumptions: [] });
          }}
          onDiscardSuggestion={() => updateAiDraft({ knowledge_base_notes: "", research_assumptions: [] })}
          onChange={setKnowledgeNotesValue}
        />
        <div className="brand-ai-refine">
          <div>
            <p className="vitals-eyebrow">{t("aiEyebrow")}</p>
            <strong>{aiStatus === "loading" ? t("aiGenerating") : t("aiRefineTitle")}</strong>
          </div>
          <input
            className="filter-input new-study-input"
            placeholder={t("aiRefinePlaceholder")}
            value={aiRefineInstruction}
            onChange={(event) => setAiRefineInstruction(event.target.value)}
          />
          <button
            className="admin-button brand-ai-refine-button"
            type="button"
            disabled={researchLocked || aiUnknown}
            onClick={() => {
              void generateIntakeDraft(aiRefineInstruction);
            }}
          >
            <Icon name={aiStatus === "loading" ? "spinner" : "sparkle"} size={14} /> {aiRefineInstruction.trim() && shownCost(aiRefineInstruction)?.allowed
              ? t("aiRegenerateConfirm", { cap: usd(shownCost(aiRefineInstruction)!.cap_micro_usd) }) : t("aiRegenerate")}
          </button>
        </div>
      </section>

      <footer className="new-study-actions admin-intake-actions">
        {error && (
          <p className="new-study-error" role="alert">
            <Icon name="alert" size={14} /> {error}
          </p>
        )}
        <button className="admin-button admin-button--primary" type="submit" disabled={isSubmitting || callBusy}>
          {isSubmitting ? (
            <>
              <Icon name="spinner" size={14} /> {t("creating")}
            </>
          ) : (
            <>
              <Icon name="save" size={14} /> {t(clientContext ? "createClient" : "create")}
            </>
          )}
        </button>
      </footer>
    </form>
  );
}

function SmartTextareaField({
  label,
  loading,
  maxLength,
  name,
  placeholder,
  suggestionLabels,
  suggestionText,
  suggestionTitle,
  value,
  onAcceptSuggestion,
  onChange,
  onDiscardSuggestion
}: {
  label: string;
  loading: boolean;
  maxLength?: number;
  name: string;
  placeholder?: string;
  suggestionLabels?: { accept: string; discard: string };
  suggestionText?: string;
  suggestionTitle?: string;
  value: string;
  onAcceptSuggestion?: () => void;
  onChange: (value: string) => void;
  onDiscardSuggestion?: () => void;
}) {
  const t = useTranslations("BrandOs.form");
  const suggestionReady = Boolean(suggestionText?.trim() && suggestionLabels && suggestionTitle && onAcceptSuggestion && onDiscardSuggestion);
  const [expanded, setExpanded] = useState(false);

  return (
    <label className="new-study-field new-study-field--wide">
      <span>{label}</span>
      <div className={`smart-textarea-wrap${expanded ? " smart-textarea-wrap--expanded" : ""}`}>
        <button
          aria-label={t(expanded ? "collapseField" : "expandField")}
          className="textarea-expand-toggle"
          type="button"
          onClick={() => setExpanded((value) => !value)}
        >
          <Icon name={expanded ? "minimize" : "maximize"} size={14} />
        </button>
        <textarea
          className="filter-input new-study-textarea new-study-textarea--expandable"
          maxLength={maxLength}
          name={name}
          placeholder={loading ? "" : placeholder}
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
        {loading && (
          <div className="smart-field-skeleton smart-field-skeleton--textarea" aria-hidden="true">
            <span className="smart-skeleton-line smart-skeleton-line--wide" />
            <span className="smart-skeleton-line" />
            <span className="smart-skeleton-line smart-skeleton-line--short" />
          </div>
        )}
      </div>
      {suggestionReady && suggestionLabels && suggestionTitle && onAcceptSuggestion && onDiscardSuggestion && (
        <InlineAiSuggestion
          labels={suggestionLabels}
          title={suggestionTitle}
          onAccept={onAcceptSuggestion}
          onDiscard={onDiscardSuggestion}
        >
          <pre>{suggestionText}</pre>
        </InlineAiSuggestion>
      )}
    </label>
  );
}

export function ExpandableTextareaField({
  defaultValue,
  label,
  maxLength,
  name,
  placeholder,
  surface = "study"
}: {
  defaultValue?: string;
  label: string;
  maxLength?: number;
  name: string;
  placeholder?: string;
  surface?: BrandFormSurface;
}) {
  const t = useTranslations("BrandOs.form");
  const [expanded, setExpanded] = useState(false);

  if (surface === "workspace") {
    return (
      <label className="workspace-field workspace-field--wide">
        <span>{label}</span>
        <textarea
          className="workspace-control workspace-control--textarea"
          defaultValue={defaultValue}
          maxLength={maxLength}
          name={name}
          placeholder={placeholder}
        />
      </label>
    );
  }

  return (
    <label className="new-study-field new-study-field--wide">
      <span>{label}</span>
      <div className={`smart-textarea-wrap${expanded ? " smart-textarea-wrap--expanded" : ""}`}>
        <button
          aria-label={t(expanded ? "collapseField" : "expandField")}
          className="textarea-expand-toggle"
          type="button"
          onClick={() => setExpanded((value) => !value)}
        >
          <Icon name={expanded ? "minimize" : "maximize"} size={14} />
        </button>
        <textarea
          className="filter-input new-study-textarea new-study-textarea--expandable"
          defaultValue={defaultValue}
          maxLength={maxLength}
          name={name}
          placeholder={placeholder}
        />
      </div>
    </label>
  );
}

function InlineAiSuggestion({
  children,
  title,
  labels,
  onAccept,
  onDiscard
}: {
  children: ReactNode;
  title: string;
  labels: { accept: string; discard: string };
  onAccept: () => void;
  onDiscard: () => void;
}) {
  return (
    <div className="field-ai-suggestion">
      <div className="field-ai-suggestion-head">
        <span><Icon name="sparkle" size={13} /> {title}</span>
        <div>
          <button type="button" onClick={onAccept}>{labels.accept}</button>
          <button type="button" onClick={onDiscard}>{labels.discard}</button>
        </div>
      </div>
      {children}
    </div>
  );
}

export function CatalogCombobox({
  disabled = false,
  disabledHint,
  label,
  name,
  options,
  placeholder,
  required = false,
  surface = "study",
  value,
  onChange
}: {
  disabled?: boolean;
  disabledHint?: string;
  label: string;
  name: string;
  options: readonly ComboOption[];
  placeholder: string;
  required?: boolean;
  surface?: BrandFormSurface;
  value: string;
  onChange: (value: string) => void;
}) {
  const t = useTranslations("BrandOs.form");
  const [isOpen, setIsOpen] = useState(false);
  const [browseAll, setBrowseAll] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const listboxId = useId();
  const normalizedValue = value.trim().toLowerCase();
  const exactMatch = options.some((option) => option.value.toLowerCase() === normalizedValue);
  const visibleOptions = (browseAll || exactMatch || !normalizedValue
    ? options
    : options.filter((option) => optionMatches(option, normalizedValue))
  ).slice(0, 10);
  const showCustom = value.trim() && !exactMatch && !disabled;

  function openCatalog() {
    if (disabled) return;
    setBrowseAll(true);
    setIsOpen(true);
    setActiveIndex(0);
  }

  function selectOption(option: ComboOption) {
    onChange(option.value);
    setIsOpen(false);
    setBrowseAll(false);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (disabled) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setIsOpen(true);
      setActiveIndex((index) => Math.min(index + 1, Math.max(visibleOptions.length - 1, 0)));
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((index) => Math.max(index - 1, 0));
    }
    if (event.key === "Enter") {
      event.preventDefault();
      const exact = options.find((option) => {
        const normalizedOption = option.value.toLowerCase();
        return normalizedOption === normalizedValue || option.label.toLowerCase() === normalizedValue;
      });
      const filtered = normalizedValue ? options.filter((option) => optionMatches(option, normalizedValue)) : visibleOptions;
      if (exact) {
        selectOption(exact);
      } else if (filtered.length === 1 && filtered[0]) {
        selectOption(filtered[0]);
      } else if (!normalizedValue && isOpen && visibleOptions[activeIndex]) {
        selectOption(visibleOptions[activeIndex]);
      } else {
        setIsOpen(false);
      }
    }
    if (event.key === "Escape") {
      setIsOpen(false);
    }
  }

  return (
    <label className={`${surface === "workspace" ? "workspace-field" : "new-study-field"} catalog-combo${disabled ? " catalog-combo--disabled" : ""}`}>
      <span>{label}</span>
      <div className="catalog-combo-control">
        <input
          autoComplete="off"
          className={surface === "workspace" ? "workspace-control" : "filter-input new-study-input"}
          disabled={disabled}
          name={name}
          placeholder={disabled ? disabledHint ?? placeholder : placeholder}
          required={required}
          role="combobox"
          aria-expanded={isOpen}
          aria-controls={listboxId}
          aria-autocomplete="list"
          value={value}
          onBlur={() => window.setTimeout(() => setIsOpen(false), 120)}
          onChange={(event) => {
            onChange(event.target.value);
            setBrowseAll(false);
            setIsOpen(true);
            setActiveIndex(0);
          }}
          onFocus={openCatalog}
          onKeyDown={onKeyDown}
        />
        <button
          aria-label={t("openCatalog", { label })}
          className="catalog-combo-trigger"
          disabled={disabled}
          type="button"
          onMouseDown={(event) => {
            event.preventDefault();
            if (isOpen) {
              setIsOpen(false);
            } else {
              openCatalog();
            }
          }}
        >
          <Icon name="chevron-down" size={14} />
        </button>
      </div>
      {isOpen && (
        <div className="catalog-combo-menu" id={listboxId} role="listbox">
          {visibleOptions.map((option, index) => {
            const isSelected = option.value.toLowerCase() === normalizedValue;
            return (
              <button
                aria-selected={isSelected}
                className="catalog-combo-option"
                data-highlighted={index === activeIndex ? "true" : undefined}
                key={option.value}
                type="button"
                role="option"
                onMouseDown={(event) => {
                  event.preventDefault();
                  selectOption(option);
                }}
              >
                <span>{option.label}</span>
                {isSelected ? <Icon aria-hidden name="check" size={14} /> : null}
              </button>
            );
          })}
          {showCustom && (
            <button
              className="catalog-combo-option catalog-combo-option--custom"
              type="button"
              role="option"
              aria-selected={false}
              onMouseDown={(event) => {
                event.preventDefault();
                onChange(value.trim());
                setIsOpen(false);
              }}
            >
              {t("useCustom", { value: value.trim() })}
            </button>
          )}
          {visibleOptions.length === 0 && !showCustom && (
            <span className="catalog-combo-empty">{t("noCatalogMatches")}</span>
          )}
        </div>
      )}
    </label>
  );
}

export function TokenCatalogField({
  allowCustom = false,
  disabled = false,
  disabledHint,
  label,
  name,
  options,
  placeholder,
  surface = "study",
  values,
  onChange
}: {
  allowCustom?: boolean;
  disabled?: boolean;
  disabledHint?: string;
  label: string;
  name: string;
  options: readonly ComboOption[];
  placeholder: string;
  surface?: BrandFormSurface;
  values: string[];
  onChange: (values: string[]) => void;
}) {
  const t = useTranslations("BrandOs.form");
  const [draft, setDraft] = useState("");
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const listboxId = useId();
  const selected = new Set(values);
  const normalizedDraft = draft.trim().toLowerCase();
  const matches = options
    .filter((option) => !selected.has(option.value))
    .filter((option) => !normalizedDraft || optionMatches(option, normalizedDraft))
    .slice(0, 8);
  const canUseCustom = allowCustom && draft.trim().length >= 2 && !matches.some((option) => option.value.toLowerCase() === normalizedDraft);

  function add(value: string) {
    const cleaned = value.trim();
    if (!cleaned || selected.has(cleaned)) return;
    onChange([...values, cleaned]);
    setDraft("");
  }

  function remove(value: string) {
    onChange(values.filter((item) => item !== value));
  }

  function openCatalog() {
    if (disabled) return;
    setIsOpen(true);
    setActiveIndex(0);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (disabled) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setIsOpen(true);
      setActiveIndex((index) => Math.min(index + 1, Math.max(matches.length - 1, 0)));
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((index) => Math.max(index - 1, 0));
    }
    if ((event.key === "Enter" || event.key === "Tab") && draft.trim()) {
      event.preventDefault();
      const exact = matches.find((option) => option.value.toLowerCase() === normalizedDraft || option.label.toLowerCase() === normalizedDraft);
      const selectedOption = exact ?? matches[activeIndex];
      if (selectedOption) {
        add(selectedOption.value);
      } else if (allowCustom) {
        add(draft);
      }
    }
    if (event.key === "Enter" && !draft.trim()) {
      event.preventDefault();
      openCatalog();
    }
    if (event.key === "Backspace" && !draft && values.length > 0) {
      event.preventDefault();
      remove(values[values.length - 1] ?? "");
    }
    if (event.key === "Escape") {
      setIsOpen(false);
    }
  }

  return (
    <label className={`${surface === "workspace" ? "workspace-field" : "new-study-field"} token-field${disabled ? " catalog-combo--disabled" : ""}`}>
      <span>{label}</span>
      <input name={name} type="hidden" value={values.join(", ")} />
      <div
        className={`token-input-shell token-input-shell--with-trigger${surface === "workspace" ? " workspace-token-input" : ""}`}
        onClick={() => {
          openCatalog();
        }}
      >
        {values.map((value) => (
          <Token key={value} label={options.find((option) => option.value === value)?.label ?? value} onRemove={() => remove(value)} surface={surface} />
        ))}
        <input
          autoComplete="off"
          className="token-input"
          disabled={disabled}
          placeholder={disabled ? disabledHint ?? placeholder : values.length === 0 ? placeholder : ""}
          role="combobox"
          aria-expanded={isOpen}
          aria-controls={listboxId}
          value={draft}
          onBlur={() => window.setTimeout(() => setIsOpen(false), 120)}
          onChange={(event) => {
            setDraft(event.target.value);
            setIsOpen(true);
          }}
          onFocus={() => {
            openCatalog();
          }}
          onKeyDown={onKeyDown}
        />
        <button
          aria-label={t("openCatalog", { label })}
          className="token-input-trigger"
          disabled={disabled}
          type="button"
          onMouseDown={(event) => {
            event.preventDefault();
            if (isOpen) {
              setIsOpen(false);
            } else {
              openCatalog();
            }
          }}
        >
          <Icon name="chevron-down" size={14} />
        </button>
      </div>
      {isOpen && !disabled && (matches.length > 0 || canUseCustom) && (
        <div className="token-field-menu" id={listboxId} role="listbox">
          {matches.map((option, index) => (
            <button
              aria-selected="false"
              className="catalog-combo-option"
              data-highlighted={index === activeIndex ? "true" : undefined}
              key={option.value}
              onMouseDown={(event) => {
                event.preventDefault();
                add(option.value);
                setIsOpen(false);
              }}
              role="option"
              type="button"
            >
              <span>{option.label}</span>
            </button>
          ))}
          {canUseCustom && (
            <button
              type="button"
              className="catalog-combo-option catalog-combo-option--custom"
              role="option"
              aria-selected={false}
              onMouseDown={(event) => {
                event.preventDefault();
                add(draft);
                setIsOpen(false);
              }}
            >
              {t("useCustom", { value: draft.trim() })}
            </button>
          )}
        </div>
      )}
    </label>
  );
}

export function TokenInputField({
  label,
  loading = false,
  name,
  placeholder,
  suggestionLabels,
  suggestionTitle,
  suggestionValues,
  surface = "study",
  values,
  onAcceptSuggestion,
  onDiscardSuggestion,
  onChange
}: {
  label: string;
  loading?: boolean;
  name: string;
  placeholder: string;
  suggestionLabels?: { accept: string; discard: string };
  suggestionTitle?: string;
  suggestionValues?: string[];
  surface?: BrandFormSurface;
  values: string[];
  onAcceptSuggestion?: () => void;
  onDiscardSuggestion?: () => void;
  onChange: (values: string[]) => void;
}) {
  const [draft, setDraft] = useState("");
  const suggestionReady = Boolean(suggestionValues?.length && suggestionLabels && suggestionTitle && onAcceptSuggestion && onDiscardSuggestion);

  function addMany(raw: string) {
    const next = extractSeeds(raw, 80);
    if (next.length === 0) return;
    onChange(Array.from(new Set([...values, ...next])).slice(0, 80));
    setDraft("");
  }

  function remove(value: string) {
    onChange(values.filter((item) => item !== value));
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter" || event.key === "Tab" || event.key === ",") {
      if (draft.trim()) {
        event.preventDefault();
        addMany(draft);
      }
    }
    if (event.key === "Backspace" && !draft && values.length > 0) {
      event.preventDefault();
      remove(values[values.length - 1] ?? "");
    }
  }

  function onPaste(event: ClipboardEvent<HTMLInputElement>) {
    const text = event.clipboardData.getData("text");
    if (text.includes("\n") || text.includes(",") || text.includes("\t")) {
      event.preventDefault();
      addMany(text);
    }
  }

  return (
    <label className={`${surface === "workspace" ? "workspace-field" : "new-study-field"} token-field`}>
      <span>{label}</span>
      <input name={name} type="hidden" value={values.join("\n")} />
      <div className={`token-input-shell token-input-shell--tall${surface === "workspace" ? " workspace-token-input" : ""}`}>
        {values.map((value) => (
          <Token key={value} label={value} onRemove={() => remove(value)} surface={surface} />
        ))}
        {loading && (
          <div className="token-input-skeleton" aria-hidden="true">
            <span className="smart-skeleton-line smart-skeleton-line--chip" />
            <span className="smart-skeleton-line smart-skeleton-line--short" />
          </div>
        )}
        <input
          autoComplete="off"
          className="token-input"
          placeholder={loading ? "" : values.length === 0 ? placeholder : ""}
          value={draft}
          onBlur={() => addMany(draft)}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={onKeyDown}
          onPaste={onPaste}
        />
      </div>
      {suggestionReady && suggestionLabels && suggestionTitle && onAcceptSuggestion && onDiscardSuggestion && (
        <InlineAiSuggestion
          labels={suggestionLabels}
          title={suggestionTitle}
          onAccept={onAcceptSuggestion}
          onDiscard={onDiscardSuggestion}
        >
          <div className="field-ai-chip-preview">
            {suggestionValues?.map((value) => <span key={value}>{value}</span>)}
          </div>
        </InlineAiSuggestion>
      )}
    </label>
  );
}

function Token({
  label,
  onRemove,
  surface = "study"
}: {
  label: string;
  onRemove: () => void;
  surface?: BrandFormSurface;
}) {
  const t = useTranslations("BrandOs.form");
  return (
    <span className={surface === "workspace" ? "workspace-chip" : "token-chip"}>
      {label}
      <button
        aria-label={t("removeToken", { label })}
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          onRemove();
        }}
        onMouseDown={(event) => {
          event.preventDefault();
          event.stopPropagation();
        }}
      >
        <Icon name="x" size={12} />
      </button>
    </span>
  );
}

function splitList(value: string) {
  return value
    .split(/\n|,|\t/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function optionMatches(option: ComboOption, normalizedQuery: string) {
  return [option.label, option.value, ...(option.keywords ?? [])].some((value) =>
    value.toLowerCase().includes(normalizedQuery)
  );
}

function extractSeeds(value: string, limit: number) {
  const seeds = splitList(value)
    .map(cleanSeedCandidate)
    .filter((item): item is string => Boolean(item));

  return Array.from(new Set(seeds)).slice(0, limit);
}

function cleanSeedCandidate(raw: string) {
  const tableCells = raw
    .split("|")
    .map((cell) => cell.replace(/\*\*/g, "").trim())
    .filter(Boolean);

  let item = raw;
  if (tableCells.length >= 2) {
    const firstCell = tableCells[0] ?? "";
    item = /^\d+$/.test(firstCell) ? tableCells[1] ?? firstCell : firstCell;
  }

  item = item
    .replace(/\*\*/g, "")
    .replace(/^\[\d+\]:\s*/, "")
    .replace(/^[#*\-\d.\s]+/, "")
    .replace(/\s+/g, " ")
    .trim();

  const lower = item.toLowerCase();
  const looksLikeContext =
    item.length > 80 ||
    /https?:\/\//i.test(item) ||
    /[\[\]{}]/.test(item) ||
    /\b(top|ranking|competidor|amenaza|por que|por qué|vistos desde|no solo|experiencia|promociones|meses sin|comunidad|destino|lujo|piel|perfumes|cabello)\b/i.test(lower);

  if (looksLikeContext || item.length < 2) return null;
  return item.slice(0, 240);
}

function formatApiError(
  json: { message?: string; details?: { fields?: Array<{ path?: string; message?: string }> } },
  fallback: string,
  fieldFallback: string,
  invalidFallback: string
) {
  const fields = json?.details?.fields;
  if (!Array.isArray(fields) || fields.length === 0) return json?.message ?? fallback;
  return fields
    .map((field) => `${field.path || fieldFallback}: ${field.message || invalidFallback}`)
    .join(" · ");
}
