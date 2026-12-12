"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { ArrowRight, CheckCircle, PencilSimple, WarningCircle } from "@phosphor-icons/react";
import type { BrandOnboardingConversationV1, BrandOnboardingEventV1, BrandOnboardingSheetValueV1 } from "@noisia/db";

import { WorkspaceTimezoneField } from "@/components/admin/WorkspaceTimezoneField";
import { CatalogCombobox, TokenCatalogField, TokenInputField } from "@/components/brands/BrandOsForm";
import { COUNTRY_OPTIONS } from "@/lib/country-catalog";
import { INDUSTRY_OPTIONS, INDUSTRY_SEARCH_ALIASES, subindustriesForIndustry } from "@/lib/industry-catalog";
import { appBrandPath } from "@/lib/navigation/app-navigation";
import { emptyOnboardingView, foldOnboardingEvents, type OnboardingFormItem, type OnboardingStepItem } from "@/lib/onboarding/conversation-view";
import { ONBOARDING_BRAND_FIELDS, type OnboardingField } from "@/lib/onboarding/field-catalog";

/**
 * The conversation in which a brand is created, and the brand's sheet beside it.
 *
 * Left, what happened, drawn from the conversation's log: the cards a person fills and sends, and the steps taken with
 * them. Right, everything known of the brand so far, with where each value came from. The page that was open and the
 * page opened again draw the same log, so closing it loses nothing; what is being typed into a card is kept as it is
 * typed.
 */

type Values = Record<string, BrandOnboardingSheetValueV1>;
type Issue = { key: string; issue: string };
type Answer = { conversation: BrandOnboardingConversationV1; events: BrandOnboardingEventV1[]; form_already_sent?: boolean };
const industryOptions = INDUSTRY_OPTIONS.map(industry => ({ value: industry, label: industry, keywords: INDUSTRY_SEARCH_ALIASES.get(industry) ?? [] }));
const fieldOf = (key: string) => ONBOARDING_BRAND_FIELDS.find(field => field.key === key) ?? null;
const asList = (value: unknown) => (Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []);
const asText = (value: unknown) => (typeof value === "string" ? value : "");
const filled = (value: unknown) => (Array.isArray(value) ? value.length > 0 : typeof value === "string" ? value.trim() !== "" : typeof value === "boolean");
const newKey = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`);

export function OnboardingConversation({ initial, organizationNames = [], classicHref }: {
  initial: { conversation: BrandOnboardingConversationV1; events: BrandOnboardingEventV1[] };
  /** The organizations there are, offered while one is typed: a name that already exists is that organization. */
  organizationNames?: readonly string[];
  classicHref: string;
}) {
  const t = useTranslations();
  const [conversation, setConversation] = useState(initial.conversation);
  const [view, setView] = useState(() => foldOnboardingEvents(emptyOnboardingView(), initial.events));
  const [failure, setFailure] = useState<string | null>(null);
  // On a phone the conversation and the sheet are two panels, one at a time; on a wide screen both are in view.
  const [panel, setPanel] = useState<"chat" | "sheet">("chat");
  const base = `/api/onboarding/conversations/${conversation.id}`;
  const take = useCallback((answer: Answer) => {
    setConversation(answer.conversation);
    setView(current => foldOnboardingEvents(current, answer.events));
  }, []);

  /** Sends a person's action. The answer is the conversation as it stands and what this request wrote. */
  const act = useCallback(async (action: Record<string, unknown>): Promise<{ ok: true } | { ok: false; code: string; issues: Issue[] }> => {
    setFailure(null);
    try {
      const response = await fetch(`${base}/actions`, { method: "POST", headers: { "content-type": "application/json", "Idempotency-Key": newKey() }, body: JSON.stringify(action) });
      const body = await response.json().catch(() => null) as { data?: Answer; error?: string; details?: { fields?: Issue[] } } | null;
      if (response.ok && body?.data) {
        if (body.data.form_already_sent) {
          // Another tab sent this card: this page reads the conversation as it is now.
          const fresh = await fetch(`${base}?after=${view.last_seq}`, { cache: "no-store" }).then(read => read.json()).catch(() => null) as { data?: Answer } | null;
          if (fresh?.data) take(fresh.data);
        } else take(body.data);
        return { ok: true };
      }
      const code = body?.error ?? "generic", issues = Array.isArray(body?.details?.fields) ? body.details.fields : [];
      if (!issues.length) setFailure(code);
      return { ok: false, code, issues };
    } catch { setFailure("network"); return { ok: false, code: "network", issues: [] }; }
  }, [base, take, view.last_seq]);

  const created = view.items.find((item): item is OnboardingStepItem => item.type === "step" && item.step_id === "create_brand" && item.state === "completed")?.brand ?? null;
  const pending = view.items.some(item => item.type === "form" && item.state === "pending");
  const closed = conversation.status !== "open";
  const finish = async () => {
    setFailure(null);
    const response = await fetch(`${base}/close`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ outcome: "completed" }) }).catch(() => null);
    const body = await response?.json().catch(() => null) as { data?: BrandOnboardingConversationV1; error?: string } | null;
    if (response?.ok && body?.data) setConversation(body.data); else setFailure(body?.error ?? "network");
  };
  const error = (code: string) => (t.has(`Onboarding.errors.${code}`) ? t(`Onboarding.errors.${code}`) : t("Onboarding.errors.generic"));

  const known = Object.values(conversation.sheet).filter(entry => filled(entry.value)).length;
  return <div className={`onboarding onboarding--${panel}`}>
    <div className="onboarding__tabs" role="tablist" aria-label={t("Onboarding.panels")}>
      <button type="button" role="tab" id="onboarding-tab-chat" aria-controls="onboarding-panel-chat" aria-selected={panel === "chat"} onClick={() => setPanel("chat")}>{t("Onboarding.chatLabel")}</button>
      <button type="button" role="tab" id="onboarding-tab-sheet" aria-controls="onboarding-panel-sheet" aria-selected={panel === "sheet"} onClick={() => setPanel("sheet")}>
        {t("Onboarding.sheet.title")}{known ? <span className="onboarding__count">{known}</span> : null}</button>
    </div>
    <section className="onboarding__chat" id="onboarding-panel-chat" aria-label={t("Onboarding.chatLabel")}>
      <p className="onboarding__message onboarding__message--agent">{t("Onboarding.intro")}</p>
      {view.items.map(item => item.type === "form"
        ? item.state === "pending" && !closed
          ? <FormCard key={item.form_id} act={act} base={base} conversation={conversation} form={item} organizationNames={organizationNames} />
          : <SentCard key={item.form_id} form={item} sheet={conversation.sheet} />
        : item.type === "step" ? <StepCard key={item.step_id} step={item} />
        : item.type === "message" ? <p key={item.seq} className={`onboarding__message onboarding__message--${item.author === "person" ? "person" : "agent"}`}>{item.text}</p>
        : null)}
      {created && !pending ? <section className="onboarding__card onboarding__card--ready" aria-label={t("Onboarding.ready.title")}>
        <h3>{t("Onboarding.ready.title")}</h3>
        <p>{t(closed ? "Onboarding.ready.finished" : "Onboarding.ready.body")}</p>
        <div className="onboarding__links">
          <Link className="admin-button admin-button--primary" href={appBrandPath(created.slug, "brand-context")} prefetch={false}>{t("Onboarding.ready.context")}<ArrowRight aria-hidden size={14} /></Link>
          <Link className="admin-button" href={appBrandPath(created.slug, "sources")} prefetch={false}>{t("Onboarding.ready.sources")}</Link>
          <Link className="admin-button" href={appBrandPath(created.slug, "briefs")} prefetch={false}>{t("Onboarding.ready.briefs")}</Link>
          {!closed ? <button className="admin-button" type="button" onClick={() => void finish()}>{t("Onboarding.ready.finish")}</button> : null}
        </div>
      </section> : null}
      {failure ? <p className="team-msg team-msg--error" role="alert">{error(failure)}</p> : null}
      {!created && !closed ? <p className="onboarding__aside"><Link href={classicHref} prefetch={false}>{t("Onboarding.classic")}</Link></p> : null}
    </section>
    <Sheet act={act} conversation={conversation} created={created} editable={!closed && !created} pendingFields={view.items.flatMap(item => item.type === "form" && item.state === "pending" ? item.fields : [])}
      organizationNames={organizationNames} />
  </div>;
}

/** One field of the catalog as a person fills it: the widgets the creation form already uses. */
function FieldInput({ field, value, values, onChange, organizationNames, disabled }: {
  field: OnboardingField; value: BrandOnboardingSheetValueV1 | undefined; values: Values; onChange: (value: BrandOnboardingSheetValueV1) => void;
  organizationNames: readonly string[]; disabled: boolean;
}) {
  const t = useTranslations();
  const label = t(field.label), name = `onboarding-${field.key}`;
  if (field.key === "countries") return <TokenCatalogField label={label} name={name} options={COUNTRY_OPTIONS} placeholder={t("BrandOs.form.countryPlaceholder")} values={asList(value)} onChange={onChange} disabled={disabled} />;
  if (field.key === "industry") return <CatalogCombobox label={label} name={name} options={industryOptions} placeholder={t("BrandOs.form.industryPlaceholder")} value={asText(value)} onChange={onChange} disabled={disabled} />;
  if (field.key === "industry_sub") {
    const industry = asText(values.industry);
    return <TokenCatalogField allowCustom label={label} name={name} options={subindustriesForIndustry(industry).map(item => ({ value: item, label: item }))}
      placeholder={t("BrandOs.form.subindustryPlaceholder")} values={asList(value)} onChange={onChange} disabled={disabled || !industry.trim()} disabledHint={t("BrandOs.form.subindustryDisabled")} />;
  }
  if (field.key === "organization_name") return <CatalogCombobox label={label} name={name} options={organizationNames.map(item => ({ value: item, label: item }))}
    placeholder={t("Onboarding.organizationPlaceholder")} value={asText(value)} onChange={onChange} disabled={disabled} />;
  if (field.kind === "timezone") return <WorkspaceTimezoneField value={asText(value)} onChange={onChange} surface="study" disabled={disabled} name={name} />;
  if (field.kind === "list") return <TokenInputField label={label} name={name} placeholder={t(field.key === "competitors" ? "BrandOs.form.competitorsPlaceholder" : "BrandOs.form.aliasesPlaceholder")}
    values={asList(value)} onChange={onChange} />;
  if (field.kind === "long_text") return <label className="new-study-field new-study-field--wide"><span>{label}</span>
    <textarea className="new-study-textarea onboarding__textarea" name={name} rows={4} maxLength={field.max} value={asText(value)} disabled={disabled}
      onChange={event => onChange(event.target.value)} /></label>;
  return <label className="new-study-field"><span>{label}</span>
    <input className="filter-input new-study-input" name={name} maxLength={field.max} value={asText(value)} disabled={disabled}
      placeholder={field.key === "slug" ? t("BrandOs.form.slugPlaceholder") : undefined} onChange={event => onChange(event.target.value)} /></label>;
}

/** A card the conversation asked for and nobody sent yet. What is typed into it is kept as it is typed. */
function FormCard({ act, base, conversation, form, organizationNames }: {
  act: (action: Record<string, unknown>) => Promise<{ ok: true } | { ok: false; code: string; issues: Issue[] }>;
  base: string; conversation: BrandOnboardingConversationV1; form: OnboardingFormItem; organizationNames: readonly string[];
}) {
  const t = useTranslations();
  // The fields this page knows how to draw. Choosing an organization that exists is offered inside its name's field.
  const fields = useMemo(() => form.fields.flatMap(key => { const field = fieldOf(key); return field && field.kind !== "organization" ? [field] : []; }), [form.fields]);
  const [values, setValues] = useState<Values>(() => {
    const typed = conversation.form_drafts[form.form_id] ?? {};
    return Object.fromEntries(fields.map(field => [field.key, (field.key in typed ? typed[field.key] : conversation.sheet[field.key]?.value ?? null) as BrandOnboardingSheetValueV1]));
  });
  const [issues, setIssues] = useState<Issue[]>([]);
  const [busy, setBusy] = useState(false);
  const saved = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The brand's clock starts as the clock of whoever creates it; it is theirs to change.
  useEffect(() => {
    if (!fields.some(field => field.key === "timezone")) return;
    setValues(current => filled(current.timezone) ? current : { ...current, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC" });
  }, [fields]);
  useEffect(() => () => { if (saved.current) clearTimeout(saved.current); }, []);
  const change = (key: string, value: BrandOnboardingSheetValueV1) => {
    const next = { ...values, [key]: value };
    setValues(next);
    setIssues(current => current.filter(issue => issue.key !== key));
    if (saved.current) clearTimeout(saved.current);
    saved.current = setTimeout(() => { void fetch(`${base}/drafts`, { method: "PUT", headers: { "content-type": "application/json" },
      body: JSON.stringify({ form_id: form.form_id, values: next }) }).catch(() => undefined); }, 700);
  };
  const send = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saved.current) clearTimeout(saved.current);
    setBusy(true);
    const result = await act({ type: "form", form_id: form.form_id, values });
    setBusy(false);
    if (!result.ok) setIssues(result.issues);
  };
  const worded = (issue: Issue) => { const field = fieldOf(issue.key);
    return `${field ? t(field.label) : issue.key}: ${t.has(`Onboarding.issues.${issue.issue}`) ? t(`Onboarding.issues.${issue.issue}`) : t("Onboarding.issues.invalid")}`; };
  const known = t.has(`Onboarding.forms.${form.form_id}.title`) ? form.form_id : "other";

  return <form className="onboarding__card onboarding__card--form" onSubmit={send} aria-busy={busy} aria-label={t(`Onboarding.forms.${known}.title`)}>
    <header><h3>{t(`Onboarding.forms.${known}.title`)}</h3><p>{t(`Onboarding.forms.${known}.body`)}</p></header>
    <div className="onboarding__fields">
      {fields.map(field => <div key={field.key} className={`onboarding__field${["long_text", "list", "countries"].includes(field.kind) || ["industry", "industry_sub"].includes(field.key) ? " onboarding__field--wide" : ""}`}>
        <FieldInput field={field} value={values[field.key]} values={values} onChange={value => change(field.key, value)} organizationNames={organizationNames} disabled={busy} />
        {issues.filter(issue => issue.key === field.key).map(issue => <small key={issue.issue} className="new-study-field-error" role="alert">{worded(issue)}</small>)}
      </div>)}
    </div>
    {issues.filter(issue => !fields.some(field => field.key === issue.key)).map(issue => <p key={`${issue.key}:${issue.issue}`} className="team-msg team-msg--error" role="alert">{worded(issue)}</p>)}
    <footer><button className="admin-button admin-button--primary" type="submit" disabled={busy}>
      {t(busy ? `Onboarding.forms.${known}.sending` : `Onboarding.forms.${known}.submit`)}</button></footer>
  </form>;
}

/** A card already sent: what it left on the sheet, in one line. It can still be corrected on the sheet. */
function SentCard({ form, sheet }: { form: OnboardingFormItem; sheet: BrandOnboardingConversationV1["sheet"] }) {
  const t = useTranslations();
  const known = t.has(`Onboarding.forms.${form.form_id}.title`) ? form.form_id : "other";
  const count = form.fields.filter(key => filled(sheet[key]?.value)).length;
  return <section className="onboarding__card onboarding__card--sent" aria-label={t(`Onboarding.forms.${known}.title`)}>
    <CheckCircle aria-hidden size={16} weight="fill" /><strong>{t(`Onboarding.forms.${known}.title`)}</strong>
    <span>{t("Onboarding.sent", { count })}</span>
  </section>;
}

/** A step of the journey, with its state. */
function StepCard({ step }: { step: OnboardingStepItem }) {
  const t = useTranslations();
  const failed = step.state === "failed" || step.state === "unknown";
  const title = step.brand && step.state === "completed" ? t("Onboarding.steps.create_brand.completed", { name: step.brand.name })
    : t.has(`Onboarding.steps.${step.tool}.${step.state}`) ? t(`Onboarding.steps.${step.tool}.${step.state}`) : t(`Onboarding.stepStates.${["started", "progress", "completed", "failed", "unknown", "paused"].includes(step.state) ? step.state : "progress"}`);
  return <section className={`onboarding__card onboarding__card--step onboarding__card--${failed ? "failed" : step.state === "completed" ? "done" : "working"}`} role="status">
    {failed ? <WarningCircle aria-hidden size={16} weight="fill" /> : step.state === "completed" ? <CheckCircle aria-hidden size={16} weight="fill" /> : <span className="onboarding__spinner" aria-hidden />}
    <strong>{title}</strong>
    {step.notes.length ? <ul>{step.notes.map((note, index) => <li key={index}>{note}</li>)}</ul> : null}
  </section>;
}

/** The brand's sheet: everything known of it so far, and where each value came from. */
function Sheet({ act, conversation, created, editable, pendingFields, organizationNames }: {
  act: (action: Record<string, unknown>) => Promise<{ ok: true } | { ok: false; code: string; issues: Issue[] }>;
  conversation: BrandOnboardingConversationV1; created: { slug: string } | null; editable: boolean; pendingFields: readonly string[]; organizationNames: readonly string[];
}) {
  const t = useTranslations();
  const [editing, setEditing] = useState<{ key: string; value: BrandOnboardingSheetValueV1 } | null>(null);
  const [issue, setIssue] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // The quote or the address a value was read from, shown under it when its source is tapped: a finger has no hover.
  const [proof, setProof] = useState<string | null>(null);
  const values = useMemo(() => Object.fromEntries(Object.entries(conversation.sheet).map(([key, entry]) => [key, entry.value])) as Values, [conversation.sheet]);
  const shown = (field: OnboardingField, value: BrandOnboardingSheetValueV1 | undefined) => !filled(value) ? t("Onboarding.sheet.empty")
    : field.key === "countries" ? asList(value).map(code => COUNTRY_OPTIONS.find(option => option.value === code)?.label ?? code).join(", ")
    : Array.isArray(value) ? value.join(", ") : typeof value === "boolean" ? t(value ? "Onboarding.sheet.yes" : "Onboarding.sheet.no")
    // A clock is written as its place is read.
    : field.kind === "timezone" ? String(value).replace(/_/gu, " ") : String(value);
  const save = async () => {
    if (!editing) return;
    setBusy(true); setIssue(null);
    const result = await act({ type: "sheet", values: { [editing.key]: editing.value } });
    setBusy(false);
    if (result.ok) setEditing(null); else setIssue(result.issues[0]?.issue ?? result.code);
  };
  const groups = [["identity", ONBOARDING_BRAND_FIELDS.filter(field => field.step === "identity" && field.kind !== "organization")],
    ["context", ONBOARDING_BRAND_FIELDS.filter(field => field.step === "research")]] as const;

  return <aside className="onboarding__sheet" id="onboarding-panel-sheet" aria-label={t("Onboarding.sheet.title")}>
    <header><h2>{t("Onboarding.sheet.title")}</h2><p>{t(created ? "Onboarding.sheet.readOnly" : "Onboarding.sheet.body")}</p>
      {created ? <Link href={appBrandPath(created.slug, "brand-context")} prefetch={false}>{t("Onboarding.sheet.openContext")}</Link> : null}</header>
    {groups.map(([group, fields]) => <section key={group} className="onboarding__group">
      <h3>{t(`Onboarding.sheet.groups.${group}`)}</h3>
      <dl>{fields.map(field => {
        const entry = conversation.sheet[field.key];
        const open = editing?.key === field.key;
        // A field waiting in a card is being typed there; it comes to the sheet when the card is sent.
        const waiting = pendingFields.includes(field.key);
        return <div key={field.key} className={`onboarding__row${open ? " onboarding__row--open" : ""}`}>
          <dt>{t(field.label)}</dt>
          {open ? <dd>
            <FieldInput field={field} value={editing.value} values={{ ...values, [field.key]: editing.value }} onChange={value => setEditing({ key: field.key, value })} organizationNames={organizationNames} disabled={busy} />
            {issue ? <small className="new-study-field-error" role="alert">{t.has(`Onboarding.issues.${issue}`) ? t(`Onboarding.issues.${issue}`) : t("Onboarding.issues.invalid")}</small> : null}
            <span className="onboarding__row-actions">
              <button className="admin-button admin-button--primary" type="button" disabled={busy} onClick={() => void save()}>{t("Onboarding.sheet.save")}</button>
              <button className="admin-button" type="button" disabled={busy} onClick={() => { setEditing(null); setIssue(null); }}>{t("Onboarding.sheet.cancel")}</button>
            </span>
          </dd> : <dd>
            <span className="onboarding__shown">
              {/* A slug nobody wrote was taken from the name when the brand was created: the sheet shows the one it has. */}
              {field.key === "slug" && created && !filled(entry?.value) ? <span className="onboarding__value">{created.slug}</span>
                : <span className={`onboarding__value${filled(entry?.value) ? "" : " onboarding__value--empty"}`}>{waiting && !entry ? t("Onboarding.sheet.inCard") : shown(field, entry?.value)}</span>}
              {entry && filled(entry.value) ? (entry.evidence?.quote ?? entry.evidence?.url)
                ? <button type="button" className={`onboarding__source onboarding__source--${entry.source}`} aria-expanded={proof === field.key}
                    onClick={() => setProof(current => current === field.key ? null : field.key)}>{t(`Onboarding.sources.${entry.source}`)}</button>
                : <span className={`onboarding__source onboarding__source--${entry.source}`}>{t(`Onboarding.sources.${entry.source}`)}</span> : null}
              {proof === field.key && entry?.evidence ? <q className="onboarding__proof">{entry.evidence.quote ?? entry.evidence.url}</q> : null}
            </span>
            {editable && !waiting ? <button className="onboarding__edit" type="button" aria-label={t("Onboarding.sheet.edit", { field: t(field.label) })}
              onClick={() => { setIssue(null); setEditing({ key: field.key, value: entry?.value ?? null }); }}><PencilSimple aria-hidden size={13} /></button> : null}
          </dd>}
        </div>;
      })}</dl>
    </section>)}
  </aside>;
}
