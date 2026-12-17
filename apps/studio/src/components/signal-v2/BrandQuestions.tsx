"use client";

import {useEffect,useId,useRef,useState} from "react";
import {useLocale,useTranslations} from "next-intl";
import { UiButton,UiChipRow,UiChart,UiChartFrame,UiDisclosure,UiField,UiLinkButton,
  UiMessage,UiNotice,UiSection,UiSheet,UiStack,UiStep,UiTextArea } from "@/components/ui";
import type { Result } from "@/lib/agent-tools/insights/service";
import type { Answer } from "@/lib/agent-tools/insights/tools";

export type AskBrand=(request:unknown)=>Promise<Result>;
type Filters={slug:string;start:string;end:string;country:string;focus:string;segment:string;audience?:{networks:string[];language:string;author:string}};
const usd=(amount:number)=>"USD "+(amount/1e6).toFixed(4);

export function BrandQuestions({ask,filters,cents}:{ask:AskBrand;filters:Filters;cents?:number}){
  const t=useTranslations("BrandQuestions");
  const [open,setOpen]=useState(false);
  const [draft,setDraft]=useState("");
  const [revision,revise]=useState(0);
  useEffect(()=>{
    function show(event?:Event){
      if(event){
        if(!(event instanceof CustomEvent) || event.detail?.slug!==filters.slug || typeof event.detail.query!=="string")return;
        event.preventDefault();
        setDraft(event.detail.query.trim().slice(0,500));
      }else if(location.hash!=="#ask-noisia")return;
      setOpen(true);
      revise(n=>n+1);
    }
    show();
    window.addEventListener("noisia:ask",show);
    return ()=>window.removeEventListener("noisia:ask",show);
  },[filters.slug]);
  useEffect(()=>{
    if(!open || !revision)return;
    const timer=setTimeout(()=>{
      const panel=document.getElementById("ask-noisia");
      panel?.scrollIntoView({block:"center"});
      panel?.querySelector("textarea")?.focus({preventScroll:true});
    },250);
    return ()=>clearTimeout(timer);
  },[open,revision]);
  return <UiSheet><UiSection>
    <UiDisclosure id="ask-noisia" open={open} title={t("title")} onToggle={e=>{
      setOpen(e.currentTarget.open);if(!e.currentTarget.open)setDraft("");
    }}>
      {open?<Conversation cents={cents} initial={draft} key={revision+JSON.stringify(filters)} ask={ask} filters={filters}/>:null}
    </UiDisclosure>
  </UiSection></UiSheet>;
}

function Conversation({ask,filters,initial,cents}:{cents?:number;ask:AskBrand;filters:Filters;initial:string}){
  const t=useTranslations("BrandQuestions"),language=useLocale()==="es-MX"?"es":"en";
  const id=useId();
  const [question,edit]=useState(initial);
  const [turn,set]=useState<{key:string;question:string;result?:Result}>();
  const locked=useRef(false);
  const result=turn?.result;
  const waiting=!!turn&&!result;
  const paused=result?.state==="paused";
  async function send(){
    if(locked.current)return;
    locked.current=true;
    const pending=paused&&turn?{question:turn.question,key:turn.key}:{question:question.trim(),key:crypto.randomUUID()};
    set(pending);edit("");
    try{
      const response=await ask({...filters,...pending,language,action:paused?"continue":"ask"});
      set({...pending,result:response});
    }catch{set({...pending,result:{state:"unavailable"}});}
    finally{locked.current=false;}
  }
  return <UiStack as="section" label={t("title")}>
    <UiMessage author="agent">{t("intro")}</UiMessage>
    {cents ? <UiNotice>{t("stepEstimate",{amount:(cents/100).toFixed(2)})}</UiNotice> : null}
    {turn?<UiMessage author="person">{turn.question}</UiMessage>:null}
    {waiting?<UiStep state="working" title={t("reading")}/>:null}
    {result?.answer?<AnswerCard value={result.answer}/>:null}
    {result?.billing?.receipt!==undefined?<UiNotice>{t("spent",{amount:usd(result.billing.receipt)})}</UiNotice>:null}
    {result?.state==="unavailable"?<UiNotice tone="error">{t("error")}</UiNotice>:null}
    {paused?<UiNotice>{t("pause")}</UiNotice>:null}
    {!paused&&!waiting?<><UiChipRow>
      {(["growth","count","examples"] as const).map(key=><UiButton key={key} variant="quiet"
        onClick={()=>edit(t(key))}>{t(key)}</UiButton>)}
    </UiChipRow>
    <UiField htmlFor={id} label={t("question")}>
      <UiTextArea id={id} rows={2} maxLength={500} value={question} onChange={edit}/>
    </UiField></>:null}
    <UiButton block variant="primary" disabled={waiting||(!paused&&question.trim().length<2)}
      onClick={()=>void send()}>{t(paused?"continue":"ask")}</UiButton>
  </UiStack>;
}

function AnswerCard({value:a}:{value:Answer}){
  const t=useTranslations("BrandQuestions"),locale=useLocale();
  const n=(value:number)=>value.toLocaleString(locale);
  const line=a.kind==="summary"||a.kind==="change";
  const rows=a.kind==="weekday"?a.rows.map(row=>({...row,name:new Intl.DateTimeFormat(locale,{weekday:"long",timeZone:"UTC"})
    .format(new Date(Date.UTC(2026,0,4+Number(row.name))))})):a.rows;
  const count=a.total===null?"":n(a.total);
  const reply=t(a.kind,{count,subject:a.subject||t("noGrowth")})+(a.previous===null?"":" "+t("previous",{count:n(a.previous)}));
  return <UiStack>
    <UiMessage author="agent">{reply}</UiMessage>
    {rows.length?<UiChartFrame title={t("chart")} legend={a.period} source={a.timezone} summary={t("basis")}>
      <UiChart label={t("chart")} plot={line?
        {kind:"line",labels:rows.map(x=>x.name),tracks:[{name:t("chart"),data:rows.map(x=>x.value)}]}:
        {kind:"bars",rows,compact:true}}/>
      <UiDisclosure title={t("values")}>{rows.map((x,i)=><p key={i}>
        {x.name} · {n(x.value)}{x.previous===undefined?"":" · "+t("previous",{count:n(x.previous)})}
      </p>)}</UiDisclosure>
    </UiChartFrame>:null}
    {a.examples.length?<UiSection title={t("evidence",{topic:a.exampleTopic})}>
      <UiStack>{a.examples.map((x,i)=><UiMessage key={i} author="agent" name={x.network+" · "+x.date}>{x.text}</UiMessage>)}</UiStack>
    </UiSection>:null}
    {a.evidenceHref?<UiLinkButton href={a.evidenceHref} iconAfter="arrow-right">{t("topicLink")}</UiLinkButton>:null}
    <UiLinkButton href={a.href} iconAfter="arrow-right">{t("open")}</UiLinkButton>
  </UiStack>;
}
