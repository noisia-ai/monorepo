"use client";
import { Toggle, UiSelectField } from "@/components/ui/primitives/inputs";
import { UiButton, UiLinkButton } from "@/components/ui/UiButton";
import {useEffect,useState} from "react";
import {useTranslations} from "next-intl";
import {useMfpResource,useMfpMutation} from "./useMfpResource";
import {MfpEvidence} from "./MfpEvidence";
import {mfpHumanMembershipCorrection} from "@/lib/data-os/mfp-ui-state";
import {mfpErrorKey,type MfpMembershipStatus,type MfpPreview,type MfpRun} from "@/lib/data-os/mfp-ui";
type Concept={concept_key:string;label:string;scope:string;definition:string;inclusion:string[];exclusion:string[];positive_examples:string[];negative_examples:string[];definition_digest:string};
export function MfpMembershipControls({workspaceId,concept,dirty,canEdit,mentionHref,signalHref,onAccessDenied,facetsReceipt}:{workspaceId:string;concept:Concept;dirty:boolean;canEdit:boolean;
  mentionHref:string;signalHref:string;onAccessDenied?:()=>void;facetsReceipt?:string|null}) {
  const t=useTranslations("Mfp");
  const base=`/api/data-os/signal/${encodeURIComponent(workspaceId)}/memberships`;
  const [verdict,setVerdict]=useState("belongs"),[cursor,setCursor]=useState<string|null>(null),[selection,setSelection]=useState<string[]>([]);
  const [previewRun,setPreviewRun]=useState<string|null>(null),[previewDefinition,setPreviewDefinition]=useState<string|null>(null);
  const query=new URLSearchParams({concept_key:concept.concept_key,verdict,limit:"30"});if(cursor)query.set("cursor",cursor);
  const resource=useMfpResource<MfpMembershipStatus>(`${base}?${query}`,"concept-membership-status-v1",onAccessDenied,true,facetsReceipt);
  useEffect(()=>{setSelection([]);},[facetsReceipt]);
  const mutation=useMfpMutation(base,onAccessDenied),preview=useMfpMutation(`${base}/preview`,onAccessDenied);
  const current=resource.data?.concepts.find(item=>item.concept_key===concept.concept_key);
  const disabled=!resource.data?.enabled||!resource.data.provider_available||!resource.data.can_request_processing||mutation.busy||mutation.pending||Boolean(resource.error);
  const active=["queued","running"].includes(resource.data?.latest?.status??"");
  const submit=async(body:Record<string,unknown>,method="POST")=>{const result=await mutation.send(body,method);if(result){setSelection([]);await resource.read();}return result;};
  const previewConcept={concept_key:concept.concept_key,label:concept.label,scope:concept.scope,definition:concept.definition,
    inclusion:concept.inclusion,exclusion:concept.exclusion,positive_examples:concept.positive_examples,negative_examples:concept.negative_examples,definition_digest:concept.definition_digest};
  const finishPreview=(result:Record<string,unknown>,submitted:Record<string,unknown>)=>{
    if(typeof result.run_id==="string"){setPreviewRun(result.run_id);setPreviewDefinition(JSON.stringify(submitted.concept));}
  };
  const startPreview=()=>preview.send({concept:previewConcept},"POST",finishPreview);
  const filter=(next:string)=>{setVerdict(next);setCursor(null);setSelection([]);};
  return <section className="mfp-membership" aria-busy={resource.loading||mutation.busy}>
    <header className="admin-section__head"><div><h3 className="ui-card-title">{t("membership.title")}</h3><p>{t("membership.body")}</p></div>
      <UiButton type="button" disabled={resource.loading} onClick={()=>void resource.read()}>{t("refresh")}</UiButton></header>
    <p className="mfp-notice">{t("experimental")}</p>
    {resource.loading?<p role="status" aria-live="polite">{t("loadingPopulation")}</p>:null}
    {resource.error?<p className="team-msg team-msg--error" role="alert">{t(`errors.${mfpErrorKey(resource.error)}`)}</p>:null}
    {resource.data?<>
      <dl className="admin-summary-strip admin-summary-strip--compact"><div><dt>{t("membership.relevant")}</dt><dd>{resource.data.population.relevant}</dd></div>
        <div><dt>{t("membership.withoutConcept")}</dt><dd>{resource.data.population.without_concept}</dd></div></dl>
      <MfpRunReceipt run={resource.data.latest}/>
      <div className="admin-form-actions">
        <UiButton type="button" disabled={disabled||preview.busy||preview.pending||!concept.label.trim()||!concept.definition.trim()}
          onClick={()=>void startPreview()}>{t("preview")}</UiButton>
        <UiButton variant="primary" type="button" disabled={disabled||dirty||!current||active}
          onClick={()=>void submit({})}>{t("membership.start")}</UiButton>
        {resource.data.latest?.waiting_full_confirmation?<UiButton disabled={mutation.busy||mutation.pending||!resource.data.can_request_processing} type="button"
          onClick={()=>void submit({confirm_run_id:resource.data!.latest!.id,entity_context_digest:resource.data!.entity_context_digest})}>{t("confirmFull")}</UiButton>:null}
      </div>
      {resource.data.latest?.stored_replay_available?<><UiButton type="button"
        disabled={!resource.data.can_request_processing||active||mutation.busy||mutation.pending||Boolean(resource.error)}
        onClick={()=>void submit({action:"replay_stored",run_id:resource.data!.latest!.id})}>{t("membership.replayStored")}</UiButton>
        <p className="admin-drawer-form__hint">{t("membership.replayStoredHelp")}</p></>:null}
      <p className="admin-drawer-form__hint">{t("estimateNotice")}</p>
      {dirty?<p role="status">{t("saveBeforeFull")}</p>:null}
      {current?<div className="mfp-signal-selection"><Toggle checked={current.selected}
        disabled={!resource.data.can_edit_topics||!canEdit||dirty||mutation.busy||mutation.pending}
        onChange={checked=>void submit({selection:{concept_key:concept.concept_key,selected:checked,expected_selection_revision:current.selection_revision},idempotency_key:crypto.randomUUID()},"PATCH")} label={t("selectSignal")} />
        <UiLinkButton variant="quiet" href={signalHref}>{t("openSignal")}</UiLinkButton></div>:null}
      <h4 className="ui-card-title">{t("exceptions.title")}</h4><p>{t("exceptions.body")}</p>
      <div className="mfp-filters"><UiSelectField label={t("filter")} value={verdict} onChange={nextValue=>filter(nextValue)}
          options={["belongs","not_belongs",...(resource.data.route==="hybrid_h1"?["review_required"]:[]),"insufficient","refused","error","pending"].map(value=>({value,label:t(`verdicts.${value}`)}))} />
        <UiButton type="button" onClick={()=>filter(resource.data?.route==="hybrid_h1"?"review_required":"insufficient")}>{t(resource.data.route==="hybrid_h1"?"exceptions.reviewHybrid":"exceptions.review")}</UiButton>
        <span>{t("count",{count:resource.data.counts.find(c=>c.verdict===verdict)?.count??0})}</span></div>
      {resource.data.items.length?<Toggle checked={selection.length===resource.data.items.length}
        disabled={!resource.data.can_edit_topics||mutation.busy} onChange={checked=>setSelection(checked?resource.data!.items.map(i=>i.root_id):[])} label={t("selectPage")} />:null}
      {selection.length?<div className="admin-form-actions"><span>{t("correctSelected",{count:selection.length})}</span>
        {(["belongs","not_belongs"] as const).map(decision=><UiButton type="button" key={decision}
          disabled={mutation.busy||mutation.pending||!resource.data?.can_edit_topics} onClick={()=>void submit(mfpHumanMembershipCorrection(selection,concept.concept_key,decision),"PATCH")}>{t(decision==="belongs"?"exceptions.accept":"exceptions.reject")}</UiButton>)}</div>:null}
      <div>{resource.data.items.map(item=><div key={`${item.root_id}:${item.concept_key}`}>
        <Toggle checked={selection.includes(item.root_id)} disabled={!resource.data?.can_edit_topics||mutation.busy}
          onChange={checked=>setSelection(old=>checked?[...old,item.root_id]:old.filter(id=>id!==item.root_id))} label={t("selectMention")} />
        <MfpEvidence item={item} mentionHref={`${mentionHref}#mention-${item.root_id}`}/></div>)}</div>
      {!resource.data.items.length?<p>{t("empty")}</p>:null}
      <div className="admin-form-actions">{cursor?<UiButton type="button" onClick={()=>{setCursor(null);setSelection([]);}}>{t("firstPage")}</UiButton>:null}
        {resource.data.next_cursor?<UiButton type="button" disabled={resource.loading} onClick={()=>{setCursor(resource.data!.next_cursor);setSelection([]);}}>{t("nextPage")}</UiButton>:null}</div>
    </>:null}
    {mutation.error||preview.error?<p className="team-msg team-msg--error" role="alert">{t(`errors.${mfpErrorKey(mutation.error??preview.error??"")}`)}</p>:null}
    {mutation.pending?<UiButton type="button" disabled={mutation.busy} onClick={async()=>{if(await mutation.send())await resource.read();}}>{t("retrySame")}</UiButton>:null}
    {preview.pending?<UiButton type="button" disabled={preview.busy} onClick={()=>void preview.send(undefined,"POST",finishPreview)}>{t("retrySame")}</UiButton>:null}
    {previewRun?<><p>{t("previewNotice")}</p>{previewDefinition!==JSON.stringify(previewConcept)?<p role="status">{t("previewChanged")}</p>:null}
      <MfpPreviewResults key={previewRun} endpoint={`${base}/preview?run_id=${encodeURIComponent(previewRun)}`} mentionHref={mentionHref} onAccessDenied={onAccessDenied}/></>:null}
  </section>;
}
export function MfpRunReceipt({run}:{run:MfpRun|null}) {
  const t=useTranslations("Mfp");if(!run)return null;
  return <><p role="status">{t(`runStates.${run.status}`)}</p>
    {run.error_code?<p role="alert">{t(`errors.${mfpErrorKey(run.error_code)}`)}</p>:null}</>;
}
function MfpPreviewResults({endpoint,mentionHref,onAccessDenied}:{endpoint:string;mentionHref:string;onAccessDenied?:()=>void}) {
  const t=useTranslations("Mfp");const preview=useMfpResource<MfpPreview>(endpoint,"concept-membership-preview-v1",onAccessDenied,true);
  return <section className="mfp-preview"><h4 className="ui-card-title">{t("previewResults",{count:preview.data?.sample_size??30})}</h4><MfpRunReceipt run={preview.data?.run??null}/>
    {preview.error?<p role="alert">{t(`errors.${mfpErrorKey(preview.error)}`)}</p>:null}
    {preview.data?.items.map(item=><MfpEvidence key={`${item.root_id}:${item.concept_key}`} item={item} mentionHref={`${mentionHref}#mention-${item.root_id}`}/>)}
    <UiButton type="button" disabled={preview.loading} onClick={()=>void preview.read()}>{t("refresh")}</UiButton></section>;
}
