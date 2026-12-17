"use client";
import {
  UiReview, UiProgress, UiProperty, UiProperties,
  UiSheet,
  UiSection,
  UiStack,
  UiChipRow,
  UiButton,
  UiLabeledInput,
  UiNotice,
  UiTag,
} from "@/components/ui";
import {Actions} from "@/components/ui/primitives/surfaces";
import {briefProgress} from "@/lib/engagements/brief";
import { Toggle, Radios } from "@/components/ui/primitives/inputs";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useMemo, useState } from "react";

import type { BriefAnswers, BriefField, BriefTemplate } from "@/lib/engagements/brief-template-types";

type FieldSource = { by: "human" } | { by: "agent"; quote?: string; run_id?: string; transcript_id?: string; verified?: boolean };

export type BriefEditorProps = {
  related?: React.ReactNode;
  sourceCents?:number;
  shareHref?: string;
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
  const costs = useTranslations("BrandQuestions");
  const t = useTranslations("Engagements.editor");
  const brief = useTranslations("Briefs");
  const router = useRouter();
  const [saved, setSaved] = useState({ answers: props.answers, title: props.title, revision: props.revision });
  const [answers, setAnswers] = useState<BriefAnswers>(props.answers);
  const [sources, setSources] = useState(props.fieldSources);
  const [savedSources,setSavedSources]=useState(props.fieldSources);
  const [editing,setEditing]=useState<string[]>([]);
  const sectionAction=(key:string)=>readOnly?null:<UiButton variant="quiet" expanded={editing.includes(key)}
    onClick={()=>setEditing(current=>current.includes(key)?current.filter(x=>x!==key):[...current,key])}>
    {t(editing.includes(key)?"closeSection":"editSection")}
  </UiButton>;
  const words=useTranslations("Engagements");
  const [title, setTitle] = useState(props.title);
  const [note, setNote] = useState("");
  const [status, setStatus] = useState(props.status);
  const [approvedRevision, setApprovedRevision] = useState(props.approvedRevision);
  const [busy, setBusy] = useState<null | "save" | "approve" | "archive">(null);
  const [feedback, setFeedback] = useState<Feedback>(null);

  const dirty = useMemo(() => sources!==savedSources || title.trim() !== saved.title || !same(answers, saved.answers), [answers, saved, title,sources,savedSources]);
  const readOnly = status === "archived";
  const base = `/api/brands/${props.brandId}/engagements/${props.engagementId}`;

  function change(field: BriefField, value: string | string[]) {
    setFeedback(null);
    setAnswers((current) => ({ ...current, [field.key]: value }));
    // Once a person edits a field, it is theirs: the agent's quote no longer backs it.
    setSources((current) =>
      current[field.key]?.by === "agent" ? { ...current, [field.key]: { by: "human" } } : current,
    );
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
      const { data } = (await response.json()) as { data: { revision: number; title: string } };
      setSavedSources(sources);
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
        headers: { "Content-Type": "application/json",
          ...(action==="approve" && props.sourceCents ? {"X-Noisia-Source-Estimate":String(props.sourceCents)}:{}) },
        body: JSON.stringify(action === "approve" ? { revision: saved.revision } : {})
      });
      if (response.status === 409) { setFeedback({ kind: "conflict" }); return; }
      if (!response.ok) throw new Error(String(response.status));
      const { data } = (await response.json()) as {
        data: { approved_revision: number | null; status: BriefEditorProps["status"] };
      };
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

  const progress=briefProgress(props.template,answers);
  const current=approvedRevision===saved.revision && !dirty;
  const summary=<UiSheet><UiSection>
    <UiStack gap={2}>
      <UiTag tone={current?"positive":"neutral"}>{words(`status.${status==="approved"&&!current?"draft":status}`)} · {words("revision",{revision:saved.revision})}</UiTag>
      {(["client","internal"] as const).map(side=><UiProgress key={side} {...progress[side]} label={words(`progress.${side}`,progress[side])}/>)}
      {!dirty && !current && !readOnly && props.sourceCents ? <UiNotice>{costs("sourceEstimate",{amount:(props.sourceCents/100).toFixed(2)})}</UiNotice>:null}
      {!readOnly&&<UiChipRow>
        {dirty?<UiButton variant="primary" disabled={busy!==null||!title.trim()} onClick={()=>void save()}>
          {busy==="save"?t("saving"):t("save")}
        </UiButton>:<UiButton variant="primary" disabled={busy!==null||current||!saved.revision}
          onClick={()=>void act("approve")}>{busy==="approve"?t("approving"):t("approve")}</UiButton>}
        {!busy&&!dirty?<Actions items={[
          ...(props.shareHref?[{label:t("share"),run:()=>router.push(props.shareHref!)}]:[]),
          {label:t("archive"),danger:true,run:()=>void act("archive")}
        ]}/>:null}
      </UiChipRow>}
                {feedback || dirty || approvedRevision ? (
                  <UiNotice
                    tone={
                      feedback?.kind === "saved" || feedback?.kind === "approved"
                        ? "success"
                        : feedback && feedback.kind !== "unchanged"
                          ? "error"
                          : "info"
                    }
                  >
                    {feedback === null
                ? dirty ? t("unsaved") : approvedRevision ? t("approvedAt", { revision: approvedRevision }) : ""
                : feedback.kind === "saved" ? t("saved", { revision: feedback.revision })
                : feedback.kind === "approved" ? t("approvedNow", { revision: feedback.revision })
                : t(feedback.kind)}
                    {feedback?.kind === "conflict" ? (
                      <UiButton variant="quiet" onClick={() => window.location.reload()} type="button">
                        {t("reload")}
                      </UiButton>
                    ) : null}
                  </UiNotice>
                ) : null}

    </UiStack>
  </UiSection></UiSheet>;
  return <UiReview summary={summary} related={props.related}>
    <form onSubmit={event=>{event.preventDefault();void save();}}>
      <UiStack gap={4}>
        <UiSheet>
          <UiSection title={t("name")} actions={sectionAction("name")}>
            {readOnly ? <UiNotice>{t("archived")}</UiNotice> : null}
            {!editing.includes("name")?<strong>{title}</strong>:<UiLabeledInput
              label={t("name")}
              disabled={readOnly}
              maxLength={200}
              onChange={(next) => {
                setFeedback(null);
                setTitle(next);
              }}
              required
              value={title}
            />}
          </UiSection>
        </UiSheet>
        {props.template.sections.map((section) => (
          <UiSheet key={section.key}>
            <UiSection
              title={brief(`sections.${section.key}.title`)}
              description={section.intro ? brief(`sections.${section.key}.intro`) : undefined}
              actions={<UiChipRow>{section.internal ? <UiTag>{t("internalBadge")}</UiTag> : null}{sectionAction(section.key)}</UiChipRow>}
            >
              <UiStack gap={4}>
                {!editing.includes(section.key)&&!section.fields.some(f=>answers[f.key]?.length)?t("emptySection"):null}
                {section.fields.map((field) => {
                  const source = sources[field.key],
                    value = answers[field.key],
                    label = brief(`fields.${field.key}.label`),
                    hint = field.help ? brief(`fields.${field.key}.help`) : undefined;
                  const selected = Array.isArray(value) ? value : [],
                    options = [...(field.options ?? [])];
                  const optionLabel = (option: string) => brief(`options.${field.key}.${option}`);
                  const proposal=source?.by==="agent"?<UiChipRow>
                    <span>{t("agentProposed")} · {t(source.verified===false?"agentUnverified":source.transcript_id||source.quote?"fromCall":"fromBrief")}</span>
                    {readOnly?null:<>
                      <UiButton variant="quiet" onClick={()=>change(field,value??"")}>{t("accept")}</UiButton>
                      <UiButton variant="danger" onClick={()=>change(field,field.kind==="multi"?[]:"")}>{t("discard")}</UiButton>
                    </>}
                  </UiChipRow>:null;
                  if(!editing.includes(section.key)){
                    const show=(v:string)=>options.includes(v)?optionLabel(v):v;
                    const plain=Array.isArray(value)?value.map(show).join(", "):show(value??"");
                    return plain||proposal?<UiProperties key={field.key}><UiProperty label={label}>
                      <UiStack gap={2}><span>{plain || "—"}</span>{proposal}</UiStack>
                    </UiProperty></UiProperties>:null;
                  }
                  const text = {
                    label,
                    hint,
                    maxLength: 4000,
                    disabled: readOnly,
                    value: typeof value === "string" ? value : "",
                    onChange: (next: string) => change(field, next),
                  };
                  return (
                    <UiStack key={field.key} gap={2}>
                      {field.kind === "text" ? (
                        (field.lines ?? 2) > 1 ? (
                          <UiLabeledInput {...text} rows={field.lines ?? 2} />
                        ) : (
                          <UiLabeledInput {...text} />
                        )
                      ) : (
                        <>
                          <strong>{label}</strong>
                          {hint ? <p>{hint}</p> : null}
                          {field.kind === "single" ? (
                            <>
                              <Radios
                                disabled={readOnly}
                                label={label}
                                items={options.map(optionLabel)}
                                values={options}
                                value={selected[0] ?? ""}
                                change={(key) => change(field, [key])}
                              />
                              {selected.length ? (
                                <div>
                                  <UiButton
                                    disabled={readOnly}
                                    variant="quiet"
                                    onClick={() => change(field, [])}
                                  >
                                    {t("clear")}
                                  </UiButton>
                                </div>
                              ) : null}
                            </>
                          ) : (
                            <div role="group" aria-label={label}>
                              <UiStack gap={2}>
                                {options.map((option) => (
                                  <Toggle
                                    key={option}
                                    disabled={readOnly}
                                    label={optionLabel(option)}
                                    checked={selected.includes(option)}
                                    onChange={(checked) =>
                                      change(
                                        field,
                                        checked
                                          ? [...selected, option]
                                          : selected.filter((item) => item !== option),
                                      )
                                    }
                                  />
                                ))}
                              </UiStack>
                            </div>
                          )}
                        </>
                      )}
                      {proposal}
                    </UiStack>
                  );
                })}
              </UiStack>
            </UiSection>
          </UiSheet>
        ))}

        {dirty&&<UiSheet><UiSection>
                <UiLabeledInput
                  label={t("note")}
                  maxLength={500}
                  onChange={setNote}
                  placeholder={t("notePlaceholder")}
                  value={note}
                />


        </UiSection></UiSheet>}
      </UiStack>
    </form>
  </UiReview>;
}
