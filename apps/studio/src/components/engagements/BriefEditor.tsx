"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useMemo, useState } from "react";

import type { BriefAnswers, BriefField, BriefTemplate } from "@/lib/engagements/brief-template-types";

type FieldSource = { by: "human" } | { by: "agent"; quote?: string; run_id?: string; transcript_id?: string; verified?: boolean };

export type BriefEditorProps = {
  answers: BriefAnswers;
  approvedRevision: number | null;
  brandId: string;
  engagementId: string;
  fieldSources: Record<string, FieldSource>;
  revision: number;
  status: "draft" | "approved" | "archived";
  template: BriefTemplate;
  title: string;
};

type Feedback = null | { kind: "saved" | "approved"; revision: number } | { kind: "unchanged" | "conflict" | "invalid" | "error" };

const same = (left: BriefAnswers, right: BriefAnswers) => {
  const normalize = (answers: BriefAnswers) => JSON.stringify(Object.entries(answers)
    .filter(([, value]) => value.length > 0)
    .map(([key, value]) => [key, Array.isArray(value) ? [...value].sort() : value.trim()])
    .sort(([a], [b]) => String(a).localeCompare(String(b))));
  return normalize(left) === normalize(right);
};

/**
 * The brief of an engagement as a form. Saving adds a revision; the server
 * refuses the save if someone else saved or renamed first, and the person
 * keeps what they typed. The form is never rebuilt after a save, so what is
 * typed while a save is on its way stays on screen as an unsaved change.
 */
export function BriefEditor(props: BriefEditorProps) {
  const t = useTranslations("Engagements.editor");
  const brief = useTranslations("Briefs");
  const router = useRouter();
  const [saved, setSaved] = useState({ answers: props.answers, title: props.title, revision: props.revision });
  const [answers, setAnswers] = useState<BriefAnswers>(props.answers);
  const [sources, setSources] = useState(props.fieldSources);
  const [title, setTitle] = useState(props.title);
  const [note, setNote] = useState("");
  const [status, setStatus] = useState(props.status);
  const [approvedRevision, setApprovedRevision] = useState(props.approvedRevision);
  const [busy, setBusy] = useState<null | "save" | "approve" | "archive">(null);
  const [feedback, setFeedback] = useState<Feedback>(null);

  const dirty = useMemo(() => title.trim() !== saved.title || !same(answers, saved.answers), [answers, saved, title]);
  const readOnly = status === "archived";
  const base = `/api/brands/${props.brandId}/engagements/${props.engagementId}`;

  function change(field: BriefField, value: string | string[]) {
    setFeedback(null);
    setAnswers((current) => ({ ...current, [field.key]: value }));
    // Once a person edits a field, it is theirs: the agent's quote no longer backs it.
    setSources((current) => (current[field.key]?.by === "agent" ? { ...current, [field.key]: { by: "human" } } : current));
  }

  async function save() {
    if (busy || readOnly) return;
    if (!dirty) { setFeedback({ kind: "unchanged" }); return; }
    setBusy("save");
    setFeedback(null);
    // What is sent is fixed here; the person may keep typing while it travels.
    const sent = { answers, note, title };
    try {
      const response = await fetch(base, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          expected_revision: saved.revision, expected_title: saved.title, answers: sent.answers, field_sources: sources, note: sent.note, title: sent.title
        })
      });
      if (response.status === 409) { setFeedback({ kind: "conflict" }); return; }
      if (response.status === 422) { setFeedback({ kind: "invalid" }); return; }
      if (!response.ok) throw new Error(String(response.status));
      const { data } = await response.json() as { data: { revision: number; title: string } };
      setSaved({ answers: sent.answers, title: data.title, revision: data.revision });
      // Only what was sent is settled. Anything typed since then is kept and shows as unsaved.
      setTitle((current) => (current === sent.title ? data.title : current));
      setNote((current) => (current === sent.note ? "" : current));
      setFeedback({ kind: "saved", revision: data.revision });
      router.refresh();
    } catch {
      setFeedback({ kind: "error" });
    } finally {
      setBusy(null);
    }
  }

  async function act(action: "approve" | "archive") {
    if (busy || readOnly || (action === "approve" && dirty)) return;
    setBusy(action);
    setFeedback(null);
    try {
      const response = await fetch(`${base}/${action}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(action === "approve" ? { revision: saved.revision } : {})
      });
      if (response.status === 409) { setFeedback({ kind: "conflict" }); return; }
      if (!response.ok) throw new Error(String(response.status));
      const { data } = await response.json() as { data: { approved_revision: number | null; status: BriefEditorProps["status"] } };
      setStatus(data.status);
      setApprovedRevision(data.approved_revision);
      if (action === "approve") setFeedback({ kind: "approved", revision: saved.revision });
      router.refresh();
    } catch {
      setFeedback({ kind: "error" });
    } finally {
      setBusy(null);
    }
  }

  return (
    <form className="brief-editor" onSubmit={(event) => { event.preventDefault(); void save(); }}>
      {readOnly ? <p className="brief-feedback brief-feedback--notice">{t("archived")}</p> : null}
      <label className="admin-form-field brief-editor__title">
        <span>{t("name")}</span>
        <input disabled={readOnly} maxLength={200} onChange={(event) => { setFeedback(null); setTitle(event.target.value); }} required value={title} />
      </label>

      {props.template.sections.map((section) => (
        <fieldset className={section.internal ? "brief-section brief-section--internal" : "brief-section"} disabled={readOnly} key={section.key}>
          <legend>
            {brief(`sections.${section.key}.title`)}
            {section.internal ? <span className="brief-section__badge">{t("internalBadge")}</span> : null}
          </legend>
          {section.intro ? <p className="brief-section__intro">{brief(`sections.${section.key}.intro`)}</p> : null}
          {section.fields.map((field) => {
            const source = sources[field.key];
            const value = answers[field.key];
            const label = brief(`fields.${field.key}.label`);
            return (
              <div className="brief-field" key={field.key}>
                <div className="brief-field__label">
                  <strong id={`brief-${field.key}`}>{label}</strong>
                  {field.help ? <small>{brief(`fields.${field.key}.help`)}</small> : null}
                </div>
                <div className="brief-field__answer">
                  {field.kind === "text" ? (
                    (field.lines ?? 2) > 1 ? (
                      <textarea aria-labelledby={`brief-${field.key}`} maxLength={4000} onChange={(event) => change(field, event.target.value)}
                        rows={field.lines ?? 2} value={typeof value === "string" ? value : ""} />
                    ) : (
                      <input aria-labelledby={`brief-${field.key}`} maxLength={4000} onChange={(event) => change(field, event.target.value)}
                        value={typeof value === "string" ? value : ""} />
                    )
                  ) : (
                    <div aria-labelledby={`brief-${field.key}`} className="brief-options" role={field.kind === "single" ? "radiogroup" : "group"}>
                      {(field.options ?? []).map((option) => {
                        const selected = Array.isArray(value) ? value : [];
                        const checked = selected.includes(option);
                        return (
                          <label className="brief-option" key={option}>
                            <input
                              checked={checked}
                              name={`brief-${field.key}`}
                              onChange={() => change(field, field.kind === "single"
                                ? [option]
                                : checked ? selected.filter((item) => item !== option) : [...selected, option])}
                              type={field.kind === "single" ? "radio" : "checkbox"}
                            />
                            <span>{brief(`options.${field.key}.${option}`)}</span>
                          </label>
                        );
                      })}
                      {field.kind === "single" && Array.isArray(value) && value.length > 0 ? (
                        <button className="admin-button admin-button--plain" onClick={() => change(field, [])} type="button">{t("clear")}</button>
                      ) : null}
                    </div>
                  )}
                  {source?.by === "agent" ? (
                    <p className={source.verified === false ? "brief-field__source brief-field__source--unverified" : "brief-field__source"}>
                      <strong>{t("agentProposed")}</strong>
                      {source.verified === false ? ` · ${t("agentUnverified")}` : source.quote ? ` · ${t("agentQuote", { quote: source.quote })}` : null}
                    </p>
                  ) : null}
                </div>
              </div>
            );
          })}
        </fieldset>
      ))}

      {readOnly ? null : (
        <div className="brief-editor__footer">
          <label className="admin-form-field brief-editor__note">
            <span>{t("note")}</span>
            <input maxLength={500} onChange={(event) => setNote(event.target.value)} placeholder={t("notePlaceholder")} value={note} />
          </label>
          <div className="brief-editor__actions">
            <span aria-live="polite" className={feedbackClass(feedback)} role="status">
              {feedback === null
                ? dirty ? t("unsaved") : approvedRevision ? t("approvedAt", { revision: approvedRevision }) : ""
                : feedback.kind === "saved" ? t("saved", { revision: feedback.revision })
                : feedback.kind === "approved" ? t("approvedNow", { revision: feedback.revision })
                : t(feedback.kind)}
              {feedback?.kind === "conflict" ? (
                <button className="admin-button admin-button--plain" onClick={() => window.location.reload()} type="button">{t("reload")}</button>
              ) : null}
            </span>
            <button className="admin-button admin-button--quiet" disabled={busy !== null} onClick={() => void act("archive")} type="button">
              {t("archive")}
            </button>
            <button
              className="admin-button"
              disabled={busy !== null || dirty || approvedRevision === saved.revision}
              onClick={() => void act("approve")}
              title={dirty ? t("approveHint") : undefined}
              type="button"
            >
              {busy === "approve" ? t("approving") : t("approve")}
            </button>
            <button className="admin-button admin-button--primary" disabled={busy !== null || !title.trim()} type="submit">
              {busy === "save" ? t("saving") : t("save")}
            </button>
          </div>
        </div>
      )}
    </form>
  );
}

function feedbackClass(feedback: Feedback) {
  if (!feedback) return "brief-feedback";
  if (feedback.kind === "saved" || feedback.kind === "approved") return "brief-feedback brief-feedback--success";
  if (feedback.kind === "unchanged") return "brief-feedback";
  return "brief-feedback brief-feedback--error";
}
