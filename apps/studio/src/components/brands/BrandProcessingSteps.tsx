"use client";

import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import {UiSkeleton} from "../ui/UiEmpty";
import { useDesktopWidth } from "../ui/useUiIndexSelection";
import { UiSelectField } from "../ui/primitives/inputs";
import { WorkspaceCorpusReadinessPanel } from "../admin/WorkspaceCorpusReadinessPanel";
import { UiTabs } from "../ui/UiTabs";
import { UiHelp } from "../ui/primitives/surfaces";
import { UiTable } from "../ui/UiTable";
import { UiButton } from "../ui/UiButton";
import { UiSection, UiSheet } from "../ui/UiSheet";
import { useLocale, useTranslations } from "next-intl";
import { UiNotice } from "../ui/UiFeedback";
import { UiStack, UiSplit } from "../ui/UiSheet";
import { LabelingStudySettings } from "./LabelingStudySettings";
import { ListeningCycle } from "./ListeningCycle";
import { ListeningQuestions } from "./ListeningQuestions";
import { StudyLabelingControls } from "./StudyLabelingControls";
import { WorkspaceAnalysisControls } from "./WorkspaceAnalysisControls";

/**
 * What turns a brand's mentions into its topics, in the order it is done: what the study is about, the analysis that
 * finds the conversations, their classification (start it, add a load, classify what is new, continue after a pause),
 * the listening questions, and the loop that reviews the map.
 *
 * It is for the team. Whoever mounts it decides that on the server, from what the person may do; the page it is on
 * says nothing about it. Each step is the component the product already had: this only puts them one after another.
 */
const panels=["overview","prepare","map","listen","configure"] as const;
type Panel=typeof panels[number];

export function BrandProcessingSteps({ overview,details,brandId, workspaceId, catalogVersion, signalHref, onAccessDenied, onCatalogAvailable, onAssociationsAvailable }: {
  overview?:boolean; details?:ReactNode;
  brandId: string; workspaceId: string;
  /** The version of the brand's catalog of topics the analysis is asked for. */
  catalogVersion: string; signalHref: string;
  onAccessDenied?: () => void;
  onCatalogAvailable?: (signal: AbortSignal) => Promise<unknown>;
  onAssociationsAvailable?: (receipt: string) => unknown;
}) {
  const t = useTranslations("AdminWorkspace.topics");
  const desktop=useDesktopWidth();
  const [panel,setPanel]=useState<Panel>("overview");
  const [opened,setOpened]=useState<Panel[]>([]);
  const show=(id:Panel)=>{setOpened(visited=>visited.includes(id)?visited:[...visited,id]);setPanel(id);};
  const [settingsReady, setSettingsReady] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [denied, setDenied] = useState(false);
  const {rows,pause,resume,pending,failed}=usePipelineSteps(workspaceId,denied);
  const classification=rows.find(row=>row.stage==="classification")?.status;
  const deny = () => { setDenied(true); onAccessDenied?.(); };
  // The server answered that this person may no longer do this: nothing of it stays on screen.
  if (denied) return <UiNotice tone="error">{t("requestErrors.forbidden")}</UiNotice>;
  const divided=Boolean(overview);
  return <UiStack>
    {divided ? desktop===null?<UiSkeleton lines={1}/> : desktop ? <UiTabs label={t("clock.sections")} value={panel} onChange={show}
      items={panels.map(id=>({id,label:t(`clock.tabs.${id}`),panelId:"processing-"+id}))} />
      : <UiSelectField label={t("clock.sections")} value={panel} onChange={id=>show(id as Panel)}
        options={panels.map(value=>({value,label:t(`clock.tabs.${value}`)}))}/> : null}
    {divided && desktop ? panels.filter(id=>id!==panel).map(id=>
      <div key={id} role="tabpanel" hidden id={"processing-"+id} aria-label={t(`clock.tabs.${id}`)}/>) : null}
    <div role={divided && desktop?"tabpanel":undefined} aria-label={divided && desktop?t(`clock.tabs.${panel}`):undefined} id={"processing-"+panel}>
    <UiStack>
    <div hidden={panel!=="overview"}>
    {pause && panel==="overview"?<UiNotice tone="error">
      {t(`clock.pause.${pause.code}`,{stage:t(`clock.${pause.stage}`)})}
      {["policy","quote","ceiling","expired","attempts_exhausted"].includes(pause.code)
        ? <UiButton disabled={pending} onClick={()=>void resume()}>{t("clock.pause.resume")}</UiButton>:null}
      {failed?t("clock.pause.error"):null}
    </UiNotice>:null}
    <ProcessingTimeline
      rows={rows}
      open={divided && panel==="overview"?show:undefined} /></div>
    {divided ? <div hidden={panel!=="overview" && panel!=="prepare"}>
      <WorkspaceCorpusReadinessPanel singleRefresh initial={null} workspaceId={workspaceId} showProcessingControls={panel==="prepare"} />
    </div> : null}
    {panel==="configure"?details:null}
    <div hidden={divided && panel!=="configure"}>
    <LabelingStudySettings inactive={divided && panel!=="configure"} workspaceId={workspaceId} onAccessDenied={deny}
      onReadyChange={setSettingsReady} onSaved={() => setRefresh(value => value + 1)} />
    </div>
    {!divided || opened.includes("map") ? <div hidden={divided && panel!=="map"}><WorkspaceAnalysisControls brandId={brandId} workspaceId={workspaceId} catalogVersion={catalogVersion} disabled={!settingsReady}
      onCatalogAvailable={onCatalogAvailable} onAssociationsAvailable={onAssociationsAvailable} signalHref={signalHref} /></div> : null}
    {!divided || opened.includes("map") ? <div hidden={divided && panel!=="map"}><StudyLabelingControls workspaceId={workspaceId} signalHref={signalHref}
      clockActive={classification==="queued" || classification==="running"}
      disabled={!settingsReady} refreshSignal={refresh+":"+(classification??"")} onAccessDenied={deny} /></div> : null}
    {(!divided || opened.includes("configure") || opened.includes("listen")) ? <div hidden={divided && panel!=="configure" && panel!=="listen"}>
      <ListeningQuestions mode={!divided?"all":panel==="listen"?"run":"edit"} refreshSignal={String(refresh)} workspaceId={workspaceId} onAccessDenied={deny} />
    </div> : null}
    {!divided || panel==="listen" ? <ListeningCycle workspaceId={workspaceId} onAccessDenied={deny} /> : null}
    </UiStack>
    </div>
  </UiStack>;
}

type Step = {
  stage:"import"|"preparation"|"vectors"|"map"|"extension"|"classification"|"listening"|"map_review"|"study";
  provider_stop?:"provider_balance"|"provider_access"|null;
  status:"queued"|"running"|"completed"|"stopped";
  items:number|null;trial?:"testing"|"passed"|"failed"|null;total:number|null;rate:number|null;remaining:number|null;
  cause:"provider"|"database"|"storage"|"waiting"|null;
};
type Pause={stage:Step["stage"];code:"policy"|"quote"|"ceiling"|"failed"|"expired"|"changed"|"attempts_exhausted"|"clock_missing"|"provider_balance"|"provider_access"};
function usePipelineSteps(workspaceId:string,denied:boolean){
  const url=`/api/data-os/signal/${encodeURIComponent(workspaceId)}/topics/timings`;
  const [snapshot,setSnapshot]=useState<{workspaceId:string;rows:Step[];pause:Pause|null}>();
  const [action,setAction]=useState<{workspaceId:string;pending:boolean;failed:boolean}>();
  const [revision,reload]=useState(0);
  const here=snapshot?.workspaceId===workspaceId && !denied?snapshot:undefined;
  const pending=action?.workspaceId===workspaceId && action.pending;
  async function resume(){
    if(!here?.pause || pending)return;
    setAction({workspaceId,pending:true,failed:false});
    try{
      const response=await fetch(url,{method:"POST",headers:{"X-Noisia-Action":"resume"}});
      setAction({workspaceId,pending:false,failed:!response.ok});
    }catch{setAction({workspaceId,pending:false,failed:true});}
    finally{reload(value=>value+1);}
  }
  useEffect(()=>{
    if(denied)return;
    const controller=new AbortController();
    let next:ReturnType<typeof setTimeout>;
    const refresh=async()=>{
      try{
        const response=await fetch(url,{cache:"no-store",signal:controller.signal});
        if(controller.signal.aborted)return;
        if(!response.ok){
          setSnapshot(undefined);
          if([401,403,404].includes(response.status))return;
        }else{
          const body=await response.json();
          if(!controller.signal.aborted)setSnapshot({workspaceId,rows:body.steps??[],pause:body.pause??null});
        }
      }catch{if(!controller.signal.aborted)setSnapshot(undefined);}
      if(!controller.signal.aborted)next=setTimeout(refresh,30000);
    };
    void refresh();
    return ()=>{controller.abort();clearTimeout(next);};
  },[workspaceId,url,denied,revision]);
  return {rows:here?.rows??[],pause:here?.pause,resume,pending,failed:action?.workspaceId===workspaceId && action.failed};
}

export function ProcessingTimeline({rows,open}:{rows:Step[];open?:(panel:Panel)=>void}){
  const t=useTranslations("AdminWorkspace.topics.clock");
  const locale=useLocale();
  if(!rows.length)return null;
  const number=new Intl.NumberFormat(locale);
  const time=(s:number)=>new Date(Date.now()+1000*s).toLocaleTimeString(locale,{hour:"2-digit",minute:"2-digit"});
  const path=["import","preparation","vectors","map","classification","listening","study"] as const;
  const action={import:"prepare",preparation:"prepare",vectors:"prepare",map:"map",extension:"map",classification:"map",
    listening:"listen",map_review:"listen",study:"configure"} as const;
  const current=rows.find(r=>r.provider_stop) ?? rows.find(r=>r.status==="stopped") ?? rows.find(r=>r.status==="running")
    ?? rows.find(r=>r.status==="queued") ?? rows[rows.length-1]!;
  const next=current.stage==="extension"?"classification":current.stage==="map_review"?undefined:path[path.indexOf(current.stage)+1];
  const stopped=current.status==="stopped";
  const target=current.status==="completed" && next?next:current.stage;
  const trial=rows.find(r=>r.stage==="classification")?.trial;
  const progress=(row:Step)=>{
    if(row.items==null || (row.status==="stopped" && (row.total==null || row.items>=row.total)))return "—";
    return number.format(row.items)+(row.total!=null?" / "+number.format(row.total):"");
  };
  return <UiSheet><UiSection title={t("title")} actions={<UiHelp content={{title:t("rate"),body:t("rateHelp")}}/>}>
    <UiSplit shown="both" asideFirst aside={
      <UiStack>
      <UiNotice tone={stopped?"error":"info"}>
        {stopped?t(current.provider_stop?`pause.${current.provider_stop}`:"interrupted",{stage:t(current.stage)}):t(current.stage)+" · "+t(current.status)}
        {current.status==="running" && current.remaining!=null?" · "+t("end")+" "+time(current.remaining):null}
        {open && !current.provider_stop ? <UiButton variant="primary" onClick={()=>open(action[target])}>
          {t(stopped?"review":current.status==="completed" && next?"next":"open",{stage:t(target)})}
        </UiButton> : null}
      </UiNotice>
      {trial?<UiNotice>{t(`trial.${trial}`)}</UiNotice>:null}
      </UiStack>
    } main={
      <UiTable label={t("title")} columns={[{label:t("stage")},{label:t("state"),summary:true},
        {label:t("progress"),numeric:true},{label:t("rate"),numeric:true},{label:t("end")}]}
        rows={rows.map(row=>({key:row.stage,cells:[t(row.stage),
          row.cause && row.status==="running"?t(row.status)+" · "+t(`delay.${row.cause}`):t(row.status),
          progress(row),row.status!=="running" || row.rate==null?"—":number.format(row.rate),
          row.status!=="running" || row.remaining==null?"—":time(row.remaining)]}))}/>
    } />
  </UiSection></UiSheet>;
}
