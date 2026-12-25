"use client";
import {UiNotice} from "../ui/UiFeedback";
import { StudyPlan } from "./StudyPlan";
import { UiQuote } from "../ui/UiQuote";
import { UiChipRow, UiTag } from "../ui/UiTag";
import { UiSheet, UiSection, UiStack, UiFieldset, UiDisclosure } from "../ui/UiSheet";
import { UiLabeledInput } from "../ui/UiField";
import { Toggle, UiSelectField } from "../ui/primitives/inputs";
import { UiCardHeader } from "../ui/primitives/surfaces";
import { UiTable,MatrixTable } from "../ui/UiTable";
import { UiButton } from "../ui/UiButton";

import { useEffect, useMemo, useState, useRef } from "react";
import { useLocale, useTranslations } from "next-intl";
import { studyBriefLanguage, studyBriefChoiceV1, studyCanDiscardV1, studyContinueKindV1, studyControlBodyV1, studyCreateInputSchemaV1, studyCreatedLabelV1, studyTitle, studyFormCategoryFromV1, studyFormFromBriefV1, studyNamesFromTextV1, studyPeriodFromDaysV1, studyNeedsNewOneV1, type StudyContinueKindV1, studyStepKeyV1 } from "@/lib/data-os/signal-study-api";
import { signalStudyStopReasonV1 } from "@/lib/data-os/signal-listening-stop-reason";
import { useMfpMutation, useMfpResource } from "./useMfpResource";
import { signalPlatformNameV1, signalPublishedDayV1 } from "../signal-v2/signal-display-text";

type Wording = { name: string; definition: string };
type StudyRow = { book?:import("@noisia/query-engine").StudyBook|null; id: string; name: string; status: "queued" | "running" | "completed" | "failed" | "canceled"; step: string; created_at: string; error_code: string | null; output?: StudyOutput | null;
  /** Said by the server: whether the study can go on and why, whether it can be canceled, and what its first pass should cost. */
  can_continue?: StudyContinueKindV1 | null; can_cancel?: boolean; can_discard?: boolean };
type StudyOutput = { priorities?:Array<{key:string;score:number}>;status: string; cut: { mentions: number; corpus_mentions: number };
  directed: { mentions: number; about_the_subject: number; with_a_motive: number; without_a_motive: number };
  layer_stability: { kappa: number | null } | null;
  layers: Array<{ layer: string; permission: string; motives: number; mentions: number; share_of_directed: number }>;
  motives: Array<{ motive_key: string; wording: { original: Wording; en: Wording; es: Wording }; layer: string; permission: string; mentions: number;
    share_of_directed: number; mentions_with_trigger_signal: number; mentions_with_barrier_signal: number; mentions_with_tension: number;
    verbatims: Array<{ language_fallback?: boolean; quote: string; url: string; platform: string | null; published_at: string | null }> }> };
type List = { default_language?:"es-MX"|"en-US"; guidedEnabled?:boolean; book_available?:boolean; contract_version: "signal-studies-v1"; workspace_id: string; can_edit: boolean; can_run: boolean; studies: StudyRow[];
  promotions: Array<{ motive_key: string; defined_topic_key: string }>; latest?: { status: string } | null;
  /** The last study of the brand that finished: what it spent and how many mentions its cut had. */
  last_completed?: { study_id: string; spent_micro_usd: number; cut_mentions: number | null; completed_at: string } | null };
const KINDS = ["category", "own_brand", "alternative"] as const;
const percent = (value: number) => `${(value * 100).toFixed(1)}%`;

/** Brand OS: the studies of this brand. A study applies a methodology to a cut of the same corpus the report listens to. */
type Stopped = { status: string; error_code: string | null; can_continue?: StudyContinueKindV1 | null };
/**
 * What the row says of the study. One that reached its ceiling is paused, not failed. One that failed says why, also
 * when it can be tried again: "failed" alone leaves the person without a next step.
 */
export function studyStatusKeyV1(study: Stopped): string {
  if (studyContinueKindV1(study) === "ceiling") return "status.paused";
  return study.status === "failed" ? `stopped.${signalStudyStopReasonV1(study.error_code)}` : `status.${study.status}`;
}
/**
 * The two things a person can do to a study from its row: go on with it, or cancel it. Both are sent to the study of
 * the row, so trying again never asks for a new study and never pays again what was answered. A second click while the
 * first is unanswered sends the same request.
 */
function StudyControl({
  action,
  kind,
  endpoint,
  onAccessDenied,
  onDone,
}: {
  action: "continue" | "cancel" | "discard";
  kind?: StudyContinueKindV1;
  endpoint: string;
  onAccessDenied?: () => void;
  onDone: () => void;
}) {
  const t = useTranslations("Studies");
  const go = useMfpMutation(endpoint, onAccessDenied);
  const label = action === "discard" ? go.busy ? "discarding" : "discard"
    : action === "cancel" ? go.busy ? "canceling" : "cancel" : go.busy ? "continuing" : kind === "retry" ? "retry" : "continue";
  return (
    <>
      <UiButton
        type="button"
        disabled={go.busy}
        onClick={() => void go.send(go.pending ? undefined : studyControlBodyV1(action)).then(result => { if (result) onDone(); })}
      >
        {t(label)}
      </UiButton>
      {go.error ? (
        <small role="alert">
          {" "}
          {t(action === "discard" ? "discardError" : action === "cancel" ? "cancelError" : "continueError")}
        </small>
      ) : null}
    </>
  );
}
export function Studies({
  mode="all",initial,onCreated,present=content=>content,
  brandId,
  brandName,
  workspaceId,
  timezone = "UTC",
  onAccessDenied,
  onPromoted,
}: {
  initial?:List;
  mode?:"all"|"runs"|"create";onCreated?:()=>void;
  /** The dialog may unmount. Form data and the original submission stay with this workspace. */
  present?:(content:React.ReactElement|null)=>React.ReactElement|null;
  /** With it, the form offers the brand's approved briefs to start the study from. */
  brandId?: string;
  brandName?: string;
  workspaceId: string;
  /** The brand's time zone: the days of a study's period start and end in it. */
  timezone?: string;
  onAccessDenied?: () => void;
  onPromoted?: () => void;
}) {
  const t = useTranslations("Studies"), locale = useLocale();
  const endpoint = `/api/data-os/signal/${encodeURIComponent(workspaceId)}/studies`;
  const resource = useMfpResource<List>(endpoint, "signal-studies-v1", undefined, true);
  const create = useMfpMutation(endpoint, onAccessDenied);
  const editionCopy=useTranslations("StudyExample");
  const [chosenLanguage,setLanguage]=useState<"es-MX"|"en-US">();
  const [briefLanguage,setBriefLanguage]=useState<{id:string;revision:number;language?:string}>();
  const [guidedChoice,setGuided]=useState(false);
  const [form, setForm] = useState({
    name: "",
    kind: "category" as (typeof KINDS)[number],
    subject: "",
    category: "",
    own_brand: "",
    competitors: "",
    alternatives: "",
    conventional_category: "",
    lexicon: "",
  });
  const [open, setOpen] = useState<string | null>(null);
  const [briefs, setBriefs] = useState<Array<{ approved: boolean; id: string; revision: number; title: string }>>([]);
  const [brief, setBrief] = useState("");
  useEffect(() => {
    if (!brandId) return;
    let live = true;
    // Only the team may read briefs: for anyone else this answers 403 and the choice is simply not offered.
    void fetch(`/api/brands/${encodeURIComponent(brandId)}/engagements`).then((response) => (response.ok ? response.json() : null))
      .then(
        (json: {
      data?: Array<{ approved_revision: number | null; id: string; revision: number; status: string; title: string }> } | null) => {
      if (!live) return;
      // A study starts from the approved revision of a brief, or from its latest one when nobody approved it yet: the
      // approval does not hold the study back. An archived brief is not offered.
      const offered = (json?.data ?? []).flatMap(item => {
        const from = studyBriefChoiceV1(item);
        return from ? [{ id: item.id, title: item.title, ...from }] : [];
      });
      setBriefs(offered);
      // A link from a brief opens this form with that brief already chosen.
      const asked = new URLSearchParams(window.location.search).get("brief");
      if (asked && offered.some(item => item.id === asked)) setBrief(asked);
    },
      )
      .catch(() => undefined);
    return () => { live = false; };
  }, [brandId]);
  const loaded=resource.data??(resource.error?null:initial);
  const list = loaded?.workspace_id === workspaceId ? loaded : null;
  const pages=useTranslations("StudyPages");
  const reviewing=(row:StudyRow)=>row.status==="running" && row.step==="plan_ready";
  const guided = Boolean(list?.guidedEnabled && guidedChoice);
  const chosenBrief = briefs.find(item => item.id === brief) ?? null;
  // Choosing a brief fills what the brief already says. It reads the revision the study will start from, and it never
  // replaces what the person wrote: only the fields still empty are filled.
  const [filledFrom, setFilledFrom] = useState<{ id: string; category: "brand" | "brief" | null } | null>(null);
  const briefId = chosenBrief?.id ?? null, briefRevision = chosenBrief?.revision ?? null;
  const kindEdited = useRef(false);
  const written = useRef(form);
  written.current = form;
  useEffect(() => {
    setFilledFrom(null);
    if (!brandId || !briefId) return;
    let live = true;
    const json = (response: Response) => (response.ok ? response.json() : null);
    // The category of a study is the one the brand's cut is made with, so it is read from the brand's labeling settings.
    // A brand that has none yet, or settings that cannot be read, leave the brief's category as the starting point.
    void Promise.all([
      fetch(`/api/brands/${encodeURIComponent(brandId)}/engagements/${encodeURIComponent(briefId)}`).then(json),
      fetch(`/api/data-os/signal/${encodeURIComponent(workspaceId)}/labeling/settings`, { cache: "no-store" }).then(json).catch(() => null)
    ]).then(([engagement, settings]: [{ data?: { engagement: { title: string }; revisions: Array<{ revision: number; answers: Record<string, unknown> }> } } | null,
      { category?: string } | null]) => {
      const read = engagement?.data?.revisions.find(item => item.revision === briefRevision);
      if (!live || !engagement?.data || !read) return;
      const from = { title: engagement.data.engagement.title, answers: read.answers, brandName, kindEdited: kindEdited.current }, brandCategory = settings?.category ?? null;
      setFilledFrom({ id: briefId, category: studyFormCategoryFromV1(written.current, from, brandCategory) });
      setBriefLanguage({id:briefId,revision:read.revision,language:studyBriefLanguage(read.answers)});
      setForm(current => studyFormFromBriefV1(current, from, brandCategory));
    }).catch(() => undefined);
    return () => { live = false; };
  }, [brandId, brandName, briefId, briefRevision, workspaceId]);
  // The period is optional: with no days the study reads everything collected, as it always did.
  const [days, setDays] = useState({ from: "", to: "" });
  const chosenPeriod = useMemo(() => studyPeriodFromDaysV1(days.from, days.to, timezone), [days, timezone]);
  const readingBrief=briefId && !(briefLanguage?.id===briefId && briefLanguage.revision===briefRevision);
  const language=chosenLanguage ?? (briefId && !readingBrief ? briefLanguage?.language : undefined) ?? list?.default_language;
  const input = useMemo(() => {
    if (chosenPeriod.error) return null;
    if (guided && !list?.book_available) return null;
    const parsed = studyCreateInputSchemaV1.omit({ idempotency_key: true }).safeParse({ name: form.name,
      language:readingBrief ? chosenLanguage : language,...(guided?{guided}:{}),
      ...(chosenPeriod.period ? { period: chosenPeriod.period } : {}),
      subject: { kind: form.kind, name: form.subject, category: form.category, own_brand: form.own_brand, competitors: studyNamesFromTextV1(form.competitors),
        alternatives: studyNamesFromTextV1(form.alternatives), ...(form.kind === "alternative" ? { conventional_category: form.conventional_category } : {}) },
      ...(form.lexicon.trim() ? { lexicon_terms: studyNamesFromTextV1(form.lexicon, 400) } : {}),
      ...(chosenBrief ? { engagement: { id: chosenBrief.id, revision: chosenBrief.revision } } : {}) });
    return parsed.success ? parsed.data : null;
  }, [form, chosenBrief, chosenPeriod,guided,list?.book_available,language,chosenLanguage,readingBrief]);
  if (!list)
    return present(resource.loading ? (
      <p role="status">{t("loading")}</p>
    ) : // The feature being off answers 404 and shows nothing; any other failure is said out loud.
    resource.error && resource.error !== "forbidden" && resource.error !== "listening_not_enabled" ? (
      <p role="alert">{t("unavailable")}</p>
    ) : null);
  if(mode==="create"&&!list.can_run)return present(<UiNotice>{t("unavailable")}</UiNotice>);
  const field = (name: keyof typeof form, max: number) => (
    <UiLabeledInput
      label={t(`form.${name}`)}
      maxLength={max}
      value={form[name]}
      disabled={create.busy}
      onChange={(next) => setForm((current) => ({ ...current, [name]: next }))}
    />
  );
  const names = (name: "competitors" | "alternatives" | "lexicon") => (
    <UiLabeledInput
      label={t(`form.${name}`)}
      rows={2}
      maxLength={name === "lexicon" ? 12000 : 1800}
      value={form[name]}
      disabled={create.busy}
      onChange={(next) => setForm((current) => ({ ...current, [name]: next }))}
    />
  );

  return present(
    <div aria-busy={resource.loading || create.busy}>
      <UiSheet label={t("title")}>
        <UiSection
          title={mode==="all"?t("title"):undefined}
          description={mode==="all"?t("body"):undefined}
          actions={
            <UiButton type="button" disabled={resource.loading} onClick={() => void resource.read()}>
              {t("refresh")}
            </UiButton>
          }
        >
          <UiStack>
            {mode!=="create"&&<>
            {list.guidedEnabled && list.can_run && list.studies.some(reviewing) &&
              <UiNotice tone="success">{pages("reviewPlan")}</UiNotice>}
            {list.guidedEnabled && list.can_run && list.studies.map(study=>study.book ?
              <StudyPlan key={study.id+":"+study.book.revision} book={study.book} name={studyTitle(study.name)}
                endpoint={endpoint+"/"+study.id} onDone={()=>void resource.read()} onDenied={onAccessDenied}/> : null)}
            {list.studies.length === 0 ? (
              <UiNotice>{t("empty")}</UiNotice>
            ) : (
              <UiTable label={t("title")}
                columns={["col.name","col.status","col.created","open"].map(key=>({label:t(key),flexible:key==="col.status"}))}
                rows={list.studies.map(study=>({key:study.id,cells:[
                  studyTitle(study.name),
                  <>
                        {reviewing(study)?pages("reviewPlan"):t(studyStatusKeyV1(study))}
                        {study.status === "running" && !reviewing(study) ? ` · ${t(studyStepKeyV1(study))}` : ""}
                        {studyContinueKindV1(study) && list.can_run ? (
                          <>{" "}<StudyControl action="continue" kind={studyContinueKindV1(study)!} endpoint={`${endpoint}/${study.id}`}
              onAccessDenied={onAccessDenied} onDone={() => void resource.read()} /></>
                        ) : null}
                        {study.can_cancel === true && list.can_run ? (
                          <>{" "}<StudyControl action="cancel" endpoint={`${endpoint}/${study.id}`}
              onAccessDenied={onAccessDenied} onDone={() => void resource.read()} /></>
                        ) : null}
                        {/* A failed or canceled study can be set aside, so its row and its «retry» do not stay in the list for ever.
                It only leaves the list: what it spent and what it answered are kept. */}
                        {studyCanDiscardV1(study) && list.can_run ? (
                          <>{" "}<StudyControl action="discard" endpoint={`${endpoint}/${study.id}`}
              onAccessDenied={onAccessDenied} onDone={() => void resource.read()} /></>
                        ) : null}
                      </>,
                  studyCreatedLabelV1(study, list.studies, locale, timezone),
                  <UiButton key="study-detail"
                          type="button"
                          disabled={study.status !== "completed"}
                          expanded={open === study.id}
                          onClick={() => setOpen((current) => (current === study.id ? null : study.id))}
                        >
                          {t(open === study.id ? "close" : "open")}
                        </UiButton>
                ]}))}
              />
            )}
            {list.can_run && list.studies.some(studyNeedsNewOneV1) ? <UiNotice>{t("failedHint")}</UiNotice> : null}
            {list.can_run && list.studies.some(studyCanDiscardV1) ? <UiNotice>{t("discardHint")}</UiNotice> : null}
            {open ? (
              <StudyReport key={open} endpoint={`${endpoint}/${open}`} canPromote={list.can_edit} onAccessDenied={onAccessDenied} onPromoted={onPromoted} />
            ) : null}

            </>}
            {mode!=="runs" && list.can_run ? (
              <UiStack narrow>
              <UiFieldset disabled={create.busy} title={t("form.title")}>
                <UiNotice>
                  {t(guided ? "form.guidedHelp" : "form.help")}
                </UiNotice>
                {briefs.length > 0 ? (
                  <UiSelectField
                    disabled={create.busy}
                    label={t("form.brief")}
                    value={brief}
                    onChange={setBrief}
                    options={[
                      { value: "", label: t("form.briefNone") },
                      ...briefs.map((item) => ({
                        value: item.id,
                        label: t(item.approved ? "form.briefOption" : "form.briefOptionDraft", { title: item.title, revision: item.revision }),
                      })),
                    ]}
                  />
                ) : null}
                {filledFrom && filledFrom.id === brief ? (
                  <UiNotice>
                    {t(filledFrom.category === "brand" ? "form.fromBriefBrandCategory" : filledFrom.category === "brief" ? "form.fromBriefOwnCategory" : "form.fromBrief")}
                  </UiNotice>
                ) : null}
                <UiSelectField segmented disabled={create.busy} label={editionCopy("editionLanguage")}
                  value={language} onChange={value=>setLanguage(value==="es-MX"?"es-MX":"en-US")}
                  options={[{value:"es-MX",label:"Español (México)"},
                    {value:"en-US",label:"English (US)"}]}/>
                {list.guidedEnabled && (list.book_available || guided) ?<UiSelectField segmented label={t("plan.method")} value={guided?"guided":"classic"}
                  options={["classic","guided"].map(value=>({value,label:t("plan."+value)}))}
                  onChange={value=>setGuided(value==="guided")}/>:null}
                {field("name", 200)}
                <UiSelectField segmented
                  disabled={create.busy}
                  label={t("form.kind")}
                  value={form.kind}
                  onChange={(kind) => {
                    kindEdited.current = true;
                    setForm((current) => ({ ...current, kind: kind as (typeof KINDS)[number] }));
                  }}
                  options={KINDS.map((kind) => ({ value: kind, label: t(`kind.${kind}`) }))}
                />
                {field("subject", 240)}
                {field("category", 240)}
                {field("own_brand", 240)}
                {form.kind === "alternative" ? field("conventional_category", 240) : null}
                {names("competitors")}
                {names("alternatives")}
                {names("lexicon")}
                <UiNotice>{t("form.lexiconHelp")}</UiNotice>
                <UiLabeledInput
                  label={t("form.periodFrom")}
                  type="date"
                  value={days.from}
                  max={days.to || undefined}
                  disabled={create.busy}
                  onChange={(next) => setDays((current) => ({ ...current, from: next }))}
                />
                <UiLabeledInput
                  label={t("form.periodTo")}
                  type="date"
                  value={days.to}
                  min={days.from || undefined}
                  disabled={create.busy}
                  onChange={(next) => setDays((current) => ({ ...current, to: next }))}
                />
                <UiNotice>{t("form.periodHelp", { timezone })}</UiNotice>
                {chosenPeriod.error ? (
                  <UiNotice tone="error">{t(`form.periodError.${chosenPeriod.error}`)}</UiNotice>
                ) : null}
                <UiChipRow>
                  <UiButton
                    variant="primary"
                    type="button"
                    disabled={create.busy || (!create.pending && !input)}
                    onClick={() =>
                      void create.send(create.pending ? undefined : (input ?? undefined)).then(result => { if (result) {if(onCreated)onCreated();else void resource.read();} })
                    }
                  >
                    {t(create.busy ? "form.creating" : create.pending ? "form.retry" : "form.create")}
                  </UiButton>
                </UiChipRow>
                {!input && !create.pending ? <UiNotice>{t("form.required")}</UiNotice> : null}
                {create.error ? <UiNotice tone="error">{t("form.error")}</UiNotice> : null}
              </UiFieldset>
              </UiStack>
            ) : null}
          </UiStack>
        </UiSection>
      </UiSheet>
    </div>
  );
}

/** The directional result of one finished study, and the explicit action that carries motives to the report. */
function StudyReport({
  endpoint,
  canPromote,
  onAccessDenied,
  onPromoted,
}: {
  endpoint: string;
  canPromote: boolean;
  onAccessDenied?: () => void;
  onPromoted?: () => void;
}) {
  const t = useTranslations("Studies");
  const locale = useLocale(), language = locale.toLowerCase().startsWith("es") ? "es" : "en";
  const resource = useMfpResource<List>(endpoint, "signal-studies-v1");
  const promote = useMfpMutation(`${endpoint}/promotions`, onAccessDenied);
  const [chosen, setChosen] = useState<string[]>([]);
  const study = resource.data?.studies[0], output = study?.output;
  if (!study || !output) return <p role={resource.error ? "alert" : "status"}>{t(resource.error ? "unavailable" : "loading")}</p>;
  const promoted = new Set(resource.data!.promotions.map(item => item.motive_key));
  const shortlist=output.priorities?.filter(item=>!promoted.has(item.key)).slice(0,5)??[];
  const toggle = (key: string) => setChosen(current => current.includes(key) ? current.filter(item => item !== key) : [...current, key]);

  return (
    <UiStack label={studyTitle(study.name)}>
      <UiCardHeader title={studyTitle(study.name)} />
      <UiNotice>{t("directional")}</UiNotice>
      <UiNotice>
        {t("summary", { cut: output.cut.mentions.toLocaleString(), corpus: output.cut.corpus_mentions.toLocaleString(),
      directed: output.directed.about_the_subject.toLocaleString(), withMotive: output.directed.with_a_motive.toLocaleString(),
      kappa: output.layer_stability?.kappa == null ? "—" : output.layer_stability.kappa.toFixed(2) })}
      </UiNotice>
      {canPromote && shortlist.length>0 && <UiStack narrow>
        <UiNotice>{t("priorityHint")}</UiNotice>
        {shortlist.map(item=><UiChipRow key={item.key}>
          {output.motives.find(m=>m.motive_key===item.key)?.wording[language].name}
          <strong>{item.score.toFixed(1)}</strong>
        </UiChipRow>)}
        <UiButton disabled={promote.busy || promote.pending} onClick={()=>setChosen(shortlist.map(item=>item.key))}>
          {t("selectPriority")}
        </UiButton>
      </UiStack>}
      <MatrixTable records>
        <caption>{t("layersTitle")}</caption>
        <thead><tr><th>{t("col.layer")}</th><th>{t("col.permission")}</th><th>{t("col.motives")}</th><th>{t("col.mentions")}</th><th>{t("col.share")}</th></tr></thead>
        <tbody>
          {output.layers.map((layer) => (
            <tr key={layer.layer}><td>{t(`layer.${layer.layer}`)}</td><td>{t(`permission.${layer.permission}`)}</td>
        <td>{layer.motives}</td><td>{layer.mentions.toLocaleString()}</td><td>{percent(layer.share_of_directed)}</td></tr>
          ))}
        </tbody>
      </MatrixTable>
      <MatrixTable records>
        <caption>{t("motivesTitle")}</caption>
        <thead><tr>{canPromote ? <th /> : null}<th>{t("col.motive")}</th><th>{t("col.layer")}</th><th>{t("col.mentions")}</th><th>{t("col.trigger")}</th>
        <th>{t("col.barrier")}</th><th>{t("col.tension")}</th></tr></thead>
        <tbody>
          {output.motives.map((motive) => (
            <tr key={motive.motive_key}>
              {canPromote ? (
                <td>
                  <Toggle
                    label={t("choose", { name: motive.wording[language].name })}
                    disabled={promoted.has(motive.motive_key) || promote.busy}
                    checked={promoted.has(motive.motive_key) || chosen.includes(motive.motive_key)}
                    onChange={() => toggle(motive.motive_key)}
                  />
                </td>
              ) : null}
              <td>
                <UiDisclosure title={motive.wording[language].name}>
                  <UiNotice>{motive.wording[language].definition}</UiNotice>
                  {motive.verbatims.map((item) => (
                    <UiQuote key={item.url + item.quote} href={item.url} source={t("source")}
                      actions={item.language_fallback ? <UiTag>{t("fallbackSource")}</UiTag> : undefined}
                      platform={item.platform ? signalPlatformNameV1(item.platform) : null}
                      date={item.published_at ? signalPublishedDayV1(item.published_at, locale) : null}>
                      {item.quote}
                    </UiQuote>
                  ))}
                </UiDisclosure>
              </td>
              <td>{t(`layer.${motive.layer}`)}</td>
              <td>{`${motive.mentions.toLocaleString()} (${percent(motive.share_of_directed)})`}</td>
              <td>{motive.mentions_with_trigger_signal.toLocaleString()}</td>
              <td>{motive.mentions_with_barrier_signal.toLocaleString()}</td>
              <td>{motive.mentions_with_tension.toLocaleString()}</td>
            </tr>
          ))}
        </tbody>
      </MatrixTable>
      {canPromote ? (
        <UiChipRow>
          <UiNotice>{t("promoteHelp")}</UiNotice>
          <UiButton
            variant="primary"
            type="button"
            disabled={promote.busy || (!promote.pending && chosen.length === 0)}
            onClick={() => void promote.send(promote.pending ? undefined : { motive_keys: chosen }).then(result => { if (result) { setChosen([]); void resource.read(); onPromoted?.(); } })}
          >
            {t(promote.busy ? "promoting" : promote.pending ? "form.retry" : "promote", { count: chosen.length })}
          </UiButton>
        </UiChipRow>
      ) : null}
      {promote.error ? <p role="alert">{t("promoteError")}</p> : null}
    </UiStack>
  );
}
