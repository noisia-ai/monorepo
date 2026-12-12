"use client";

import { useEffect, useMemo, useState, useRef } from "react";
import { useLocale, useTranslations } from "next-intl";
import { studyBriefChoiceV1, studyCanDiscardV1, studyContinueKindV1, studyControlBodyV1, studyCreateInputSchemaV1, studyCreatedLabelV1, studyFormCategoryFromV1, studyFormFromBriefV1, studyNamesFromTextV1, studyPeriodFromDaysV1, studyNeedsNewOneV1, type StudyContinueKindV1, type StudyQuoteV1, studyStepKeyV1 } from "@/lib/data-os/signal-study-api";
import { signalStudyStopReasonV1 } from "@/lib/data-os/signal-listening-stop-reason";
import { useMfpMutation, useMfpResource } from "./useMfpResource";
import { signalPlatformNameV1, signalPublishedDayV1 } from "../signal-v2/signal-display-text";

type Wording = { name: string; definition: string };
type StudyRow = { id: string; name: string; status: "queued" | "running" | "completed" | "failed" | "canceled"; step: string; spent_micro_usd: number;
  cap_micro_usd: number; created_at: string; error_code: string | null; methodology_key: string; output: StudyOutput | null;
  /** Said by the server: whether the study can go on and why, whether it can be canceled, and what its first pass should cost. */
  can_continue?: StudyContinueKindV1 | null; can_cancel?: boolean; can_discard?: boolean; quote?: StudyQuoteV1 | null };
type StudyOutput = { status: string; cut: { mentions: number; corpus_mentions: number };
  directed: { mentions: number; about_the_subject: number; with_a_motive: number; without_a_motive: number };
  layer_stability: { kappa: number | null } | null;
  layers: Array<{ layer: string; permission: string; motives: number; mentions: number; share_of_directed: number }>;
  motives: Array<{ motive_key: string; wording: { original: Wording; en: Wording; es: Wording }; layer: string; permission: string; mentions: number;
    share_of_directed: number; mentions_with_trigger_signal: number; mentions_with_barrier_signal: number; mentions_with_tension: number;
    verbatims: Array<{ quote: string; url: string; platform: string | null; published_at: string | null }> }> };
type List = { contract_version: "signal-studies-v1"; workspace_id: string; can_edit: boolean; can_run: boolean; studies: StudyRow[];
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
function StudyControl({ action, kind, endpoint, onAccessDenied, onDone }: {
  action: "continue" | "cancel" | "discard"; kind?: StudyContinueKindV1; endpoint: string; onAccessDenied?: () => void; onDone: () => void }) {
  const t = useTranslations("Studies");
  const go = useMfpMutation(endpoint, onAccessDenied);
  const label = action === "discard" ? go.busy ? "discarding" : "discard"
    : action === "cancel" ? go.busy ? "canceling" : "cancel" : go.busy ? "continuing" : kind === "retry" ? "retry" : "continue";
  return <><button className="admin-button" type="button" disabled={go.busy}
    onClick={() => void go.send(go.pending ? undefined : studyControlBodyV1(action)).then(result => { if (result) onDone(); })}>{t(label)}</button>
    {go.error ? <small className="team-msg team-msg--error" role="alert"> {t(action === "discard" ? "discardError" : action === "cancel" ? "cancelError" : "continueError")}</small> : null}</>;
}
const usd = (micro: number) => (micro / 1e6).toFixed(2);
export function Studies({ brandId, workspaceId, timezone = "UTC", onAccessDenied, onPromoted }: {
  /** With it, the form offers the brand's approved briefs to start the study from. */
  brandId?: string; workspaceId: string;
  /** The brand's time zone: the days of a study's period start and end in it. */
  timezone?: string; onAccessDenied?: () => void; onPromoted?: () => void;
}) {
  const t = useTranslations("Studies"), locale = useLocale();
  const endpoint = `/api/data-os/signal/${encodeURIComponent(workspaceId)}/studies`;
  const resource = useMfpResource<List>(endpoint, "signal-studies-v1", undefined, true);
  const create = useMfpMutation(endpoint, onAccessDenied);
  const [form, setForm] = useState({ name: "", kind: "category" as typeof KINDS[number], subject: "", category: "", own_brand: "", competitors: "", alternatives: "",
    conventional_category: "", lexicon: "" });
  const [open, setOpen] = useState<string | null>(null);
  const [briefs, setBriefs] = useState<Array<{ approved: boolean; id: string; revision: number; title: string }>>([]);
  const [brief, setBrief] = useState("");
  useEffect(() => {
    if (!brandId) return;
    let live = true;
    // Only the team may read briefs: for anyone else this answers 403 and the choice is simply not offered.
    void fetch(`/api/brands/${encodeURIComponent(brandId)}/engagements`).then(response => response.ok ? response.json() : null).then((json: {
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
    }).catch(() => undefined);
    return () => { live = false; };
  }, [brandId]);
  const list = resource.data?.workspace_id === workspaceId ? resource.data : null;
  const chosenBrief = briefs.find(item => item.id === brief) ?? null;
  // Choosing a brief fills what the brief already says. It reads the revision the study will start from, and it never
  // replaces what the person wrote: only the fields still empty are filled.
  const [filledFrom, setFilledFrom] = useState<{ id: string; category: "brand" | "brief" | null } | null>(null);
  const briefId = chosenBrief?.id ?? null, briefRevision = chosenBrief?.revision ?? null;
  const written = useRef(form);
  written.current = form;
  useEffect(() => {
    setFilledFrom(null);
    if (!brandId || !briefId) return;
    let live = true;
    const json = (response: Response) => response.ok ? response.json() : null;
    // The category of a study is the one the brand's cut is made with, so it is read from the brand's labeling settings.
    // A brand that has none yet, or settings that cannot be read, leave the brief's category as the starting point.
    void Promise.all([
      fetch(`/api/brands/${encodeURIComponent(brandId)}/engagements/${encodeURIComponent(briefId)}`).then(json),
      fetch(`/api/data-os/signal/${encodeURIComponent(workspaceId)}/labeling/settings`, { cache: "no-store" }).then(json).catch(() => null)
    ]).then(([engagement, settings]: [{ data?: { engagement: { title: string }; revisions: Array<{ revision: number; answers: Record<string, unknown> }> } } | null,
      { category?: string } | null]) => {
      const read = engagement?.data?.revisions.find(item => item.revision === briefRevision);
      if (!live || !engagement?.data || !read) return;
      const from = { title: engagement.data.engagement.title, answers: read.answers }, brandCategory = settings?.category ?? null;
      setFilledFrom({ id: briefId, category: studyFormCategoryFromV1(written.current, from, brandCategory) });
      setForm(current => studyFormFromBriefV1(current, from, brandCategory));
    }).catch(() => undefined);
    return () => { live = false; };
  }, [brandId, briefId, briefRevision, workspaceId]);
  // The period is optional: with no days the study reads everything collected, as it always did.
  const [days, setDays] = useState({ from: "", to: "" });
  const chosenPeriod = useMemo(() => studyPeriodFromDaysV1(days.from, days.to, timezone), [days, timezone]);
  const input = useMemo(() => {
    if (chosenPeriod.error) return null;
    const parsed = studyCreateInputSchemaV1.omit({ idempotency_key: true }).safeParse({ name: form.name,
      ...(chosenPeriod.period ? { period: chosenPeriod.period } : {}),
      subject: { kind: form.kind, name: form.subject, category: form.category, own_brand: form.own_brand, competitors: studyNamesFromTextV1(form.competitors),
        alternatives: studyNamesFromTextV1(form.alternatives), ...(form.kind === "alternative" ? { conventional_category: form.conventional_category } : {}) },
      ...(form.lexicon.trim() ? { lexicon_terms: studyNamesFromTextV1(form.lexicon, 400) } : {}),
      ...(chosenBrief ? { engagement: { id: chosenBrief.id, revision: chosenBrief.revision } } : {}) });
    return parsed.success ? parsed.data : null;
  }, [form, chosenBrief, chosenPeriod]);
  if (!list) return resource.loading ? <p role="status">{t("loading")}</p>
    // The feature being off answers 404 and shows nothing; any other failure is said out loud.
    : resource.error && resource.error !== "forbidden" && resource.error !== "listening_not_enabled" ? <p className="team-msg team-msg--error" role="alert">{t("unavailable")}</p> : null;
  const field = (name: keyof typeof form, max: number) => <label>{t(`form.${name}`)}
    <input maxLength={max} value={form[name]} disabled={create.busy} onChange={event => setForm(current => ({ ...current, [name]: event.target.value }))} /></label>;
  const names = (name: "competitors" | "alternatives" | "lexicon") => <label>{t(`form.${name}`)}
    <textarea rows={2} maxLength={name === "lexicon" ? 12000 : 1800} value={form[name]} disabled={create.busy} onChange={event => setForm(current => ({ ...current, [name]: event.target.value }))} /></label>;

  return <section className="admin-section" aria-label={t("title")} aria-busy={resource.loading || create.busy}>
    <header className="admin-section__head"><div><h2>{t("title")}</h2><p>{t("body")}</p></div>
      <button className="admin-button" type="button" disabled={resource.loading} onClick={() => void resource.read()}>{t("refresh")}</button></header>
    <div className="admin-section__body admin-drawer-form">
      {list.studies.length === 0 ? <p>{t("empty")}</p> : <table>
        <thead><tr><th>{t("col.name")}</th><th>{t("col.status")}</th><th>{t("col.cost")}</th><th>{t("col.created")}</th><th /></tr></thead>
        <tbody>{list.studies.map(study => <tr key={study.id}>
          <td>{study.name}</td>
          <td>{t(studyStatusKeyV1(study))}{study.status === "running" ? ` · ${t(studyStepKeyV1(study))}` : ""}
            {studyContinueKindV1(study) && list.can_run ? <>{" "}<StudyControl action="continue" kind={studyContinueKindV1(study)!} endpoint={`${endpoint}/${study.id}`}
              onAccessDenied={onAccessDenied} onDone={() => void resource.read()} /></> : null}
            {study.can_cancel === true && list.can_run ? <>{" "}<StudyControl action="cancel" endpoint={`${endpoint}/${study.id}`}
              onAccessDenied={onAccessDenied} onDone={() => void resource.read()} /></> : null}
            {/* A failed or canceled study can be set aside, so its row and its «retry» do not stay in the list for ever.
                It only leaves the list: what it spent and what it answered are kept. */}
            {studyCanDiscardV1(study) && list.can_run ? <>{" "}<StudyControl action="discard" endpoint={`${endpoint}/${study.id}`}
              onAccessDenied={onAccessDenied} onDone={() => void resource.read()} /></> : null}</td>
          <td>{`USD ${usd(study.spent_micro_usd)} / ${usd(study.cap_micro_usd)}`}
            {/* What its first pass should cost, said before it spends. It is of the pass that asks the questions, not of the whole study. */}
            {study.quote && study.status !== "completed" ? <><br /><small>{t("quote", { cost: usd(study.quote.estimated_micro_usd), toAsk: study.quote.mentions_to_ask,
              cut: study.quote.cut_mentions, paid: study.quote.answers_already_paid })}</small></> : null}</td>
          <td>{studyCreatedLabelV1(study, list.studies, signalPublishedDayV1(study.created_at, locale))}</td>
          <td><button className="admin-button" type="button" disabled={study.status !== "completed"} aria-expanded={open === study.id}
            onClick={() => setOpen(current => current === study.id ? null : study.id)}>{t(open === study.id ? "close" : "open")}</button></td>
        </tr>)}</tbody></table>}
      {list.can_run && list.studies.some(studyNeedsNewOneV1) ? <p className="admin-drawer-form__hint">{t("failedHint")}</p> : null}
      {list.can_run && list.studies.some(studyCanDiscardV1) ? <p className="admin-drawer-form__hint">{t("discardHint")}</p> : null}
      {open ? <StudyReport key={open} endpoint={`${endpoint}/${open}`} canPromote={list.can_edit} onAccessDenied={onAccessDenied} onPromoted={onPromoted} /> : null}

      {list.can_run ? <fieldset disabled={create.busy}>
        <legend>{t("form.title")}</legend>
        <p className="admin-drawer-form__hint">{t("form.help")}
          {/* The only figure the form gives is of a study of this brand that already finished: what it cost and how large its cut was. */}
          {list.last_completed ? ` ${list.last_completed.cut_mentions === null ? t("form.lastCompletedCost", { cost: usd(list.last_completed.spent_micro_usd) })
            : t("form.lastCompleted", { cost: usd(list.last_completed.spent_micro_usd), mentions: list.last_completed.cut_mentions })}` : ""}</p>
        {briefs.length > 0 ? <label>{t("form.brief")}<select value={brief} onChange={event => setBrief(event.target.value)}>
          <option value="">{t("form.briefNone")}</option>
          {briefs.map(item => <option key={item.id} value={item.id}>{t(item.approved ? "form.briefOption" : "form.briefOptionDraft", { title: item.title, revision: item.revision })}</option>)}</select></label> : null}
        {filledFrom && filledFrom.id === brief ? <p className="admin-drawer-form__hint" role="status">
          {t(filledFrom.category === "brand" ? "form.fromBriefBrandCategory" : filledFrom.category === "brief" ? "form.fromBriefOwnCategory" : "form.fromBrief")}</p> : null}
        {field("name", 200)}
        <label>{t("form.kind")}<select value={form.kind} onChange={event => setForm(current => ({ ...current, kind: event.target.value as typeof KINDS[number] }))}>
          {KINDS.map(kind => <option key={kind} value={kind}>{t(`kind.${kind}`)}</option>)}</select></label>
        {field("subject", 240)}{field("category", 240)}{field("own_brand", 240)}
        {form.kind === "alternative" ? field("conventional_category", 240) : null}
        {names("competitors")}{names("alternatives")}{names("lexicon")}
        <p className="admin-drawer-form__hint">{t("form.lexiconHelp")}</p>
        <label>{t("form.periodFrom")}<input type="date" value={days.from} max={days.to || undefined} disabled={create.busy}
          onChange={event => setDays(current => ({ ...current, from: event.target.value }))} /></label>
        <label>{t("form.periodTo")}<input type="date" value={days.to} min={days.from || undefined} disabled={create.busy}
          onChange={event => setDays(current => ({ ...current, to: event.target.value }))} /></label>
        <p className="admin-drawer-form__hint">{t("form.periodHelp", { timezone })}</p>
        {chosenPeriod.error ? <p className="team-msg team-msg--error" role="alert">{t(`form.periodError.${chosenPeriod.error}`)}</p> : null}
        <div className="admin-form-actions">
          <button className="admin-button admin-button--primary" type="button" disabled={create.busy || !create.pending && !input}
            onClick={() => void create.send(create.pending ? undefined : input ?? undefined).then(result => { if (result) void resource.read(); })}>
            {t(create.busy ? "form.creating" : create.pending ? "form.retry" : "form.create")}</button>
        </div>
        {!input && !create.pending ? <p className="admin-drawer-form__hint">{t("form.required")}</p> : null}
        {create.error ? <p className="team-msg team-msg--error" role="alert">{t("form.error")}</p> : null}
      </fieldset> : null}
    </div>
  </section>;
}

/** The directional result of one finished study, and the explicit action that carries motives to the report. */
function StudyReport({ endpoint, canPromote, onAccessDenied, onPromoted }: { endpoint: string; canPromote: boolean; onAccessDenied?: () => void; onPromoted?: () => void }) {
  const t = useTranslations("Studies");
  const locale = useLocale(), language = locale.toLowerCase().startsWith("es") ? "es" : "en";
  const resource = useMfpResource<List>(endpoint, "signal-studies-v1");
  const promote = useMfpMutation(`${endpoint}/promotions`, onAccessDenied);
  const [chosen, setChosen] = useState<string[]>([]);
  const study = resource.data?.studies[0], output = study?.output;
  if (!study || !output) return <p role={resource.error ? "alert" : "status"}>{t(resource.error ? "unavailable" : "loading")}</p>;
  const promoted = new Set(resource.data!.promotions.map(item => item.motive_key));
  const toggle = (key: string) => setChosen(current => current.includes(key) ? current.filter(item => item !== key) : [...current, key]);

  return <div className="admin-drawer-form" aria-label={study.name}>
    <h3>{study.name}</h3>
    <p className="team-msg" role="note">{t("directional")}</p>
    <p className="admin-drawer-form__hint">{t("summary", { cut: output.cut.mentions.toLocaleString(), corpus: output.cut.corpus_mentions.toLocaleString(),
      directed: output.directed.about_the_subject.toLocaleString(), withMotive: output.directed.with_a_motive.toLocaleString(),
      kappa: output.layer_stability?.kappa == null ? "—" : output.layer_stability.kappa.toFixed(2) })}</p>
    <table><caption>{t("layersTitle")}</caption>
      <thead><tr><th>{t("col.layer")}</th><th>{t("col.permission")}</th><th>{t("col.motives")}</th><th>{t("col.mentions")}</th><th>{t("col.share")}</th></tr></thead>
      <tbody>{output.layers.map(layer => <tr key={layer.layer}><td>{t(`layer.${layer.layer}`)}</td><td>{t(`permission.${layer.permission}`)}</td>
        <td>{layer.motives}</td><td>{layer.mentions.toLocaleString()}</td><td>{percent(layer.share_of_directed)}</td></tr>)}</tbody></table>
    <table><caption>{t("motivesTitle")}</caption>
      <thead><tr>{canPromote ? <th /> : null}<th>{t("col.motive")}</th><th>{t("col.layer")}</th><th>{t("col.mentions")}</th><th>{t("col.trigger")}</th>
        <th>{t("col.barrier")}</th><th>{t("col.tension")}</th></tr></thead>
      <tbody>{output.motives.map(motive => <tr key={motive.motive_key}>
        {canPromote ? <td><input type="checkbox" aria-label={t("choose", { name: motive.wording[language].name })} disabled={promoted.has(motive.motive_key) || promote.busy}
          checked={promoted.has(motive.motive_key) || chosen.includes(motive.motive_key)} onChange={() => toggle(motive.motive_key)} /></td> : null}
        <td><details><summary>{motive.wording[language].name}</summary><p>{motive.wording[language].definition}</p>
          {motive.verbatims.map(item => <blockquote key={item.url + item.quote}>{item.quote} <a href={item.url} target="_blank" rel="noreferrer noopener">
            {[item.platform ? signalPlatformNameV1(item.platform) : null, item.published_at ? signalPublishedDayV1(item.published_at, locale) : null].filter(Boolean).join(" · ") || t("source")}</a></blockquote>)}</details></td>
        <td>{t(`layer.${motive.layer}`)}</td><td>{`${motive.mentions.toLocaleString()} (${percent(motive.share_of_directed)})`}</td>
        <td>{motive.mentions_with_trigger_signal.toLocaleString()}</td><td>{motive.mentions_with_barrier_signal.toLocaleString()}</td>
        <td>{motive.mentions_with_tension.toLocaleString()}</td></tr>)}</tbody></table>
    {canPromote ? <div className="admin-form-actions">
      <p className="admin-drawer-form__hint">{t("promoteHelp")}</p>
      <button className="admin-button admin-button--primary" type="button" disabled={promote.busy || !promote.pending && chosen.length === 0}
        onClick={() => void promote.send(promote.pending ? undefined : { motive_keys: chosen }).then(result => { if (result) { setChosen([]); void resource.read(); onPromoted?.(); } })}>
        {t(promote.busy ? "promoting" : promote.pending ? "form.retry" : "promote", { count: chosen.length })}</button>
    </div> : null}
    {promote.error ? <p className="team-msg team-msg--error" role="alert">{t("promoteError")}</p> : null}
  </div>;
}
