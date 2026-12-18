"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { publicSource } from "@/lib/agent-tools/public-source";
import { useFormatter, useTranslations } from "next-intl";
import type { BrandOnboardingConversationV1, BrandOnboardingEventV1, BrandOnboardingSheetValueV1 } from "@noisia/db";

import {
  UiAddChip, UiAnswers, UiButton, UiChipRow, UiField, UiFormGrid, UiFormGridWide, UiIconButton, UiLinkButton, UiMessage, UiNotice, UiProperties, UiProperty, UiSection, UiSelectMany, UiSelectOne, UiSheet,
  UiSplit, UiStack, UiStep, UiTabs, UiTag, UiTextArea, UiTextInput, type UiOption, type UiStepState
} from "@/components/ui";
import { COUNTRY_CATALOG, COUNTRY_OPTIONS } from "@/lib/country-catalog";
import { INDUSTRY_OPTIONS, INDUSTRY_SEARCH_ALIASES, subindustriesForIndustry } from "@/lib/industry-catalog";
import { appBrandPath, isAppBrandSlug } from "@/lib/navigation/app-navigation";
import { emptyOnboardingView, foldOnboardingEvents, type OnboardingFormItem, type OnboardingItem, type OnboardingStepItem } from "@/lib/onboarding/conversation-view";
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
/** Industries in the order a person looks for one: by name. */
const industryOptions: readonly UiOption[] = INDUSTRY_OPTIONS.map(industry => ({ value: industry, label: industry, keywords: INDUSTRY_SEARCH_ALIASES.get(industry) ?? [] }))
  .sort((one, other) => one.label.localeCompare(other.label));
/** Every clock there is, read as its place is read. */
const TIMEZONES: readonly UiOption[] = ((Intl as unknown as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf?.("timeZone") ?? ["UTC"]).map(zone => ({ value: zone, label: zone.replace(/_/gu, " ") }));
const NO_OPTIONS: readonly UiOption[] = [];
/** A country is chosen by its name; its code only helps to find it. */
const countryOptions: readonly UiOption[] = COUNTRY_CATALOG.map(country => ({ value: country.code, label: country.name, keywords: [country.code] }));
const fieldOf = (key: string) => ONBOARDING_BRAND_FIELDS.find(field => field.key === key) ?? null;
const asList = (value: unknown) => (Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []);
const asText = (value: unknown) => (typeof value === "string" ? value : "");
const filled = (value: unknown) => (Array.isArray(value) ? value.length > 0 : typeof value === "string" ? value.trim() !== "" : typeof value === "boolean");
const newKey = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`);
/**
 * What a card offers instead of showing. Everything known of a brand beyond who it is, and of who it is, what nearly
 * nobody changes: the name it is shown under is its name, and its clock is the clock of whoever creates it.
 */
const QUIET = ["display_name", "timezone"];
const optional = (field: OnboardingField) => field.step === "research" || QUIET.includes(field.key);
/** A slug is made from the name: nobody is asked for one. It is on the sheet once the brand has it. */
const asked = (field: OnboardingField) => field.kind !== "organization" && field.key !== "slug";
const wide = (field: OnboardingField) => ["long_text", "countries"].includes(field.kind) || (field.kind === "list" && field.key !== "industry_sub");
/** What a person answered, as the conversation shows it back: a text, or the items of a list. */
const answered = (field: OnboardingField, value: BrandOnboardingSheetValueV1 | undefined): string | string[] => {
  if (field.key === "countries") return asList(value).map(code => countryOptions.find(option => option.value === code)?.label ?? code);
  if (Array.isArray(value)) return asList(value);
  const text = asText(value).trim();
  return text.length > 140 ? `${text.slice(0, 139).trimEnd()}…` : text;
};
/** The last thing anyone but the person put on a card's fields. When it moves, the card is drawn again with it. */
const proposed = (form: OnboardingFormItem, sheet: BrandOnboardingConversationV1["sheet"]) =>
  Math.max(0, ...form.fields.map(key => { const entry = sheet[key]; return entry && entry.source !== "person" ? entry.seq : 0; }));
const STEP_STATES: Record<string, UiStepState> = { started: "working", progress: "working", completed: "done", failed: "failed", unknown: "failed", paused: "paused" };

// Present a turn as a single evolving card. The event log remains intact:
// retries, budget pauses, forms, failures and brand creation have their own identity.
function turnItems(items:readonly OnboardingItem[],title:(step:OnboardingStepItem)=>string){
  const visible:OnboardingItem[]=[];
  let group:OnboardingStepItem[]=[];
  function flush(){
    if(!group.length)return;
    const last=group[group.length-1]!;
    const active=group.find(step=>step.state!=="completed");
    const lead=active??group.find(step=>step.tool==="research")??last;
    const notes=new Set(group.flatMap(step=>[
      ...(step.state==="completed" && step.tool!=="estimate" && title(step)!==title(lead)?[title(step)]:[]),
      ...step.notes
    ]));
    visible.push({...lead,step_id:group[0]!.step_id,notes:[...notes],updated_at:last.updated_at});
    group=[];
  }
  for(const item of items){
    if(item.type==="step" && !item.brand && ["research","prepare","read_material","estimate"].includes(item.tool)
        && ["started","progress","completed"].includes(item.state)){
      group.push(item);
    }else{flush();visible.push(item);}
  }
  flush();
  return visible;
}

export function OnboardingConversation({ agent = false, initial, organizationNames = [] }: {
  agent?: boolean;
  initial: { conversation: BrandOnboardingConversationV1; events: BrandOnboardingEventV1[] };
  /** The organizations there are, offered while one is typed: a name that already exists is that organization. */
  organizationNames?: readonly string[];

}) {
  const t = useTranslations();
  const [conversation, setConversation] = useState(initial.conversation);
  const [view, setView] = useState(() => foldOnboardingEvents(emptyOnboardingView(), initial.events));
  const [failure, setFailure] = useState<string | null>(null);
  const [existingSlug, setExistingSlug] = useState<string | null>(null);
  // On a phone the conversation and the sheet are two panels, one at a time; on a wide screen both are in view.
  const [panel, setPanel] = useState<"chat" | "sheet">("chat");
  const base = `/api/onboarding/conversations/${conversation.id}`;
  const take = useCallback((answer: Answer) => {
    setConversation(old => old.last_seq > answer.conversation.last_seq || old.status !== "open" ? old : answer.conversation);
    setView(current => foldOnboardingEvents(current, answer.events));
  }, []);

  /** Sends a person's action. The answer is the conversation as it stands and what this request wrote. */
  const act: Act = useCallback(async (action) => {
    setFailure(null);
    setExistingSlug(null);
    try {
      const response = await fetch(`${base}/actions`, { method: "POST", headers: { "content-type": "application/json", "Idempotency-Key": newKey() }, body: JSON.stringify(action) });
      const body = await response.json().catch(() => null) as { data?: Answer; error?: string; existing_slug?: unknown; details?: { fields?: Issue[] } } | null;
      if (response.ok && body?.data) {
        if (body.data.form_already_sent) {
          // Another tab sent this card: this page reads the conversation as it is now.
          const fresh = await fetch(`${base}?after=${view.last_seq}`, { cache: "no-store" }).then(read => read.json()).catch(() => null) as { data?: Answer } | null;
          if (fresh?.data) take(fresh.data);
        } else take(body.data);
        return { ok: true };
      }
      const code = body?.error ?? "generic", issues = Array.isArray(body?.details?.fields) ? body.details.fields : [];
      if (response.status === 409 && code === "brand_already_exists"
          && typeof body?.existing_slug === "string" && isAppBrandSlug(body.existing_slug)) {
        setExistingSlug(body.existing_slug);
      } else if (!issues.length) setFailure(code);
      return { ok: false, code, issues };
    } catch { setFailure("network"); return { ok: false, code: "network", issues: [] }; }
  }, [base, take, view.last_seq]);

  const [text, setText] = useState("");
  const [sentAfter, markSent]=useState<number|null>(null);
  const sending=sentAfter!==null;
  const setSending=(pending:boolean)=>markSent(pending?view.last_seq:null);
  // What a person typed into each card, kept here so that a card drawn again with the agent's new proposals still has it.
  const typed = useRef<Record<string, Values>>({});
  // With the agent, the first thing a person says is the brand's public name.
  const firstSaid = agent ? view.items.find(item => item.type === "message" && item.author === "person") : undefined;
  const publicName = firstSaid?.type === "message" && firstSaid.text.length <= 160 ? firstSaid.text : undefined;
  useEffect(() => {
    if (!sending) return;
    const timer = setInterval(async () => {
      const response = await fetch(`${base}?after=${view.last_seq}`, { cache: "no-store" }).catch(() => null);
      const body = response?.ok ? await response.json().catch(() => null) as { data?: Answer } | null : null;
      if (body?.data) take(body.data);
    }, 1500);
    return () => clearInterval(timer);
  }, [sending, base, view.last_seq, take]);
  const created = view.items.find((item): item is OnboardingStepItem => item.type === "step" && item.step_id === "create_brand" && item.state === "completed")?.brand ?? null;
  const pause = agent && view.items.find((item): item is OnboardingStepItem=>item.type==="step" && item.tool==="prepare" && item.state==="paused");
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
    <UiMessage author="agent" name={t("Onboarding.agentName")}>{t(agent ? "Onboarding.askName" : "Onboarding.intro")}</UiMessage>
    {turnItems(view.items,stepTitle).map((item, index) => item.type === "form"
      ? item.state === "pending" && !closed
        ? <FormCard key={`${item.form_id}:${proposed(item, conversation.sheet)}`} act={act} base={base} conversation={conversation} form={item} organizationNames={organizationNames} named={index > 0}
            publicName={publicName} typed={typed.current[item.form_id]} onTyped={values => { typed.current[item.form_id] = values; }} />
        : <SentCard key={item.form_id} form={item} sheet={conversation.sheet} />
      : item.type === "step" ? <UiStep key={item.step_id} state={STEP_STATES[item.state] ?? "working"} title={stepTitle(item)} notes={item.notes} />
      : item.type === "message" ? <UiMessage key={item.seq} author={item.author === "person" ? "person" : "agent"} name={item.author === "person" ? undefined : t("Onboarding.agentName")}>{item.text}</UiMessage>
      : null)}
    {sentAfter!==null && !view.items.some(item => item.type === "step" && item.seq>sentAfter)
      ? <UiStep state="working" title={t("Onboarding.steps.prepare.started")} /> : null}
    {pause && !closed && !created ? <UiButton busy={sending} disabled={sending} onClick={async()=>{
      setSending(true);
      try { await act({type:"continue_budget",step_id:pause.step_id}); }
      finally { setSending(false); }
    }}>{t("Onboarding.continueBudget")}</UiButton> : null}
    {/* The agent asks and offers a card in the same turn: the person may answer in words instead of filling the
        card, so the reply stays below it. Once the brand exists the agent no longer answers, and the reply goes. */}
    {!pause && !sending && !created && !closed && (agent || !view.items.length) ? <form onSubmit={async event => {
      event.preventDefault();
      if (sending || !text.trim()) return;
      setSending(true);
      try { if ((await act({ type: "message", text: text.trim() })).ok) setText(""); }
      finally { setSending(false); }
    }}>
      <UiStack>
        <UiField label={t(view.items.length ? "Onboarding.reply" : "Onboarding.publicName")} htmlFor="onboarding-reply"
          hint={pending ? t("Onboarding.replyBesideCard") : undefined}>
          {/* A name is one line; a reply can be the notes of a call. */}
          {view.items.length
            ? <UiTextArea id="onboarding-reply" name="message" rows={3} value={text} onChange={setText} disabled={sending} maxLength={4000} />
            : <UiTextInput id="onboarding-reply" name="message" value={text} onChange={setText} disabled={sending} maxLength={120} />}
        </UiField>
        <UiButton type="submit" variant="primary" busy={sending} disabled={!text.trim()}>{t("Onboarding.sendMessage")}</UiButton>
      </UiStack>
    </form> : null}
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
    {existingSlug ? <UiNotice tone="error">
      {t("Onboarding.errors.brand_already_exists")}{" "}
      <UiLinkButton href={appBrandPath(existingSlug, "brand-context")}>{t("Onboarding.openExisting")}</UiLinkButton>
    </UiNotice> : null}
    {failure ? <UiNotice tone="error">{error(failure)}</UiNotice> : null}
  </UiStack>;

  return <div className="ui-scope">
    <UiSplit shown={panel === "chat" ? "main" : "aside"} mainId="onboarding-panel-chat" asideId="onboarding-panel-sheet" main={chat}
      aside={<Sheet observed={view.observed} act={act} conversation={conversation} created={created} editable={!closed && !created} organizationNames={organizationNames}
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
  const words = useMemo(() => ({ remove: (item: string) => t("UiSystem.choice.remove", { name: item }), custom: (text: string) => t("UiSystem.choice.custom", { text }), empty: t("UiSystem.choice.empty") }), [t]);
  const organizations = useMemo(() => organizationNames.map(item => ({ value: item, label: item })), [organizationNames]);
  const industry = asText(values.industry).trim();
  const subindustries = useMemo(() => subindustriesForIndustry(industry).map(item => ({ value: item, label: item })), [industry]);
  const choice = { id, name, words, disabled, invalid: Boolean(error) };
  // Every control is the system's: what is chosen from a list is a chip, and what is written is text.
  const control = field.key === "countries" ? <UiSelectMany {...choice} options={countryOptions} placeholder={t("BrandOs.form.countryPlaceholder")} values={asList(value)} onChange={onChange} />
    : field.key === "industry" ? <UiSelectOne {...choice} options={industryOptions} placeholder={t("BrandOs.form.industryPlaceholder")} value={asText(value)} onChange={onChange} />
    : field.key === "industry_sub" ? <UiSelectMany {...choice} allowCustom options={subindustries} placeholder={t("BrandOs.form.subindustryPlaceholder")} values={asList(value)} onChange={onChange} />
    : field.key === "organization_name" ? <UiSelectOne {...choice} allowCustom options={organizations} placeholder={t("Onboarding.organizationPlaceholder")} value={asText(value)} onChange={onChange} />
    : field.kind === "timezone" ? <UiSelectOne {...choice} options={TIMEZONES} value={asText(value)} onChange={onChange} />
    : field.kind === "list" ? <UiSelectMany {...choice} allowCustom options={NO_OPTIONS} placeholder={t(field.key === "competitors" ? "BrandOs.form.competitorsPlaceholder" : "BrandOs.form.aliasesPlaceholder")} values={asList(value)} onChange={onChange} />
    : field.kind === "long_text" ? <UiTextArea id={id} name={name} value={asText(value)} onChange={onChange} maxLength={field.max} disabled={disabled} invalid={Boolean(error)} />
    : <UiTextInput id={id} name={name} value={asText(value)} onChange={onChange} maxLength={field.max} disabled={disabled} invalid={Boolean(error)} />;
  return <UiField label={label} htmlFor={id} error={error} required={field.required}>{control}</UiField>;
}

/** A card the conversation asked for and nobody sent yet. What is typed into it is kept as it is typed. */
function FormCard({ act, base, conversation, form, organizationNames, named, publicName, typed, onTyped }: {
  act: Act; base: string; conversation: BrandOnboardingConversationV1; form: OnboardingFormItem; organizationNames: readonly string[];
  /** Whether the agent is named again above its question: it is, when a person spoke since it last did. */
  named: boolean;
  /** The name the person gave to research: the brand's name, until they write another. */
  publicName?: string;
  /** What the person typed into this card before it was drawn again, and where to keep what they type now. */
  typed?: Values; onTyped?: (values: Values) => void;
}) {
  const t = useTranslations();
  // The fields this page knows how to draw. Choosing an organization that exists is offered inside its name's field.
  const fields = useMemo(() => form.fields.flatMap(key => { const field = fieldOf(key); return field && asked(field) ? [field] : []; }), [form.fields]);
  // Only what the person typed is theirs: everything else on the card is the sheet as it stands, so a proposal the
  // agent makes after a reply reaches the card and never replaces a field the person wrote.
  const [mine, setMine] = useState<Values>(() => typed ?? (conversation.form_drafts[form.form_id] as Values | undefined) ?? {});
  const [values, setValues] = useState<Values>(() => Object.fromEntries(fields.map(field => [field.key, (field.key in mine ? mine[field.key]
    : conversation.sheet[field.key]?.value ?? (field.key === "name" ? publicName ?? null : null)) as BrandOnboardingSheetValueV1])));
  // An optional field is offered as a chip; it is open once a person asks for it, or when it already has something.
  const [opened, setOpened] = useState<string[]>(() => fields.filter(field => optional(field) && field.key !== "timezone" && filled(values[field.key])).map(field => field.key));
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
    const next = { ...values, [key]: value }, kept = { ...mine, [key]: value };
    setValues(next);
    setMine(kept);
    onTyped?.(kept);
    setIssues(current => current.filter(issue => issue.key !== key));
    if (saved.current) clearTimeout(saved.current);
    saved.current = setTimeout(() => { void fetch(`${base}/drafts`, { method: "PUT", headers: { "content-type": "application/json" },
      body: JSON.stringify({ form_id: form.form_id, values: kept }) }).catch(() => undefined); }, 700);
  };
  const send = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saved.current) clearTimeout(saved.current);
    setBusy(true);
    const result = await act({ type: "form", form_id: form.form_id, values });
    setBusy(false);
    if (!result.ok) { setIssues(result.issues); setOpened(current => [...new Set([...current, ...result.issues.map(issue => issue.key)])]); }
  };
  const told = (issue: Issue) => (t.has(`Onboarding.issues.${issue.issue}`) ? t(`Onboarding.issues.${issue.issue}`) : t("Onboarding.issues.invalid"));
  const known = t.has(`Onboarding.forms.${form.form_id}.title`) ? form.form_id : "other";
  // A sub-industry is asked for once there is an industry to be a part of.
  const shown = fields.filter(field => (!optional(field) || opened.includes(field.key)) && (field.key !== "industry_sub" || filled(values.industry)));
  const offered = fields.filter(field => optional(field) && !opened.includes(field.key));
  const input = (field: OnboardingField) => <FieldInput field={field} value={values[field.key]} values={values} onChange={value => change(field.key, value)} organizationNames={organizationNames} disabled={busy}
    error={issues.filter(issue => issue.key === field.key).map(told)[0] ?? null} />;

  // The agent has just said what this card is for: the card does not say it again. It carries its fields and its
  // action, and its name is only told to whoever cannot see the conversation above it.
  return <>
    <UiMessage author="agent" name={named ? t("Onboarding.agentName") : undefined}>{t(`Onboarding.forms.${known}.ask`)}</UiMessage>
    <form onSubmit={send} aria-busy={busy} aria-label={t(`Onboarding.forms.${known}.title`)}>
    <UiSheet as="div">
      <UiSection>
        {shown.length ? <UiFormGrid>{shown.map(field => wide(field) ? <UiFormGridWide key={field.key}>{input(field)}</UiFormGridWide> : <div key={field.key}>{input(field)}</div>)}</UiFormGrid> : null}
        {offered.length ? <UiChipRow>{offered.map(field => <UiAddChip key={field.key} label={t(field.label)} disabled={busy} onOpen={() => setOpened(current => [...current, field.key])} />)}</UiChipRow> : null}
        {issues.filter(issue => !fields.some(field => field.key === issue.key)).map(issue => <UiNotice key={`${issue.key}:${issue.issue}`} tone="error">{told(issue)}</UiNotice>)}
        <UiButton variant="primary" type="submit" block busy={busy}>{t(busy ? `Onboarding.forms.${known}.sending` : `Onboarding.forms.${known}.submit`)}</UiButton>
      </UiSection>
    </UiSheet>
    </form>
  </>;
}

/** A card already sent is what the person answered: each answer under its question, on their side. It can still be corrected on the sheet. */
function SentCard({ form, sheet }: { form: OnboardingFormItem; sheet: BrandOnboardingConversationV1["sheet"] }) {
  const t = useTranslations();
  const known = t.has(`Onboarding.forms.${form.form_id}.title`) ? form.form_id : "other";
  // The clock nobody chose is not an answer: it is on the sheet.
  const items = form.fields.flatMap(key => { const field = fieldOf(key); return field && asked(field) && field.key !== "timezone" && filled(sheet[key]?.value) ? [{ label: t(field.label), value: answered(field, sheet[key]?.value) }] : []; });
  return items.length ? <UiAnswers label={t(`Onboarding.forms.${known}.title`)} items={items} /> : <UiMessage author="person">{t("Onboarding.sent", { count: 0 })}</UiMessage>;
}

/** The brand's sheet: everything known of it so far, and where each value came from. */
function SourceCard({ href, title, recorded }: { href: string; title: string; recorded?: string }) {
  const t = useTranslations("Onboarding.evidence");
  const format = useFormatter();
  return <UiStack>
    <strong>{title}</strong>
    <span>{new URL(href).hostname}{recorded && Number.isFinite(Date.parse(recorded))
      ? " · " + t("date", { date: format.dateTime(new Date(recorded), { dateStyle: "medium", timeZone: "UTC" }) }) : null}</span>
    <UiLinkButton external href={href}>{t("open")}</UiLinkButton>
  </UiStack>;
}

function Sheet({ act, conversation, created, editable, pendingFields, organizationNames, observed }: {
  observed?: Record<number, string>;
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
  const groups = [["identity", ONBOARDING_BRAND_FIELDS.filter(field => field.step === "identity" && field.kind !== "organization" && (field.key !== "slug" || created))],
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
        const href = entry?.evidence?.url && publicSource(entry.evidence.url);
        const title = entry?.evidence?.title?.trim();
        const empty = !derived && !filled(entry?.value);
        return <UiProperty key={field.key} label={label} empty={empty}
          action={editable && !waiting ? <UiIconButton icon="edit" label={t("Onboarding.sheet.edit", { field: label })} onClick={() => { setIssue(null); setEditing({ key: field.key, value: entry?.value ?? null }); }} /> : undefined}>
          {derived ?? (empty ? (waiting && !entry ? null : t("Onboarding.sheet.empty")) : shown(field, entry?.value))}
          {entry && filled(entry.value) ? <UiTag tone={entry.source === "person" ? "neutral" : "finding"} evidence={href ?
            <SourceCard href={href} title={title && !/^https?:\/\//iu.test(title) ? title : label} recorded={observed?.[entry.seq]} /> : entry.evidence?.quote}>{t(`Onboarding.sources.${entry.source}`)}</UiTag> : null}
        </UiProperty>;
      })}</UiProperties>
    </UiSection>)}
  </UiSheet>;
}
