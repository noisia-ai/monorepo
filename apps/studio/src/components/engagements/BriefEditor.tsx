"use client";
import {
  UiReview, UiProgress, UiProperty, UiProperties,
  UiSheet,
  UiSection,
  UiStack,
  UiChipRow,
  UiButton,UiIconButton,
  UiLabeledInput,
  UiNotice,
  UiTag,
} from "@/components/ui";
import {ManualBriefApproval} from "./BrandOsProposal";
import {BriefSharePanel} from "./BriefSharing";
import {Actions} from "@/components/ui/primitives/surfaces";
import {briefProgress} from "@/lib/engagements/brief";
import { Toggle, Radios } from "@/components/ui/primitives/inputs";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useMemo, useState } from "react";

import type { BriefAnswers, BriefField, BriefTemplate } from "@/lib/engagements/brief-template-types";

type FieldSource = { by: "human" } | { by: "agent"; quote?: string; run_id?: string; transcript_id?: string; verified?: boolean };

export type ApprovedDocument=Pick<BriefEditorProps,"answers"|"fieldSources"|"revision"|"title">;

export type BriefEditorProps = {
  onApproved?:(document:ApprovedDocument)=>void;
  client?:boolean;
  backToChat?:()=>void;
  related?: React.ReactNode;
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

type Feedback = null | { kind: "saved" | "approved"; revision: number } | { kind: "unchanged" | "conflict" | "invalid" | "invalidCollection" | "error" };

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
 * keeps what they typed. Only one section is edited at a time. It closes after a successful save.
 */
export function BriefEditor(props: BriefEditorProps) {
  const t = useTranslations("Engagements.editor");
  const brief = useTranslations("Briefs");
  const router = useRouter();
  const [saved, setSaved] = useState({ answers: props.answers, title: props.title, revision: props.revision });
  const [answers, setAnswers] = useState<BriefAnswers>(props.answers);
  const [sources, setSources] = useState(props.fieldSources);
  const [savedSources,setSavedSources]=useState(props.fieldSources);
  const [editing,setEditing]=useState<string|null>(null);
  const sectionAction=(key:string,fieldLabel?:string)=>readOnly?null:editing===key
    ? <UiChipRow>
        <UiButton variant="quiet" disabled={!!busy} onClick={cancel}>{t("cancel")}</UiButton>
        <UiButton disabled={!!busy||!title.trim()} onClick={()=>void save()}>{t(busy?"saving":"closeSection")}</UiButton>
      </UiChipRow>
    : <UiIconButton icon="edit" label={t("editSection")+" · "+(fieldLabel??(key==="name"?t("name"):brief(`sections.${key}.title`)))}
        disabled={!!busy||!!editing} onClick={()=>setEditing(key)}/>;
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

  // Leaving a section without saving puts back what was last saved. After a refused save this is the way out;
  // the notice that someone else saved stays, because the page still has to be reloaded.
  function cancel(){
    if(busy)return;
    setAnswers(saved.answers);setSources(savedSources);setTitle(saved.title);setNote("");setEditing(null);
    setFeedback(current=>current?.kind==="conflict"?current:null);
  }

  const pending=props.template.sections.flatMap(section=>section.fields)
    .filter(field=>sources[field.key]?.by==="agent" && answers[field.key]?.length);
  // A proposal with no supporting quote is a person's call, one at a time. Only the verified ones go together.
  const verified=pending.filter(field=>{const source=sources[field.key];return source?.by==="agent" && source.verified!==false;});
  function resolve(fields:BriefField[],discard=false){
    if(busy||editing||readOnly)return;
    const next={...answers},accepted={...sources};
    for(const field of fields){
      accepted[field.key]={by:"human"};
      if(discard)next[field.key]=field.kind==="multi"?[]:"";
    }
    // Keep the proposals available for a retry if the server refuses the revision.
    void save({answers:next,sources:accepted});
  }

  async function save(proposal?:{answers:BriefAnswers;sources:typeof sources}) {
    if (busy || readOnly) return;
    if (!proposal && (!editing||!title.trim()))return;
    if (!dirty && !proposal) { setEditing(null);setNote("");return; }
    setBusy("save");
    setFeedback(null);
    // What is sent is fixed here; the person may keep typing while it travels.
    const sent = { answers:proposal?.answers??answers, sources:proposal?.sources??sources, note, title };
    try {
      const response = await fetch(base, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          expected_revision: saved.revision, expected_title: saved.title, answers: sent.answers, field_sources: sent.sources, note: sent.note, title: sent.title
        })
      });
      if (response.status === 409) { setFeedback({ kind: "conflict" }); return; }
      if (response.status === 422) { setFeedback({ kind: "invalid" }); return; }
      if (!response.ok) throw new Error(String(response.status));
      const { data } = (await response.json()) as { data: { revision: number; title: string } };
      setSavedSources(sent.sources);
      if(proposal){setSources(sent.sources);setAnswers(sent.answers);}
      setEditing(null);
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
      if (action === "approve" && response.status === 422) { setFeedback({ kind: "invalidCollection" }); return; }
      if (!response.ok) throw new Error(String(response.status));
      const { data } = (await response.json()) as {
        data: { approved_revision: number | null; status: BriefEditorProps["status"] };
      };
      setStatus(data.status);
      setApprovedRevision(data.approved_revision);
      if (action === "approve" && data.approved_revision === saved.revision) {
        setFeedback({ kind: "approved", revision: data.approved_revision });
        props.onApproved?.({...saved,fieldSources:savedSources});
      }
      router.refresh();
    } catch {
      setFeedback({ kind: "error" });
    } finally {
      setBusy(null);
    }
  }

  const [sharing,setSharing]=useState(false);
  const progress=briefProgress(props.template,answers);
  const comments=answers.comments?.[0]==="yes";
  const current=approvedRevision===saved.revision && !dirty;
  const summary=<UiSheet><UiSection>
    <UiStack gap={2}>
      <UiChipRow>
        <UiTag tone={current?"positive":"neutral"}>{words(`status.${status==="approved"&&!current?"draft":status}`)} · {words("revision",{revision:saved.revision})}</UiTag>
        {!readOnly&&!editing?<UiChipRow>
        {!props.client&&!busy&&!dirty?<Actions items={[
          ...(props.shareHref?[{label:t("share"),run:()=>setSharing(true)}]:[]),
          {label:t("archive"),danger:true,run:()=>void act("archive")}
         ]}/>:null}
        </UiChipRow>:null}
      </UiChipRow>
      {props.backToChat?<UiButton variant="quiet" disabled={!!editing||!!busy} onClick={props.backToChat}>{words("chat.back")}</UiButton>:null}
      {comments?<UiNotice>{words("chat.warning")}</UiNotice>:null}
      {!readOnly&&!current&&saved.revision>0?<UiButton variant="primary" disabled={!!editing||!!busy||dirty||(comments&&props.client)}
        onClick={()=>void act("approve")}>{words("chat.approve")}</UiButton>:null}
      {!props.client && (["client","internal"] as const).map(side=><UiProgress key={side} {...progress[side]} label={words(`progress.${side}`,progress[side])}/>)}
      {!readOnly && verified.length>1 && <UiButton disabled={!!busy||!!editing}
        onClick={()=>resolve(verified)}>{t("acceptVerified",{n:verified.length})}</UiButton>}
                {feedback || approvedRevision ? (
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
                ? approvedRevision ? t("approvedAt", { revision: approvedRevision }) : ""
                : feedback.kind === "saved" ? t("saved", { revision: feedback.revision })
                : feedback.kind === "approved" ? t("approvedAt", { revision: feedback.revision })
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
  return <UiReview summary={summary} related={
    <ManualBriefApproval.Provider value={!readOnly && current}>{props.related}</ManualBriefApproval.Provider>
  }>
    {sharing && !dirty && !readOnly && props.shareHref && <BriefSharePanel key={saved.revision}
      engagement={props.engagementId} base={saved.revision} href={props.shareHref} close={()=>setSharing(false)}/>}
    <form onSubmit={event=>{event.preventDefault();void save();}}>
      <UiStack gap={4}>
        <UiSheet>
          <UiSection title={t("name")} actions={sectionAction("name")}>
            {readOnly ? <UiNotice>{t("archived")}</UiNotice> : null}
            {editing!=="name"?<strong>{title}</strong>:<UiLabeledInput
              label={t("name")}
              disabled={readOnly||!!busy}
              maxLength={200}
              onChange={(next) => {
                setFeedback(null);
                setTitle(next);
              }}
              required
              value={title}
            />}
          </UiSection>
        {props.template.sections.map((section) => (
            <UiSection key={section.key}
              title={brief(`sections.${section.key}.title`)}
              description={section.intro ? brief(`sections.${section.key}.intro`) : undefined}
              actions={<UiChipRow>{section.internal ? <UiTag>{t("internalBadge")}</UiTag> : null}{editing===section.key||!section.fields.some(f=>answers[f.key]?.length)?sectionAction(section.key):null}</UiChipRow>}
            >
              <UiStack gap={4}>
                {editing!==section.key&&!section.fields.some(f=>answers[f.key]?.length)?<UiProperties><UiProperty empty label={t("emptySection")}>{null}</UiProperty></UiProperties>:null}
                {section.fields.map((field) => {
                  if(!comments && ["top_posts","comments_per_post"].includes(field.key))return null;
                  const source = sources[field.key],
                    value = answers[field.key],
                    label = brief(`fields.${field.key}.label`),
                    hint = field.help ? brief(`fields.${field.key}.help`) : undefined;
                  const selected = Array.isArray(value) ? value : [],
                    options = [...(field.options ?? [])];
                  const optionLabel = (option: string) => brief(`options.${field.key}.${option}`);
                  const proposal=source?.by==="agent"?<UiChipRow>
                    <span>{t("agentProposed")} · {t(source.verified===false?"agentUnverified":source.transcript_id||source.quote?"fromCall":"fromBrief")}</span>
                    {readOnly||editing?null:<>
                      <UiButton variant="quiet" disabled={!!busy} onClick={()=>resolve([field])}>{t("accept")}</UiButton>
                      <UiButton variant="danger" disabled={!!busy} onClick={()=>resolve([field],true)}>{t("discard")}</UiButton>
                    </>}
                  </UiChipRow>:null;
                  if(editing!==section.key || (props.client && ["comments","top_posts","comments_per_post"].includes(field.key))){
                    const show=(v:string)=>options.includes(v)?optionLabel(v):v;
                    const plain=Array.isArray(value)?value.map(show).join(", "):show(value??"");
                    return plain||proposal?<UiProperties key={field.key}><UiProperty label={label} action={sectionAction(section.key,label)}>
                      <UiStack gap={2}><span>{plain || "—"}</span>{proposal}</UiStack>
                    </UiProperty></UiProperties>:null;
                  }
                  const text = {
                    label,
                    hint,
                    maxLength: 4000,
                    disabled: readOnly||!!busy,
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
                                disabled={readOnly||!!busy}
                                label={label}
                                items={options.map(optionLabel)}
                                values={options}
                                value={selected[0] ?? ""}
                                change={(key) => change(field, [key])}
                              />
                              {selected.length && section.key!=="collection" ? (
                                <div>
                                  <UiButton
                                    disabled={readOnly||!!busy}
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
                                    disabled={readOnly||!!busy}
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
        ))}
        </UiSheet>

        {dirty&&!props.client&&<UiSheet><UiSection>
                <UiLabeledInput
                  disabled={!!busy} label={t("note")}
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
