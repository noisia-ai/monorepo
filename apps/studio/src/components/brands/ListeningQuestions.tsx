"use client";

import { useEffect, useMemo, useState, useRef } from "react";
import { useTranslations } from "next-intl";
import type { SignalListeningStateV1 } from "@noisia/db";
import { listeningKeyFromLabelV1, listeningQuestionInputSchemaV1, type ListeningQuestionInputV1 } from "@/lib/data-os/signal-listening-api";
import { listeningRunButtonKeyV1, listeningRunStatusKeyV1 } from "@/lib/data-os/signal-listening-stop-reason";
import { createOnDemandReadsV1 } from "@/lib/data-os/on-demand-reads";
import { readMfpResource } from "@/lib/data-os/mfp-resource-read";
import { useMfpMutation, useMfpResource, useOnDemandRead } from "./useMfpResource";

type Estimate = { contract_version: "signal-listening-estimate-v1"; roots: number; requests: number; estimated_micro_usd: number;
  topics_without_wording: number; questions: Array<{ label: string; scope: string; roots: number; pending: number }> };
type State = SignalListeningStateV1;
// `role` and `country` are not edited here. They are carried from what was read to what is saved: a question that says
// where a mention is from keeps saying it when somebody edits any question on this screen.
type DraftOption = { id: string; key: string; name: string; definition: string; country?: string };
type DraftQuestion = { id: string; key: string; text: string; scope: "all" | "consumer_category"; active: boolean; options: DraftOption[]; role?: "market" };

const uid = () => crypto.randomUUID();
export const listeningDraftFromQuestionsV1 = (questions: State["configuration"]["questions"]): DraftQuestion[] => questions.map(question => ({ id: uid(), key: question.key,
  text: question.text, scope: question.scope, active: question.active, ...(question.role ? { role: question.role } : {}),
  options: question.options.map(option => ({ id: uid(), key: option.key, name: option.key, definition: option.definition,
    ...(option.country ? { country: option.country } : {}) })) }));
const toDraft = listeningDraftFromQuestionsV1;
/** Keys of saved items never change, so their answers stay in the cache. New items get a key from their text. */
export function listeningInputFromDraftV1(draft: DraftQuestion[], reserved: readonly string[]): ListeningQuestionInputV1[] | null {
  if (draft.some(question => question.options.some(option => !option.name.trim()))) return null;
  const taken = new Set([...reserved, ...draft.map(question => question.key).filter(Boolean)]);
  const questions = draft.map(question => {
    const optionKeys = new Set(question.options.map(option => option.key).filter(Boolean));
    const key = question.key || listeningKeyFromLabelV1(question.text, taken); taken.add(key);
    return { key, text: question.text.trim(), scope: question.scope, active: question.active, origin: "brand_os" as const, human_locked: true,
      ...(question.role ? { role: question.role } : {}),
      options: question.options.map(option => {
        const optionKey = option.key || listeningKeyFromLabelV1(option.name, optionKeys); optionKeys.add(optionKey);
        return { key: optionKey, definition: option.definition.trim(), ...(option.country ? { country: option.country } : {}) };
      }) };
  });
  return questions.every(question => listeningQuestionInputSchemaV1.safeParse(question).success) ? questions : null;
}
const comparable = (questions: ListeningQuestionInputV1[] | null) => JSON.stringify(questions?.map(question => ({ key: question.key, text: question.text,
  scope: question.scope, active: question.active, options: [...question.options].sort((a, b) => a.key.localeCompare(b.key)) }))
  .sort((a, b) => a.key.localeCompare(b.key)) ?? null);

/** What an estimate is of: the saved questions, the map and its mentions, and the last run. A change in any makes it stale. */
export const listeningEstimateKeyV1 = (state: Pick<State, "revision" | "unsaved_settings" | "population" | "run">) =>
  [state.revision, state.unsaved_settings, state.population?.map_id ?? "", state.population?.roots ?? "", state.run?.id ?? "", state.run?.status ?? ""].join(":");

const estimateReads = createOnDemandReadsV1<Estimate>(async endpoint => {
  const response = await readMfpResource(endpoint), body = await response.json().catch(() => null) as (Estimate & { error?: string }) | null;
  if (!response.ok || body?.contract_version !== "signal-listening-estimate-v1") throw new Error(body?.error ?? "request");
  return body;
});

/** Brand OS: the questions with options this brand asks of its listening, and the button that asks what is pending. */
export function ListeningQuestions({ workspaceId, refreshSignal, onAccessDenied }: {
  workspaceId: string;
  /** Changes when the topic screen saved its settings or read its catalog again: the state here is read again. */
  refreshSignal?: string; onAccessDenied?: () => void;
}) {
  const t = useTranslations("Listening");
  const endpoint = `/api/data-os/signal/${encodeURIComponent(workspaceId)}/listening`;
  const resource = useMfpResource<State>(endpoint, "signal-listening-state-v1", undefined, true);
  const save = useMfpMutation(endpoint, onAccessDenied), run = useMfpMutation(endpoint, onAccessDenied);
  const state = resource.data?.workspace_id === workspaceId ? resource.data : null;
  // The topic screen reads its catalog again most of a minute after it opens. This section used to be mounted again
  // for it: it went back to "loading", and questions being written were lost. It reads again and keeps what it shows.
  const read = resource.read, asked = useRef(refreshSignal);
  useEffect(() => { if (asked.current === refreshSignal) return; asked.current = refreshSignal; void read(); }, [read, refreshSignal]);
  // The estimate scans the answer cache, and with a large corpus that takes most of a minute and holds a connection the
  // rest of the screen needs. It is worked out when the person asks for it, never by opening the screen; a saved version
  // or a change in the last run makes it stale, and it is asked for again. What was asked is kept outside the section,
  // so a section that is mounted again finds it, neither lost nor asked twice.
  const estimateKey = state ? listeningEstimateKeyV1(state) : null;
  const estimates = useOnDemandRead(estimateReads, `${endpoint}?view=estimate`, estimateKey);
  const estimate = estimates.data;
  const [draft, setDraft] = useState<DraftQuestion[]>([]);
  useEffect(() => { if (state) setDraft(toDraft(state.configuration.questions)); }, [state?.revision, state?.workspace_id]); // eslint-disable-line react-hooks/exhaustive-deps
  const reserved = useMemo(() => ["voice", "promotion", "trigger_barrier", ...(state?.configuration.defined_topics.map(topic => topic.key) ?? [])], [state]);
  const input = useMemo(() => listeningInputFromDraftV1(draft, reserved), [draft, reserved]);
  if (!state) return resource.loading ? <p role="status">{t("loading")}</p>
    // The feature being off answers 404 and shows nothing; any other failure is said out loud.
    : resource.error && resource.error !== "forbidden" && resource.error !== "listening_not_enabled"
      ? <p className="team-msg team-msg--error" role="alert">{t(resource.error === "listening_category_required" ? "categoryRequired" : "unavailable")}</p> : null;

  const stored = comparable(state.configuration.questions.map(question => ({ ...question })));
  const dirty = comparable(input) !== stored;
  const active = ["queued", "running"].includes(state.run?.status ?? "");
  const disabled = !state.can_edit || save.busy || active;
  const pending = estimate?.questions.reduce((sum, question) => sum + question.pending, 0) ?? 0;
  // Nobody types a ceiling. The server sets one (three times the estimate) and a pass that reaches it stops with what it answered:
  // the same button then asks what is left, and says whether it goes on or tries again.
  const edit = (id: string, change: Partial<DraftQuestion>) => setDraft(current => current.map(question => question.id === id ? { ...question, ...change } : question));
  const editOption = (questionId: string, optionId: string, change: Partial<DraftOption>) => setDraft(current => current.map(question => question.id !== questionId ? question
    : { ...question, options: question.options.map(option => option.id === optionId ? { ...option, ...change } : option) }));
  const label = (value: string) => value.startsWith("question:") ? draft.find(question => question.key === value.slice(9))?.text ?? value.slice(9)
    : value.startsWith("interest:") ? state.configuration.defined_topics.find(topic => topic.key === value.slice(9))?.name ?? value.slice(9)
    : t(value === "voice" ? "baseVoice" : value === "topics" ? "discoveredTopics" : "basePromotion");

  return <section className="admin-section" aria-label={t("title")} aria-busy={resource.loading || save.busy || run.busy}>
    <header className="admin-section__head"><div><h2>{t("title")}</h2><p>{t("body")}</p></div>
      <button className="admin-button" type="button" disabled={resource.loading} onClick={() => void resource.read()}>{t("refresh")}</button></header>
    <div className="admin-section__body admin-drawer-form">
      <p className="admin-drawer-form__hint">{t("baseHelp", { topics: state.configuration.defined_topics.filter(topic => topic.active).length })}</p>
      {draft.length === 0 ? <p>{t("empty")}</p> : null}
      {draft.map((question, index) => <fieldset key={question.id} disabled={disabled}>
        <legend>{t("questionNumber", { number: index + 1 })}</legend>
        <label>{t("questionText")}<textarea rows={2} maxLength={600} value={question.text} onChange={event => edit(question.id, { text: event.target.value })} /></label>
        <label>{t("scope")}<select value={question.scope} onChange={event => edit(question.id, { scope: event.target.value as DraftQuestion["scope"] })}>
          <option value="consumer_category">{t("scopeConsumer")}</option><option value="all">{t("scopeAll")}</option></select></label>
        <label><input type="checkbox" checked={question.active} onChange={event => edit(question.id, { active: event.target.checked })} />{t("active")}</label>
        {question.options.map(option => <div key={option.id} className="admin-form-actions">
          <label>{t("optionName")}<input maxLength={48} value={option.name} disabled={Boolean(option.key)} onChange={event => editOption(question.id, option.id, { name: event.target.value })} /></label>
          <label>{t("optionDefinition")}<input maxLength={600} value={option.definition} onChange={event => editOption(question.id, option.id, { definition: event.target.value })} /></label>
          <button className="admin-button" type="button" disabled={question.options.length <= 2}
            onClick={() => edit(question.id, { options: question.options.filter(item => item.id !== option.id) })}>{t("removeOption")}</button>
        </div>)}
        <div className="admin-form-actions">
          <button className="admin-button" type="button" disabled={question.options.length >= 12}
            onClick={() => edit(question.id, { options: [...question.options, { id: uid(), key: "", name: "", definition: "" }] })}>{t("addOption")}</button>
          <button className="admin-button" type="button" onClick={() => setDraft(current => current.filter(item => item.id !== question.id))}>{t("removeQuestion")}</button>
        </div>
      </fieldset>)}
      <div className="admin-form-actions">
        <button className="admin-button" type="button" disabled={disabled || draft.length >= 16} onClick={() => setDraft(current => [...current, { id: uid(), key: "", text: "",
          scope: "consumer_category", active: true, options: [{ id: uid(), key: "", name: "", definition: "" }, { id: uid(), key: "", name: "", definition: "" }] }])}>{t("addQuestion")}</button>
        <button className="admin-button admin-button--primary" type="button" disabled={!state.can_edit || save.busy || active || !save.pending && (!dirty || !input)}
          onClick={() => void save.send(save.pending ? undefined : { expected_revision: state.revision, questions: input ?? [] }, "PUT")
            .then(result => { if (result) void resource.read(); })}>
          {t(save.busy ? "saving" : save.pending ? "retry" : "save")}</button>
      </div>
      {dirty && !input ? <p className="team-msg team-msg--error" role="alert">{t("invalid")}</p> : null}
      {save.error ? <p className="team-msg team-msg--error" role="alert">{t("saveError")}</p> : null}

      <h3>{t("updateTitle")}</h3>
      <p className="admin-drawer-form__hint">{t("updateHelp")}</p>
      {!state.population ? <p>{t("noPopulation")}</p> : !estimate ? estimates.loading ? <p role="status">{t("estimating")}</p> : <>
          {estimates.error ? <p className="team-msg team-msg--error" role="alert">{t("estimateError")}</p> : <p className="admin-drawer-form__hint">{t("estimateOnDemand")}</p>}
          <div className="admin-form-actions"><button className="admin-button" type="button" disabled={active}
            onClick={() => void estimates.read()}>{t(estimates.error ? "retry" : "estimate")}</button></div></>
        : <table><thead><tr><th>{t("colQuestion")}</th><th>{t("colScope")}</th><th>{t("colRoots")}</th><th>{t("colPending")}</th></tr></thead>
        <tbody>{estimate.questions.map(question => <tr key={question.label}><td>{label(question.label)}</td>
          <td>{t(question.scope === "all" ? "scopeAllShort" : "scopeConsumerShort")}</td><td>{question.roots.toLocaleString()}</td>
          <td>{question.pending.toLocaleString()}</td></tr>)}</tbody></table>}
      {estimate?.topics_without_wording ? <p className="admin-drawer-form__hint">{t("topicsWithoutWording", { count: estimate.topics_without_wording })}</p> : null}
      {state.unsaved_settings ? <p className="admin-drawer-form__hint">{t("settingsChanged")}</p> : null}
      {state.can_run && state.population && estimate ? <div className="admin-form-actions">
        <button className="admin-button admin-button--primary" type="button"
          disabled={active || run.busy || !run.pending && (dirty || pending === 0)}
          onClick={() => void run.send(run.pending ? undefined : {}).then(result => { if (result) void resource.read(); })}>
          {t(listeningRunButtonKeyV1({ active, resend: run.pending, status: state.run?.status ?? null, error_code: state.run?.error_code ?? null, pending, sending: run.busy }),
            { cost: (estimate.estimated_micro_usd / 1e6).toFixed(2) })}</button>
      </div> : null}
      {state.can_run && state.population && estimate && pending > 0 && !active ? <p className="admin-drawer-form__hint">{t("ceiling")}</p> : null}
      {estimate && pending === 0 && state.population ? <p role="status">{t("nothingPending")}</p> : null}
      {run.error ? <p className="team-msg team-msg--error" role="alert">{t("runError")}</p> : null}
      {state.run ? <p role="status">{t(listeningRunStatusKeyV1({ status: state.run.status, error_code: state.run.error_code, estimated: estimate !== null }), { done: state.run.roots_done.toLocaleString(),
        cost: (state.run.spent_micro_usd / 1e6).toFixed(2), rest: ((estimate?.estimated_micro_usd ?? 0) / 1e6).toFixed(2) })}</p> : null}
    </div>
  </section>;
}
