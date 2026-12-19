"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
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
export function BrandProcessingSteps({ brandId, workspaceId, catalogVersion, signalHref, onAccessDenied, onCatalogAvailable, onAssociationsAvailable }: {
  brandId: string; workspaceId: string;
  /** The version of the brand's catalog of topics the analysis is asked for. */
  catalogVersion: string; signalHref: string;
  onAccessDenied?: () => void;
  onCatalogAvailable?: (signal: AbortSignal) => Promise<unknown>;
  onAssociationsAvailable?: (receipt: string) => unknown;
}) {
  const t = useTranslations("AdminWorkspace.topics");
  const [settingsReady, setSettingsReady] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [denied, setDenied] = useState(false);
  const deny = () => { setDenied(true); onAccessDenied?.(); };
  // The server answered that this person may no longer do this: nothing of it stays on screen.
  if (denied) return <UiNotice tone="error">{t("requestErrors.forbidden")}</UiNotice>;
  return <UiStack>
    <PipelineClock key={workspaceId} workspaceId={workspaceId} />
    <LabelingStudySettings workspaceId={workspaceId} onAccessDenied={deny}
      onReadyChange={setSettingsReady} onSaved={() => setRefresh(value => value + 1)} />
    <WorkspaceAnalysisControls brandId={brandId} workspaceId={workspaceId} catalogVersion={catalogVersion} disabled={!settingsReady}
      onCatalogAvailable={onCatalogAvailable} onAssociationsAvailable={onAssociationsAvailable} signalHref={signalHref} />
    <StudyLabelingControls workspaceId={workspaceId} signalHref={signalHref}
      disabled={!settingsReady} refreshSignal={String(refresh)} onAccessDenied={deny} />
    <ListeningQuestions refreshSignal={String(refresh)} workspaceId={workspaceId} onAccessDenied={deny} />
    <ListeningCycle workspaceId={workspaceId} onAccessDenied={deny} />
  </UiStack>;
}

type Step = {
  stage:"import"|"preparation"|"vectors"|"map"|"extension"|"classification"|"listening"|"study";
  status:"queued"|"running"|"completed"|"stopped";
  items:number;total:number|null;rate:number|null;remaining:number|null;
  cause:"provider"|"database"|"storage"|"waiting"|null;
};
function PipelineClock({workspaceId}:{workspaceId:string}){
  const t=useTranslations("AdminWorkspace.topics.clock");
  const [rows,setRows]=useState<Step[]>([]);
  useEffect(()=>{
    const controller=new AbortController();
    let next:ReturnType<typeof setTimeout>;
    const refresh=async()=>{
      try{
        const response=await fetch(`/api/data-os/signal/${encodeURIComponent(workspaceId)}/topics/timings`,
          {cache:"no-store",signal:controller.signal});
        if(!response.ok){
          setRows([]);
          if([401,403,404].includes(response.status))return;
        }else{
          const body=await response.json();
          if(!controller.signal.aborted)setRows(body.steps??[]);
        }
      }catch{if(!controller.signal.aborted)setRows([]);}
      if(!controller.signal.aborted)next=setTimeout(refresh,30000);
    };
    void refresh();
    return ()=>{controller.abort();clearTimeout(next);};
  },[workspaceId]);
  if(!rows.length)return null;
  const time=(s:number)=>new Date(Date.now()+1000*s).toLocaleTimeString([],{hour:"2-digit",minute:"2-digit"});
  const study=rows.find(row=>row.stage==="study"&&row.status==="running");
  return <section>
    <h3>{t("title")}</h3>
    {study?.remaining!=null?<p>{t("ready",{time:time(study.remaining)})}</p>:null}
    <table><thead><tr><th>{t("stage")}</th><th>{t("state")}</th><th>{t("progress")}</th>
      <th>{t("rate")}</th><th>{t("end")}</th></tr></thead>
      <tbody>{rows.map(row=><tr key={row.stage}>
        <th scope="row">{t(row.stage)}</th>
        <td>{t(row.status)}{row.cause?<strong> · {t("late",{cause:t(row.cause)})}</strong>:null}</td>
        <td>{row.total!=null?row.items+" / "+row.total:row.items||"—"}</td>
        <td>{row.rate??"—"}</td><td>{row.remaining==null?"—":time(row.remaining)}</td>
      </tr>)}</tbody>
    </table>
  </section>;
}
