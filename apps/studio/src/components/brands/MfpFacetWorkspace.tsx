"use client";
import { Toggle, UiSelectField } from "@/components/ui/primitives/inputs";
import { UiButton, UiLinkButton } from "@/components/ui/UiButton";
import { UiChipRow } from "@/components/ui/UiTag";
import { UiLabeledInput } from "@/components/ui/UiField";
import {useEffect,useRef,useState} from "react";
import {useLocale,useTranslations} from "next-intl";
import type {MentionFacetsV1} from "@noisia/query-engine";
import {ClientCorpusPreparationStep} from "./ClientCorpusPreparationStep";
import {useMfpMutation,useMfpResource} from "./useMfpResource";
import {mfpErrorKey,mfpSafeUrl,type MfpFacetPage,type MfpFacetStatus} from "@/lib/data-os/mfp-ui";
import {mfpContextRecovery,mfpSelectionTransition,type MfpQuerySelection} from "@/lib/data-os/mfp-ui-state";
import {mfpFacetTerminalReceipt,type MfpFacetRunObservation} from "@/lib/data-os/mfp-facet-receipt";
const dimensions=["relevance","entities","salience","voice","act","spam_or_bot","language","asunto","status"];
const voices=["individual","media","brand_official","retail_promo","creator","institution","unknown"];
const acts=["experience","question_help","complaint","praise","opinion","news","promotion","other"];
const correctable=["entities","voice","act","spam_or_bot","language","asunto"];

export function MfpFacetWorkspace({workspaceId,dataHref,signalHref,onAccessDenied,onFacetsChanged}:{workspaceId:string;dataHref:string;signalHref:string;onAccessDenied?:()=>void;onFacetsChanged?:(receipt:string)=>void}) {
  const t=useTranslations("Mfp"),locale=useLocale();
  const base=`/api/data-os/signal/${encodeURIComponent(workspaceId)}/facets`;
  const [rootId,setRootId]=useState<string|null>(null);
  const [dimension,setDimension]=useState("relevance"),[value,setValue]=useState(""),[cursor,setCursor]=useState<string|null>(null);
  const [querySelection,setQuerySelection]=useState<MfpQuerySelection>({query:"",ids:[]}),[editDimension,setEditDimension]=useState("voice"),[editValue,setEditValue]=useState("individual");
  const [entities,setEntities]=useState<Array<{entity_id:string;kind:"primary_brand"|"competitor"|"category";salience:"main"|"secondary"}>>([]);
  const [reason,setReason]=useState("off_topic"),[saved,setSaved]=useState(false);
  const [facetReceipt,setFacetReceipt]=useState<string|null>(null);
  const previousRun=useRef<MfpFacetRunObservation|null>(null),onChanged=useRef(onFacetsChanged);onChanged.current=onFacetsChanged;
  const filter=new URLSearchParams({view:"mentions",limit:"30"});if(value){filter.set("dimension",dimension);filter.set("value",value);}if(cursor)filter.set("cursor",cursor);if(rootId)filter.set("root_id",rootId);
  const browserEndpoint=`${base}?${filter}`;
  const visibleSelection=mfpSelectionTransition(querySelection,browserEndpoint);
  if(querySelection.query!==browserEndpoint)setQuerySelection(visibleSelection);
  const selection=visibleSelection.ids;
  const setSelection=(next:string[]|((old:string[])=>string[]))=>setQuerySelection(old=>{
    const current=mfpSelectionTransition(old,browserEndpoint);
    return mfpSelectionTransition(current,browserEndpoint,typeof next==="function"?next(current.ids):next);
  });
  const status=useMfpResource<MfpFacetStatus>(`${base}?view=labeling`,"mention-facets-status-v1",onAccessDenied,true);
  const browser=useMfpResource<MfpFacetPage>(browserEndpoint,"mention-facets-browser-v1",onAccessDenied,false,facetReceipt);
  const mutation=useMfpMutation(base,onAccessDenied);
  const observedRun=status.data?.latest;
  useEffect(()=>{
    const run=observedRun;
    const next=run?{workspace_id:workspaceId,id:run.id,status:run.status}:null;
    const receipt=mfpFacetTerminalReceipt(previousRun.current,next);previousRun.current=next;
    if(!receipt)return;
    setQuerySelection(current=>({...mfpSelectionTransition(current,browserEndpoint),ids:[]}));
    setFacetReceipt(receipt);onChanged.current?.(receipt);
  },[workspaceId,observedRun,browserEndpoint]);
  useEffect(()=>{const navigate=()=>{const id=window.location.hash.replace(/^#mention-/,"");
    if(/^[a-f0-9-]{36}$/i.test(id)){setRootId(id);setValue("");setCursor(null);}};navigate();window.addEventListener("hashchange",navigate);
    return()=>window.removeEventListener("hashchange",navigate);},[]);
  useEffect(()=>{if(rootId&&browser.data?.items.some(item=>item.root_id===rootId))document.getElementById(`mention-${rootId}`)?.scrollIntoView({block:"center"});},[rootId,browser.data]);
  useEffect(()=>{setSaved(false);},[browserEndpoint]);
  const refresh=async()=>{await Promise.all([status.read(),browser.read()]);};
  const start=async(full=false)=>{if(await mutation.send({full_recalculation:full})){await refresh();}};
  const chooseDimension=(next:string)=>{setEditDimension(next);setEditValue(next==="voice"?"individual":next==="act"?"experience":next==="spam_or_bot"?"false":next==="language"?"es":"");};
  const beginEdit=(item:MfpFacetPage["items"][number])=>{setSelection([item.root_id]);setEntities(item.facets?.entities.value??[]);setReason(item.facets?.unrelated_reason??"off_topic");
    if(editDimension!=="entities") {
      const dimension=item.facets?.[editDimension as "voice"|"act"|"spam_or_bot"|"language"|"asunto"];
      if(dimension&&!dimension.abstained)setEditValue(String(dimension.value??""));
    }
  };
  const save=async()=>{
    const resolved=editDimension==="entities"?entities:editDimension==="spam_or_bot"?editValue==="true":editValue.trim();
    const overrides=selection.flatMap(root_id=>[
      {root_id,dimension:editDimension,value:{value:resolved,confidence:"high",abstained:false}},
      ...(editDimension==="entities"&&!entities.length?[{root_id,dimension:"unrelated_reason",value:reason}]:[])]);
    if(await mutation.send({overrides},"PATCH")){setSelection([]);setSaved(true);
      onChanged.current?.(`${workspaceId}:human:${crypto.randomUUID()}`);await refresh();}
  };
  const label=(dim:string,v:string)=>dim==="entities"?browser.data?.entities.find(e=>e.entity_id===v)?.name??(v==="abstained"?t("values.abstained"):v)
    :["language","asunto"].includes(dim)&&v!=="abstained"?v:t(`values.${v}`);
  const count=status.data?.counts.reduce((sum,row)=>sum+row.count,0)??0;
  const done=status.data?.counts.filter(row=>!["pending","error"].includes(row.status)).reduce((sum,row)=>sum+row.count,0)??0;
  const active=["queued","running"].includes(status.data?.latest?.status??"");
  const recovery=mfpContextRecovery(status.data?.latest);
  const canRequest=Boolean(status.data?.enabled&&status.data.provider_available&&browser.data?.can_request_processing&&!status.error&&!mutation.busy&&!mutation.pending);
  const canStart=canRequest&&!active;
  return <section className="admin-section mfp-workspace" id="mention-facets" aria-busy={status.loading||browser.loading}>
    <div className="admin-section__head"><div><h3 className="ui-card-title">{t("journey.title")}</h3><p>{t("journey.body")}</p></div>
      <UiButton type="button" onClick={()=>void refresh()} disabled={status.loading||browser.loading}>{t("refresh")}</UiButton></div>
    <div className="admin-section__body">
      <ol className="client-processing-journey__steps mfp-journey">
        <li><span className="client-processing-journey__number">1</span><UiLinkButton variant="quiet" href={dataHref}>{t("journey.import")}</UiLinkButton></li>
        <ClientCorpusPreparationStep workspaceId={workspaceId} index={1} onAccessDenied={onAccessDenied}/>
        <li><span className="client-processing-journey__number">3</span><strong>{t("journey.facets")}</strong><span>{t("progress",{done,total:count})}</span></li>
        <li><span className="client-processing-journey__number">4</span><UiLinkButton variant="quiet" href="#mfp-discovery">{t("journey.discover")}</UiLinkButton></li>
        <li><span className="client-processing-journey__number">5</span><UiLinkButton variant="quiet" href="#defined-interests">{t("journey.membership")}</UiLinkButton></li>
        <li><span className="client-processing-journey__number">6</span><UiLinkButton variant="quiet" href={signalHref}>{t("journey.signal")}</UiLinkButton></li>
      </ol>
    {status.loading||browser.loading?<p role="status" aria-live="polite">{t("loadingPopulation")}</p>:null}
      {status.error||browser.error?<p role="alert" className="team-msg team-msg--error">{t(`errors.${mfpErrorKey(status.error??browser.error??"")}`)}</p>:null}
      {browser.data?.labeler_status!=="approved"?<p className="mfp-notice" role="status">{t("experimental")}</p>:null}
      {status.data?<>
        <progress aria-label={t("journey.facets")} max={Math.max(1,count)} value={done}/>
        {status.data.stale_count>0?<p role="status">{t("staleCount",{count:status.data.stale_count})}</p>:null}
        {status.data.latest?<p role="status">{t(`runStates.${status.data.latest.status}`)}</p>:null}
        {status.data.latest?.error_code?<p role="alert">{t(`errors.${mfpErrorKey(status.data.latest.error_code)}`)}</p>:null}
        <div className="admin-form-actions">
          <UiButton variant="primary" disabled={!canStart} onClick={()=>void start()} type="button">{t("facets.start")}</UiButton>
          <UiButton disabled={!canStart} onClick={()=>void start(true)} type="button">{t("facets.recalculate")}</UiButton>
          {recovery?<UiButton disabled={!canRequest} type="button"
            onClick={async()=>{if(await mutation.send(recovery))await refresh();}}>{t("recoverContext")}</UiButton>:null}
          {status.data.latest?.waiting_full_confirmation?<UiButton disabled={mutation.busy||mutation.pending||!browser.data?.can_request_processing}
            onClick={async()=>{if(await mutation.send({confirm_run_id:status.data!.latest!.id,entity_context_digest:status.data!.entity_context_digest}))await refresh();}} type="button">{t("confirmFull")}</UiButton>:null}
        </div><p className="admin-drawer-form__hint">{t("estimateNotice")}</p>
      </>:null}
      {!status.data?.provider_available?<p>{t("errors.provider")}</p>:null}
      <h3 className="ui-card-title">{t("facets.title")}</h3>
      {rootId?<UiButton type="button" onClick={()=>{setRootId(null);window.history.replaceState(null,"",window.location.pathname+window.location.search);}}>{t("showAllMentions")}</UiButton>:null}
      <div className="mfp-filters"><UiSelectField label={t("dimension")} value={dimension} onChange={nextValue=>{setDimension(nextValue);setValue("");setCursor(null);}}
          options={dimensions.map(value=>({value,label:t(`dimensions.${value}`)}))} />
        <UiSelectField label={t("filter")} value={value} onChange={nextValue=>{setValue(nextValue);setCursor(null);}}
          options={[{value:"",label:t("all")},...(browser.data?.distributions.filter(d=>d.dimension===dimension).map(d=>({value:d.value,label:`${label(dimension,d.value)} (${d.count})`}))??[])]} />
        <UiButton onClick={()=>{setDimension("status");setValue("abstained");setCursor(null);}} type="button">{t("facets.exceptions")}</UiButton>
      </div>
      <UiChipRow>{browser.data?.distributions.filter(d=>d.dimension===dimension).map(d=><UiButton type="button" key={d.value}
        aria-pressed={value===d.value} onClick={()=>{setValue(value===d.value?"":d.value);setCursor(null);}}>{label(dimension,d.value)} <strong>{d.count.toLocaleString(locale)}</strong></UiButton>)}</UiChipRow>
      {browser.data?.items.length?<Toggle checked={selection.length===browser.data.items.length}
        disabled={!browser.data.can_edit||mutation.busy} onChange={checked=>setSelection(checked?browser.data!.items.map(i=>i.root_id):[])} label={t("selectPage")} />:null}
      <div className="mfp-mentions">{browser.data?.items.map(item=><article key={item.root_id} id={`mention-${item.root_id}`} className="mfp-evidence">
        <Toggle checked={selection.includes(item.root_id)} disabled={!browser.data?.can_edit||mutation.busy}
          onChange={checked=>setSelection(old=>checked?[...old,item.root_id]:old.filter(id=>id!==item.root_id))} label={<strong>{item.title??item.platform??t("mention")}</strong>} />
        <div className="mfp-evidence__meta"><span>{t(`values.${item.status}`)}</span><span>{t(`values.${item.relevance}`)}</span>
          {item.human_dimensions.length?<span>{t("sources.human")}</span>:null}</div>
        <p className="mfp-evidence__text">{item.text}</p>
        <dl className="mfp-facet-values">{correctable.map(dim=><div key={dim}><dt>{t(`dimensions.${dim}`)}</dt>
          <dd>{facetLabel(item.facets,dim,label)}{item.forced_abstentions?.includes(dim)?` — ${t("forcedAbstention")}`:null}</dd></div>)}</dl>
        {item.requires_context_review?<p role="status">{t("contextReview")}</p>:null}
        {item.pending_context_review?<p role="status">{t("pendingContextReview")}</p>:null}
        <div className="admin-form-actions"><UiButton type="button" disabled={!browser.data?.can_edit||mutation.busy}
          onClick={()=>beginEdit(item)}>{t("correct")}</UiButton>
          {mfpSafeUrl(item.url)?<UiLinkButton external href={mfpSafeUrl(item.url)!}>{t("openOriginal")}</UiLinkButton>:null}</div>
      </article>)}</div>
      {browser.data&&!browser.data.items.length?<p>{t("empty")}</p>:null}
      {selection.length>0?<fieldset className="mfp-correction" disabled={mutation.busy||mutation.pending}>
        <legend>{t("correctSelected",{count:selection.length})}</legend>
        <UiSelectField label={t("dimension")} value={editDimension} onChange={nextValue=>chooseDimension(nextValue)}
          options={correctable.map(value=>({value,label:t(`dimensions.${value}`)}))} />
        {editDimension==="entities"?<>
          {browser.data?.entities.map(entity=><div className="mfp-entity" key={entity.entity_id}><Toggle checked={entities.some(e=>e.entity_id===entity.entity_id)}
            onChange={checked=>setEntities(old=>checked?[...old,{entity_id:entity.entity_id,kind:entity.kind,salience:"main"}]:old.filter(e=>e.entity_id!==entity.entity_id))} label={entity.name} />
            {entities.some(e=>e.entity_id===entity.entity_id)?<UiSelectField label={t("dimensions.salience")} value={entities.find(e=>e.entity_id===entity.entity_id)!.salience}
              onChange={nextValue=>setEntities(old=>old.map(e=>e.entity_id===entity.entity_id?{...e,salience:nextValue as "main"|"secondary"}:e))}
          options={["main","secondary"].map(value=>({value,label:t(`values.${value}`)}))} />:null}</div>)}
          {!entities.length?<UiSelectField label={t("unrelatedReason")} value={reason} onChange={nextValue=>setReason(nextValue)}
          options={["off_topic","homonym"].map(value=>({value,label:t(`values.${value}`)}))} />:null}
        </>:editDimension==="voice"||editDimension==="act"||editDimension==="spam_or_bot"?<UiSelectField label={t("value")} value={editValue} onChange={nextValue=>setEditValue(nextValue)}
          options={(editDimension==="voice"?voices:editDimension==="act"?acts:["false","true"]).map(value=>({value,label:label(editDimension,value)}))} />
          :<UiLabeledInput label={t("value")} value={editValue} maxLength={editDimension==="language"?2:200} onChange={nextValue=>setEditValue(nextValue)} />}
        <p>{t("humanNotice")}</p><UiButton variant="primary" type="button" disabled={!editValue.trim()&&editDimension!=="entities"} onClick={()=>void save()}>{t("saveCorrections")}</UiButton>
      </fieldset>:null}
      {saved?<p role="status">{t("saved")}</p>:null}
      {mutation.error?<p className="team-msg team-msg--error" role="alert">{t(`errors.${mfpErrorKey(mutation.error)}`)}</p>:null}
      {mutation.pending?<UiButton disabled={mutation.busy} type="button" onClick={async()=>{if(await mutation.send())await refresh();}}>{t("retrySame")}</UiButton>:null}
      <div className="admin-form-actions">{cursor?<UiButton type="button" onClick={()=>setCursor(null)}>{t("firstPage")}</UiButton>:null}
        {browser.data?.next_cursor?<UiButton type="button" disabled={browser.loading} onClick={()=>setCursor(browser.data!.next_cursor)}>{t("nextPage")}</UiButton>:null}</div>
    </div>
  </section>;
}
function facetLabel(facets:MentionFacetsV1|null,dimension:string,label:(dimension:string,value:string)=>string) {
  if(!facets)return label(dimension,"abstained");
  if(dimension==="entities")return facets.entities.abstained?label(dimension,"abstained"):facets.entities.value.map(e=>`${label("entities",e.entity_id)} (${label("salience",e.salience)})`).join(", ")||"—";
  const item=facets[dimension as "voice"|"act"|"spam_or_bot"|"language"|"asunto"];
  return item.abstained?label(dimension,"abstained"):label(dimension,String(item.value??"—"));
}
