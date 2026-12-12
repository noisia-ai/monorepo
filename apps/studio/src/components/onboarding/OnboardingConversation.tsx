"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import type { BrandOnboardingConversationV1, BrandOnboardingEventV1, BrandOnboardingSheetValueV1 } from "@noisia/db";

import { WorkspaceTimezoneField } from "@/components/admin/WorkspaceTimezoneField";
import { CatalogCombobox, TokenCatalogField, TokenInputField } from "@/components/brands/BrandOsForm";
import {
  UiAddChip, UiButton, UiChipRow, UiField, UiFormGrid, UiFormGridWide, UiIconButton, UiLinkButton, UiMessage, UiNotice, UiProperties, UiProperty, UiSection, UiSheet,
  UiSplit, UiStack, UiStep, UiTabs, UiTag, UiTextArea, UiTextInput, type UiStepState
} from "@/components/ui";
import { COUNTRY_OPTIONS } from "@/lib/country-catalog";
import { INDUSTRY_OPTIONS, INDUSTRY_SEARCH_ALIASES, subindustriesForIndustry } from "@/lib/industry-catalog";
import { appBrandPath } from "@/lib/navigation/app-navigation";
import { emptyOnboardingView, foldOnboardingEvents, type OnboardingFormItem, type OnboardingStepItem } from "@/lib/onboarding/conversation-view";
import { ONBOARDING_BRAND_FIELDS, type OnboardingField } from "@/lib/onboarding/field-catalog";

/**
 * The conversation in which a brand is created, and the brand's sheet beside it.
 *
 * It is drawn from the conversation's log: the cards a person fills and sends, and the steps taken with them; beside
 * them, everything known of the brand so far, with where each value came from. The page that was open and the page
 * opened again draw the same log, so closing it loses nothing; what is being typed into a card is kept as it is typed.
 *
 * Every piece here is the interface system's (components/ui). This file only says which pieces, in which order.
 */

type Values = Record<string, BrandOnboardingSheetValueV1>;
type Issue = { key: string; issue: string };
type Answer = { conversation: BrandOnboardingConversationV1; events: BrandOnboardingEventV1[]; form_already_sent?: boolean };
type Act = (action: Record<string, unknown>) => Promise<{ ok: true } | { ok: false; code: string; issues: Issue[] }>;
const industryOptions = INDUSTRY_OPTIONS.map(industry => ({ value: industry, label: industry, keywords: INDUSTRY_SEARCH_ALIASES.get(industry) ?? [] }));
const fieldOf = (key: string) => ONBOARDING_BRAND_FIELDS.find(field => field.key === key) ?? null;
const asList = (value: unknown) => (Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []);
const asText = (value: unknown) => (typeof value === "string" ? value : "");
const filled = (value: unknown) => (Array.isArray(value) ? value.length > 0 : typeof value === "string" ? value.trim() !== "" : typeof value === "boolean");
const newKey = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`);
/** What is known of a brand beyond who it is: every field of it is optional, and is offered rather than shown. */
const optional = (field: OnboardingField) => field.step === "research";
const wide = (field: OnboardingField) => ["long_text", "list", "countries"].includes(field.kind) || ["industry", "industry_sub"].includes(field.key);
const STEP_STATES: Record<string, UiStepState> = { started: "working", progress: "working", completed: "done", failed: "failed", unknown: "failed", paused: "paused" };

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
  const act: Act = useCallback(async (action) => {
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
  const stepTitle = (step: OnboardingStepItem) => step.brand && step.state === "completed" ? t("Onboarding.steps.create_brand.completed", { name: step.brand.name })
    : t.has(`Onboarding.steps.${step.tool}.${step.state}`) ? t(`Onboarding.steps.${step.tool}.${step.state}`) : t(`Onboarding.stepStates.${step.state in STEP_STATES ? step.state : "progress"}`);

  const chat = <UiStack as="section" label={t("Onboarding.chatLabel")}>
    <UiMessage author="agent">{t("Onboarding.intro")}</UiMessage>
    {view.items.map(item => item.type === "form"
      ? item.state === "pending" && !closed
        ? <FormCard key={item.form_id} act={act} base={base} conversation={conversation} form={item} organizationNames={organizationNames} />
        : <SentCard key={item.form_id} form={item} sheet={conversation.sheet} />
      : item.type === "step" ? <UiStep key={item.step_id} state={STEP_STATES[item.state] ?? "working"} title={stepTitle(item)} notes={item.notes} />
      : item.type === "message" ? <UiMessage key={item.seq} author={item.author === "person" ? "person" : "agent"}>{item.text}</UiMessage>
      : null)}
    {created && !pending ? <UiSheet label={t("Onboarding.ready.title")}>
      <UiSection title={t("Onboarding.ready.title")} description={t(closed ? "Onboarding.ready.finished" : "Onboarding.ready.body")}>
        <UiChipRow>
          <UiLinkButton variant="primary" href={appBrandPath(created.slug, "brand-context")} iconAfter="arrow-right">{t("Onboarding.ready.context")}</UiLinkButton>
          <UiLinkButton href={appBrandPath(created.slug, "sources")}>{t("Onboarding.ready.sources")}</UiLinkButton>
          <UiLinkButton href={appBrandPath(created.slug, "briefs")}>{t("Onboarding.ready.briefs")}</UiLinkButton>
          {!closed ? <UiButton variant="quiet" onClick={() => void finish()}>{t("Onboarding.ready.finish")}</UiButton> : null}
        </UiChipRow>
      </UiSection>
    </UiSheet> : null}
    {failure ? <UiNotice tone="error">{error(failure)}</UiNotice> : null}
    {!created && !closed ? <UiChipRow><UiLinkButton variant="quiet" href={classicHref}>{t("Onboarding.classic")}</UiLinkButton></UiChipRow> : null}
  </UiStack>;

  return <div className="ui-scope">
    <UiSplit shown={panel === "chat" ? "main" : "aside"} mainId="onboarding-panel-chat" asideId="onboarding-panel-sheet" main={chat}
      aside={<Sheet act={act} conversation={conversation} created={created} editable={!closed && !created} organizationNames={organizationNames}
        pendingFields={view.items.flatMap(item => item.type === "form" && item.state === "pending" ? item.fields : [])} />}
      tabs={<UiTabs dock label={t("Onboarding.panels")} value={panel} onChange={setPanel} items={[
        { id: "chat", label: t("Onboarding.chatLabel"), panelId: "onboarding-panel-chat" },
        { id: "sheet", label: t("Onboarding.sheet.title"), panelId: "onboarding-panel-sheet", count: known }]} />} />
  </div>;
}

/** One field of the catalog as a person fills it. */
function FieldInput({ field, value, values, onChange, organizationNames, disabled, error }: {
  field: OnboardingField; value: BrandOnboardingSheetValueV1 | undefined; values: Values; onChange: (value: BrandOnboardingSheetValueV1) => void;
  organizationNames: readonly string[]; disabled: boolean; error?: string | null;
}) {
  const t = useTranslations();
  const id = useId();
  const label = t(field.label), name = `onboarding-${field.key}`;
  // Lists, catalogs and the clock are still the creation form's own controls, which bring their label with them;
  // they become pieces of the system next, and then this is one branch.
  const legacy = field.key === "countries" ? <TokenCatalogField label={label} name={name} options={COUNTRY_OPTIONS} placeholder={t("BrandOs.form.countryPlaceholder")} values={asList(value)} onChange={onChange} disabled={disabled} />
    : field.key === "industry" ? <CatalogCombobox label={label} name={name} options={industryOptions} placeholder={t("BrandOs.form.industryPlaceholder")} value={asText(value)} onChange={onChange} disabled={disabled} />
    : field.key === "industry_sub" ? <TokenCatalogField allowCustom label={label} name={name} options={subindustriesForIndustry(asText(values.industry)).map(item => ({ value: item, label: item }))}
        placeholder={t("BrandOs.form.subindustryPlaceholder")} values={asList(value)} onChange={onChange} disabled={disabled || !asText(values.industry).trim()} disabledHint={t("BrandOs.form.subindustryDisabled")} />
    : field.key === "organization_name" ? <CatalogCombobox label={label} name={name} options={organizationNames.map(item => ({ value: item, label: item }))}
        placeholder={t("Onboarding.organizationPlaceholder")} value={asText(value)} onChange={onChange} disabled={disabled} />
    : field.kind === "timezone" ? <WorkspaceTimezoneField value={asText(value)} onChange={onChange} surface="study" disabled={disabled} name={name} />
    : field.kind === "list" ? <TokenInputField label={label} name={name} placeholder={t(field.key === "competitors" ? "BrandOs.form.competitorsPlaceholder" : "BrandOs.form.aliasesPlaceholder")} values={asList(value)} onChange={onChange} />
    : null;
  if (legacy) return <UiStack gap={2}>{legacy}{error ? <UiNotice tone="error">{error}</UiNotice> : null}</UiStack>;
  // A slug nobody writes is taken from the name, so it is not asked for as if it were missing.
  return <UiField label={label} htmlFor={id} error={error} required={field.required && field.key !== "slug"}>
    {field.kind === "long_text"
      ? <UiTextArea id={id} name={name} value={asText(value)} onChange={onChange} maxLength={field.max} disabled={disabled} invalid={Boolean(error)} />
      : <UiTextInput id={id} name={name} value={asText(value)} onChange={onChange} maxLength={field.max} disabled={disabled} invalid={Boolean(error)}
          placeholder={field.key === "slug" ? t("BrandOs.form.slugPlaceholder") : undefined} />}
  </UiField>;
}

/** A card the conversation asked for and nobody sent yet. What is typed into it is kept as it is typed. */
function FormCard({ act, base, conversation, form, organizationNames }: { act: Act; base: string; conversation: BrandOnboardingConversationV1; form: OnboardingFormItem; organizationNames: readonly string[] }) {
  const t = useTranslations();
  // The fields this page knows how to draw. Choosing an organization that exists is offered inside its name's field.
  const fields = useMemo(() => form.fields.flatMap(key => { const field = fieldOf(key); return field && field.kind !== "organization" ? [field] : []; }), [form.fields]);
  const [values, setValues] = useState<Values>(() => {
    const typed = conversation.form_drafts[form.form_id] ?? {};
    return Object.fromEntries(fields.map(field => [field.key, (field.key in typed ? typed[field.key] : conversation.sheet[field.key]?.value ?? null) as BrandOnboardingSheetValueV1]));
  });
  // An optional field is offered as a chip; it is open once a person asks for it, or when it already has something.
  const [opened, setOpened] = useState<string[]>(() => fields.filter(field => optional(field) && filled(values[field.key])).map(field => field.key));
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
    if (!result.ok) { setIssues(result.issues); setOpened(current => [...new Set([...current, ...result.issues.map(issue => issue.key)])]); }
  };
  const said = (issue: Issue) => (t.has(`Onboarding.issues.${issue.issue}`) ? t(`Onboarding.issues.${issue.issue}`) : t("Onboarding.issues.invalid"));
  const known = t.has(`Onboarding.forms.${form.form_id}.title`) ? form.form_id : "other";
  const shown = fields.filter(field => !optional(field) || opened.includes(field.key)), offered = fields.filter(field => optional(field) && !opened.includes(field.key));
  const input = (field: OnboardingField) => <FieldInput field={field} value={values[field.key]} values={values} onChange={value => change(field.key, value)} organizationNames={organizationNames} disabled={busy}
    error={issues.filter(issue => issue.key === field.key).map(said)[0] ?? null} />;

  // The agent has just said what this card is for: the card does not say it again. It carries its fields and its
  // action, and its name is only told to whoever cannot see the conversation above it.
  return <>
    <UiMessage author="agent">{t(`Onboarding.forms.${known}.ask`)}</UiMessage>
    <form onSubmit={send} aria-busy={busy} aria-label={t(`Onboarding.forms.${known}.title`)}>
    <UiSheet as="div">
      <UiSection>
        {shown.length ? <UiFormGrid>{shown.map(field => wide(field) ? <UiFormGridWide key={field.key}>{input(field)}</UiFormGridWide> : <div key={field.key}>{input(field)}</div>)}</UiFormGrid> : null}
        {offered.length ? <UiChipRow>{offered.map(field => <UiAddChip key={field.key} label={t(field.label)} disabled={busy} onOpen={() => setOpened(current => [...current, field.key])} />)}</UiChipRow> : null}
        {issues.filter(issue => !fields.some(field => field.key === issue.key)).map(issue => <UiNotice key={`${issue.key}:${issue.issue}`} tone="error">{said(issue)}</UiNotice>)}
        <UiButton variant="primary" type="submit" block busy={busy}>{t(busy ? `Onboarding.forms.${known}.sending` : `Onboarding.forms.${known}.submit`)}</UiButton>
      </UiSection>
    </UiSheet>
    </form>
  </>;
}

/** A card already sent: what it left on the sheet, in one line. It can still be corrected on the sheet. */
function SentCard({ form, sheet }: { form: OnboardingFormItem; sheet: BrandOnboardingConversationV1["sheet"] }) {
  const t = useTranslations();
  const known = t.has(`Onboarding.forms.${form.form_id}.title`) ? form.form_id : "other";
  return <UiStep state="done" title={t(`Onboarding.forms.${known}.title`)} detail={t("Onboarding.sent", { count: form.fields.filter(key => filled(sheet[key]?.value)).length })} />;
}

/** The brand's sheet: everything known of it so far, and where each value came from. */
function Sheet({ act, conversation, created, editable, pendingFields, organizationNames }: {
  act: Act; conversation: BrandOnboardingConversationV1; created: { slug: string } | null; editable: boolean; pendingFields: readonly string[]; organizationNames: readonly string[];
}) {
  const t = useTranslations();
  const [editing, setEditing] = useState<{ key: string; value: BrandOnboardingSheetValueV1 } | null>(null);
  const [issue, setIssue] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const values = useMemo(() => Object.fromEntries(Object.entries(conversation.sheet).map(([key, entry]) => [key, entry.value])) as Values, [conversation.sheet]);
  const shown = (field: OnboardingField, value: BrandOnboardingSheetValueV1 | undefined) =>
    field.key === "countries" ? asList(value).map(code => COUNTRY_OPTIONS.find(option => option.value === code)?.label ?? code).join(", ")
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

  return <UiSheet as="aside" label={t("Onboarding.sheet.title")}>
    <UiSection title={t("Onboarding.sheet.title")} description={t(created ? "Onboarding.sheet.readOnly" : "Onboarding.sheet.body")}
      actions={created ? <UiLinkButton variant="quiet" href={appBrandPath(created.slug, "brand-context")}>{t("Onboarding.sheet.openContext")}</UiLinkButton> : undefined} />
    {groups.map(([group, fields]) => <UiSection key={group} title={t(`Onboarding.sheet.groups.${group}`)}>
      <UiProperties>{fields.map(field => {
        const entry = conversation.sheet[field.key], label = t(field.label);
        // A field waiting in a card is being typed there; it comes to the sheet when the card is sent.
        const waiting = pendingFields.includes(field.key);
        if (editing?.key === field.key) return <UiProperty key={field.key} label={label} editing>
          <FieldInput field={field} value={editing.value} values={{ ...values, [field.key]: editing.value }} onChange={value => setEditing({ key: field.key, value })} organizationNames={organizationNames} disabled={busy}
            error={issue ? (t.has(`Onboarding.issues.${issue}`) ? t(`Onboarding.issues.${issue}`) : t("Onboarding.issues.invalid")) : null} />
          <UiChipRow>
            <UiButton variant="primary" busy={busy} onClick={() => void save()}>{t("Onboarding.sheet.save")}</UiButton>
            <UiButton disabled={busy} onClick={() => { setEditing(null); setIssue(null); }}>{t("Onboarding.sheet.cancel")}</UiButton>
          </UiChipRow>
        </UiProperty>;
        // A slug nobody wrote was taken from the name when the brand was created: the sheet shows the one it has.
        const derived = field.key === "slug" && created && !filled(entry?.value) ? created.slug : null;
        const empty = !derived && !filled(entry?.value);
        return <UiProperty key={field.key} label={label} empty={empty}
          action={editable && !waiting ? <UiIconButton icon="edit" label={t("Onboarding.sheet.edit", { field: label })} onClick={() => { setIssue(null); setEditing({ key: field.key, value: entry?.value ?? null }); }} /> : undefined}>
          {derived ?? (empty ? t(waiting && !entry ? "Onboarding.sheet.inCard" : "Onboarding.sheet.empty") : shown(field, entry?.value))}
          {entry && filled(entry.value) ? <UiTag tone={entry.source === "person" ? "neutral" : "finding"} evidence={entry.evidence?.quote ?? entry.evidence?.url}>{t(`Onboarding.sources.${entry.source}`)}</UiTag> : null}
        </UiProperty>;
      })}</UiProperties>
    </UiSection>)}
  </UiSheet>;
}
