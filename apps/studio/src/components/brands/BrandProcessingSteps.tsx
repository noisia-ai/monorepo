"use client";

import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { UiTabs } from "../ui/UiTabs";
import { UiTable } from "../ui/UiTable";
import { UiButton } from "../ui/UiButton";
import { UiSection, UiSheet } from "../ui/UiSheet";
import { useLocale, useTranslations } from "next-intl";
import { UiNotice } from "../ui/UiFeedback";
import { UiStack } from "../ui/UiSheet";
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
const panels=["overview","prepare","map","classify","listen","configure","details"] as const;
type Panel=typeof panels[number];

export function BrandProcessingSteps({ overview,preparation,details,brandId, workspaceId, catalogVersion, signalHref, onAccessDenied, onCatalogAvailable, onAssociationsAvailable }: {
  overview?:ReactNode; preparation?:ReactNode; details?:ReactNode;
  brandId: string; workspaceId: string;
  /** The version of the brand's catalog of topics the analysis is asked for. */
  catalogVersion: string; signalHref: string;
  onAccessDenied?: () => void;
  onCatalogAvailable?: (signal: AbortSignal) => Promise<unknown>;
  onAssociationsAvailable?: (receipt: string) => unknown;
}) {
  const t = useTranslations("AdminWorkspace.topics");
  const [panel,setPanel]=useState<Panel>("overview");
  const [opened,setOpened]=useState<Panel[]>([]);
  const show=(id:Panel)=>{setOpened(visited=>visited.includes(id)?visited:[...visited,id]);setPanel(id);};
  const [settingsReady, setSettingsReady] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [denied, setDenied] = useState(false);
  const deny = () => { setDenied(true); onAccessDenied?.(); };
  // The server answered that this person may no longer do this: nothing of it stays on screen.
  if (denied) return <UiNotice tone="error">{t("requestErrors.forbidden")}</UiNotice>;
  const divided=Boolean(overview);
  return <UiStack>
    {divided ? <UiTabs label={t("clock.title")} value={panel} onChange={show}
      items={panels.map(id=>({id,label:t(`clock.tabs.${id}`),panelId:"processing-"+id}))} /> : null}
    <div role={divided?"tabpanel":undefined} id={"processing-"+panel}>
    <UiStack>
    {panel==="overview" ? <><PipelineClock key={workspaceId} workspaceId={workspaceId} open={divided?show:undefined} />
      {overview}</> : null}
    {opened.includes("prepare")?<div hidden={panel!=="prepare"}>{preparation}</div>:null}
    {panel==="details"?details:null}
    <div hidden={divided && panel!=="configure"}>
    <LabelingStudySettings inactive={divided && panel!=="configure"} workspaceId={workspaceId} onAccessDenied={deny}
      onReadyChange={setSettingsReady} onSaved={() => setRefresh(value => value + 1)} />
    </div>
    {!divided || opened.includes("map") ? <div hidden={divided && panel!=="map"}><WorkspaceAnalysisControls brandId={brandId} workspaceId={workspaceId} catalogVersion={catalogVersion} disabled={!settingsReady}
      onCatalogAvailable={onCatalogAvailable} onAssociationsAvailable={onAssociationsAvailable} signalHref={signalHref} /></div> : null}
    {!divided || opened.includes("classify") ? <div hidden={divided && panel!=="classify"}><StudyLabelingControls workspaceId={workspaceId} signalHref={signalHref}
      disabled={!settingsReady} refreshSignal={String(refresh)} onAccessDenied={deny} /></div> : null}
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
  items:number;total:number|null;rate:number|null;remaining:number|null;
  cause:"provider"|"database"|"storage"|"waiting"|null;
};
export function PipelineClock({workspaceId,open}:{workspaceId:string;open?:(panel:Panel)=>void}){
  const [rows,setRows]=useState<Step[]>([]);
  const t=useTranslations("AdminWorkspace.topics.clock");
  const [pause,setPause]=useState<{stage:Step["stage"];code:"policy"|"quote"|"ceiling"|"failed"|"expired"|"changed"|"attempts_exhausted"|"clock_missing"|"provider_balance"|"provider_access"}|null>(null);
  const [pending,setPending]=useState(false);
  const [failed,setFailed]=useState(false);
  const [revision,reload]=useState(0);
  const url=`/api/data-os/signal/${encodeURIComponent(workspaceId)}/topics/timings`;
  async function resume(){
    setPending(true);
    try {
      const response=await fetch(url,{method:"POST",headers:{"X-Noisia-Action":"resume"}});
      setFailed(!response.ok);
      if(response.ok){setPause(null);reload(value=>value+1);}
    } catch {setFailed(true);}
    finally {setPending(false);}
  }
  useEffect(()=>{
    const controller=new AbortController();
    let next:ReturnType<typeof setTimeout>;
    const refresh=async()=>{
      try{
        const response=await fetch(url,
          {cache:"no-store",signal:controller.signal});
        if(!response.ok){
          setRows([]);setPause(null);
          if([401,403,404].includes(response.status))return;
        }else{
          const body=await response.json();
          if(!controller.signal.aborted){setRows(body.steps??[]);setPause(body.pause??null);}
        }
      }catch{if(!controller.signal.aborted)setRows([]);}
      if(!controller.signal.aborted)next=setTimeout(refresh,30000);
    };
    void refresh();
    return ()=>{controller.abort();clearTimeout(next);};
  },[url,revision]);
  return <UiStack>
    {pause?<UiNotice tone="error">
      {t(`pause.${pause.code}`,{stage:t(pause.stage)})}
      {["policy","quote","ceiling","expired","attempts_exhausted"].includes(pause.code) ? <UiButton disabled={pending} onClick={()=>void resume()}>{t("pause.resume")}</UiButton> : null}
      {failed?t("pause.error"):null}
    </UiNotice>:null}
    <ProcessingTimeline rows={rows} open={open} />
  </UiStack>;
}

export function ProcessingTimeline({rows,open}:{rows:Step[];open?:(panel:Panel)=>void}){
  const t=useTranslations("AdminWorkspace.topics.clock");
  const locale=useLocale();
  if(!rows.length)return null;
  const number=new Intl.NumberFormat(locale);
  const time=(s:number)=>new Date(Date.now()+1000*s).toLocaleTimeString(locale,{hour:"2-digit",minute:"2-digit"});
  const path=["import","preparation","vectors","map","classification","listening","study"] as const;
  const action={import:"prepare",preparation:"prepare",vectors:"prepare",map:"map",extension:"classify",classification:"classify",
    listening:"listen",map_review:"listen",study:"details"} as const;
  const current=rows.find(r=>r.status==="running") ?? rows.find(r=>r.status==="queued")
    ?? rows.find(r=>r.status==="stopped") ?? rows[rows.length-1]!;
  const next=current.stage==="extension"?"classification":current.stage==="map_review"?undefined:path[path.indexOf(current.stage)+1];
  return <UiSheet><UiSection title={t("title")}>
    <UiStack>
      <UiNotice tone={current.status==="stopped"?"warning":"info"}>
        {t(current.stage)} · {t(current.status)}
        {current.remaining!=null?" · "+t("end")+" "+time(current.remaining):null}
        {next && current.status!=="stopped"?" · "+t("next",{stage:t(next)}):null}
      </UiNotice>
      {rows.filter(r=>r.status==="stopped").map(row=><UiNotice key={row.stage} tone="error">
        {t(row.provider_stop?`pause.${row.provider_stop}`:"interrupted",{stage:t(row.stage)})}
        {open && !row.provider_stop?<UiButton onClick={()=>open(action[row.stage])}>{t("review",{stage:t(row.stage)})}</UiButton>:null}
      </UiNotice>)}
      <UiTable label={t("title")} columns={[{label:t("stage")},{label:t("state"),summary:true},
        {label:t("progress"),numeric:true},{label:t("rate"),numeric:true},{label:t("end")}]}
        rows={rows.map(row=>({key:row.stage,cells:[t(row.stage),
          row.cause?t(row.status)+" · "+t("late",{cause:t(row.cause)}):t(row.status),
          row.total!=null?number.format(row.items)+" / "+number.format(row.total):number.format(row.items),
          row.rate==null?"—":number.format(row.rate),row.remaining==null?"—":time(row.remaining)]}))}/>
    </UiStack>
  </UiSection></UiSheet>;
}
