"use client";

import {formatStudioDate} from "../../lib/studio-date";
import {SaveExploration} from "./BrandBoards";
import {StudyBoundary} from "../ui/UiStudySlide";
import {uploadLimit} from "@/lib/agent-tools/file-limits";
import {useEffect,useId,useRef,useState} from "react";
import {useLocale,useTranslations} from "next-intl";
import { UiAttach,UiButton,UiChipRow,UiStudyChart,UiChartFrame,UiDisclosure,UiField,UiLinkButton,
  UiMessage,UiNotice,UiSection,UiSheet,UiStack,UiStep,UiTextArea } from "@/components/ui";
import type { Result } from "@/lib/agent-tools/insights/service";
import type { Answer } from "@/lib/agent-tools/insights/tools";

export type AskBrand=(request:unknown)=>Promise<Result>;
import type { RequestData } from "@/lib/agent-tools/insights/plan";
type Filters=Omit<RequestData,"action"|"question"|"language"|"key"|"csv"|"focus"> & {focus:string};

export function BrandQuestions({ask,filters,team=false}:{ask:AskBrand;filters:Filters;team?:boolean}){
  const t=useTranslations("BrandQuestions");
  const [draft,setDraft]=useState("");
  const [revision,revise]=useState(0);
  useEffect(()=>{
    function show(event?:Event){
      if(event){
        if(!(event instanceof CustomEvent) || event.detail?.slug!==filters.slug || typeof event.detail.query!=="string")return;
        event.preventDefault();
        setDraft(event.detail.query.trim().slice(0,500));
      }else if(location.hash!=="#ask-noisia")return;
      revise(n=>n+1);
    }
    show();
    window.addEventListener("noisia:ask",show);
    return ()=>window.removeEventListener("noisia:ask",show);
  },[filters.slug]);
  useEffect(()=>{
    if(!revision)return;
    const timer=setTimeout(()=>{
      const panel=document.getElementById("ask-noisia");
      panel?.scrollIntoView({block:"center"});
      panel?.querySelector("textarea")?.focus({preventScroll:true});
    },250);
    return ()=>clearTimeout(timer);
  },[revision]);
  // Asking is how a person enters this page, so the question is in sight: it does not wait behind a closed disclosure.
  return <UiSheet id="ask-noisia"><UiSection title={t("title")}>
    <Conversation team={team} initial={draft} key={revision+JSON.stringify(filters)} ask={ask} filters={filters}/>
  </UiSection></UiSheet>;
}

function Conversation({ask,filters,initial,team}:{team:boolean;ask:AskBrand;filters:Filters;initial:string}){
  const t=useTranslations("BrandQuestions"),language=useLocale()==="es-MX"?"es":"en";
  const id=useId();
  const [question,edit]=useState(initial);
  const [turn,set]=useState<{key:string;question:string;result?:Result}>();
  const locked=useRef(false);
  const file=useRef<HTMLInputElement>(null);
  const result=turn?.result;
  const waiting=!!turn&&!result;
  const paused=result?.state==="paused";
  async function send(){
    if(locked.current)return;
    locked.current=true;
    const pending=paused&&turn?{question:turn.question,key:turn.key}:{question:question.trim(),key:crypto.randomUUID()};
    set(pending);edit("");
    try{
      const attached=team?file.current?.files?.[0]:undefined;
      const csv=attached?{csv:attached.size>uploadLimit?"invalid":await attached.text()}:{};
      const response=await ask({...filters,...pending,...csv,language,action:paused&&team?"continue":"ask"});
      set({...pending,result:response});
    }catch{set({...pending,result:{state:"unavailable"}});}
    finally{locked.current=false;}
  }
  const secondary = filters.screen === "topics" || filters.screen === "studies";
  const action=<UiButton block={!team} variant={secondary ? "secondary" : "primary"} disabled={waiting||(!paused&&question.trim().length<2)}
    onClick={()=>void send()}>{t(paused?(team?"continue":"checkAnswer"):"ask")}</UiButton>;
  return <UiStack>
    <UiMessage author="agent">{t("intro")}</UiMessage>
    {turn?<UiMessage author="person">{turn.question}</UiMessage>:null}
    {waiting?<UiStep state="working" title={t("reading")}/>:null}
    {result?.prose?<UiMessage author="agent">{result.prose}</UiMessage>:null}
    {result?.aggregate?<UiNotice>{result.aggregate}</UiNotice>:null}
    {result?.answer?<AnswerCard value={result.answer}/>:null}
    {result?.offer?<SaveExploration offer={result.offer}/>:null}
    {result?.state==="unavailable"?<UiNotice tone="error">{t("error")}</UiNotice>:null}
    {paused?<UiNotice>{t(team?"pause":"waiting")}</UiNotice>:null}
    {/* The question comes first and stays in sight on a phone. The optional file sits beside the action, as in any chat. */}
    {!paused&&!waiting?<UiField htmlFor={id} label={t("question")}>
      <UiTextArea id={id} rows={2} maxLength={500} value={question} onChange={edit}/>
    </UiField>:null}
    {team?<UiAttach ref={file} label={t("surveyTitle")} remove={t("surveyRemove")} hint={t("survey")}
      accept=".csv,text/csv" disabled={paused||waiting}>{action}</UiAttach>:action}
    {!paused&&!waiting?<UiChipRow>
      {(["growth","count","examples"] as const).map(key=><UiButton key={key} variant="quiet"
        onClick={()=>edit(t(key))}>{t(key)}</UiButton>)}
    </UiChipRow>:null}
  </UiStack>;
}

export function AnswerCard({value:a}:{value:Answer}){
  const t=useTranslations("BrandQuestions"),locale=useLocale();
  const n=(value:number)=>value.toLocaleString(locale);

  const rows=a.kind==="weekday"?a.rows.map(row=>({...row,name:new Intl.DateTimeFormat(locale,{weekday:"long",timeZone:"UTC"})
    .format(new Date(Date.UTC(2026,0,4+Number(row.name))))})):a.rows;
  const count=a.total===null?"":n(a.total);
  const reply=t(a.kind,{count,subject:a.subject||t("noGrowth")})+(a.previous===null?"":" "+t("previous",{count:n(a.previous)}));
  return <UiStack>
    <UiMessage author="agent">{reply+(a.dataThrough?" "+t("dataThrough",{date:formatStudioDate(a.dataThrough,{locale,timeZone:a.timezone})}):"")}</UiMessage>
    {a.suggestion?<UiNotice>{t("suggestion",{type:t("chartTypes."+a.suggestion)})}</UiNotice>:null}
    {a.chart?<StudyBoundary content={a.chart}><UiChartFrame title={a.chart.title} legend={a.period} source={a.timezone} summary={a.chart.table.base}>
      <div className={a.chart.type==="table" || a.chart.type==="kpi"?undefined:"tw:h-80"} data-analysis-chart={a.chart.type}>
        <UiStudyChart chart={a.chart} static={a.chart.type==="kpi"}/>
      </div>
    </UiChartFrame></StudyBoundary>:null}
    {rows.length?<UiDisclosure title={t("values")}>{rows.map((x,i)=><p key={i}>
        {x.name} · {n(x.value)}{x.previous===undefined?"":" · "+t("previous",{count:n(x.previous)})}
      </p>)}</UiDisclosure>:null}
    {a.examples.length?<UiSection title={t("evidence",{topic:a.exampleTopic})}>
      <UiStack>{a.examples.map((x,i)=><UiMessage key={i} author="agent" name={x.network+" · "+x.date}>{x.text}</UiMessage>)}</UiStack>
    </UiSection>:null}
    {a.evidenceHref?<UiLinkButton href={a.evidenceHref} iconAfter="arrow-right">{t("topicLink")}</UiLinkButton>:null}
    <UiLinkButton href={a.href} iconAfter="arrow-right">{t("open")}</UiLinkButton>
  </UiStack>;
}
