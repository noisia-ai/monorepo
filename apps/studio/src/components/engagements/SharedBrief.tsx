"use client";
import {useTranslations} from "next-intl";
import {useCallback,useEffect,useRef,useState} from "react";
import {BriefSharing} from "./BriefSharing";
import {StudyConversation} from "../StudyConversation";
import {briefValue} from "@/lib/agent-tools/brief-value";
import {reviewAction,askSharedBrief} from "@/app/actions/brief-review";
import type {BriefCommand, BriefPanel} from "@/lib/agent-tools/brief-session";
import {UiPage,UiSkeleton,UiEmpty,UiDisclosure,UiSection,UiSheet,UiStack,UiButton,UiChipRow,UiNotice} from "@/components/ui";
import {TextControl,UiSelectField,Toggle} from "@/components/ui/primitives/inputs";

import {UiIconButton,UiProperty,UiProperties} from "@/components/ui";

type Answer=string|string[];
function AnswerEditor({field,value,change}:{field:BriefPanel["fields"][number];value:Answer;change:(v:Answer)=>void}){
  const b=useTranslations("Briefs");
  const label=b(`fields.${field.key}.label`);
  const opts=(field.options??[]).map(value=>({value,label:b(`options.${field.key}.${value}`)}));
  if(field.kind==="single")return <UiSelectField label={label} options={[{value:"",label:"—"},...opts]}
    value={String(value)} onChange={change}/>;
  if(field.kind==="multi"){
    const list=Array.isArray(value)?value:[];
    return <UiStack><strong>{label}</strong>{opts.map(o=><Toggle key={o.value} checked={list.includes(o.value)}
      label={o.label} onChange={on=>change(on?[...list,o.value]:list.filter(v=>v!==o.value))}/>)}</UiStack>;
  }
  return <TextControl area label={label} value={String(value)} change={change}/>;
}

export function SharedBrief({engagement,canAsk}:{engagement:string;canAsk:boolean}){
  const t=useTranslations("BriefReview"),b=useTranslations("Briefs");
  const [panel,set]=useState<BriefPanel>(),[busy,wait]=useState(true),[notice,say]=useState("");
  const [extra,choose]=useState("");
  const [draft,write]=useState<{key:string;value:Answer}>();
  const epoch=useRef(0);
  const send=useCallback(async(input:BriefCommand,background=false)=>{
    const stamp=++epoch.current;
    if(!background){wait(true);say("");}
    const response=await reviewAction(engagement,input).catch(()=>({error:"failure" as const}));
    if(stamp!==epoch.current)return;
    wait(false);
    if(!("result" in response) || !response.result){set(undefined);write(undefined);say(response.error??"failure");return;}
    set(response.result);
    if(!background){write(undefined);choose("");}
    if(input.action==="propose")say("sent");
    return response.result.team;
  },[engagement]);
  useEffect(()=>{
    const open=()=>void send({action:"open",link:location.hash||undefined});
    const hide=()=>{epoch.current++;set(undefined);write(undefined);wait(true);say("");};
    const refresh=()=>{hide();if(!document.hidden)open();};
    const visibility=()=>{if(location.hash)refresh();};
    open();
    document.addEventListener("visibilitychange",visibility);
    window.addEventListener("hashchange",refresh);
    return ()=>{epoch.current++;document.removeEventListener("visibilitychange",visibility);window.removeEventListener("hashchange",refresh);};
  },[send]);
  useEffect(()=>{
    if(!panel || panel.team || busy)return;
    const timer=setInterval(()=>void send({action:"open",link:location.hash},true),30000);
    return ()=>clearInterval(timer);
  },[busy,panel,send]);
  const team=panel?.team,base=panel?.revision??0;
  const display=(key:string,v:Answer)=>{
    return panel ? briefValue(panel,key,v,b) : "";
  };
  const editor=(field:string,key:string,value:Answer,submit:(v:Answer)=>BriefCommand)=>{
    const schema=panel?.fields.find(f=>f.key===field);
    if(!schema)return null;
    if(draft?.key!==key)return <UiIconButton icon="edit" label={t("edit")+" · "+b(`fields.${field}.label`)} disabled={busy||!!draft} onClick={()=>write({key,value})}/>;
    return <UiStack>
      <UiIconButton icon="close" label={t("cancel")} disabled={busy} onClick={()=>{write(undefined);choose("");}}/>
      <AnswerEditor field={schema} value={draft.value} change={v=>write({key,value:v})}/>
      <UiButton disabled={busy || !draft.value.length} onClick={()=>void send(submit(draft.value))}>{t(team && key!==field?"accept":"propose")}</UiButton>
    </UiStack>;
  };
  const proposal=(field:string)=>editor(field,field,panel?.answers[field]??"",value=>({action:"propose",field,value,base,link:location.hash||undefined}));
  const answers = panel?.fields.filter(f=>panel.answers[f.key]) ?? [];
  const available = panel?.fields.filter(f=>!panel.answers[f.key]) ?? [];
  return <UiPage measure="settings" title={t("title")} subtitle={panel?t("revision",{n:base}):undefined}>
    {busy && !panel && <UiSkeleton label={t("loading")} />}
    {notice && panel && <UiNotice tone={notice==="sent"?"info":"warning"}>{t(notice)}</UiNotice>}
    {!busy && !panel && <UiSheet><UiSection><UiEmpty action={<UiButton variant="primary" onClick={()=>void send({action:"open",link:location.hash||undefined})}>{t("reload")}</UiButton>}>{t(notice || "failure")}</UiEmpty></UiSection></UiSheet>}
    {canAsk && panel && !team && <StudyConversation key={panel.revision} team={false} brief
      ask={raw=>askSharedBrief(engagement,raw)} onResult={async()=>{}}/>}
    {team && team.proposals.length>0 && <UiSheet><UiSection title={t("pending")}><UiStack>
      {team.proposals.map(p=><UiStack key={p.key}>
        <strong>{b(`fields.${p.field}.label`)} · {t(p.origin)}</strong>
        {display(p.field,p.value)}
        {p.stale && <UiNotice>{t("conflict")}</UiNotice>}
        <UiChipRow>{!p.stale && <UiButton disabled={busy} onClick={()=>void send({action:"resolve",base,proposal:p.key,decision:"aceptar"})}>{t("accept")}</UiButton>}
          <UiButton disabled={busy} onClick={()=>void send({action:"resolve",base,proposal:p.key,decision:"rechazar"})}>{t("reject")}</UiButton></UiChipRow>
        {editor(p.field,p.key,p.value,value=>({action:"resolve",base,proposal:p.key,decision:"editar",value}))}
      </UiStack>)}
    </UiStack></UiSection></UiSheet>}
    {panel && <UiSheet>
      <UiSection>
        {answers.length ? <UiProperties>{answers.map(f=>
          <UiProperty key={f.key} label={b(`fields.${f.key}.label`)} editing={draft?.key===f.key}
            action={panel.canEdit && draft?.key!==f.key && proposal(f.key)}>
            {draft?.key===f.key?proposal(f.key):display(f.key,panel.answers[f.key]??"—")}
          </UiProperty>)}</UiProperties> : <UiEmpty>{t("empty")}</UiEmpty>}
      </UiSection>
      {panel.canEdit && available.length>0 && <UiSection>
        <UiDisclosure title={t("add")}>
          <UiStack>
            <UiSelectField label={t("add")} disabled={busy || !!draft} value={extra} onChange={key=>{
              choose(key);
              if (key) write({key,value:available.find(field=>field.key===key)?.kind==="multi"?[]:""});
            }} options={[{value:"",label:"—"},...available.map(f=>({value:f.key,label:b(`fields.${f.key}.label`)}))]}/>
            {extra && available.some(field=>field.key===extra) && proposal(extra)}
          </UiStack>
        </UiDisclosure>
      </UiSection>}
    </UiSheet>}
    {team && <UiSheet><UiSection title={t("share")}>
      <BriefSharing team={team} busy={busy} href={location.pathname} base={base} send={send}/>
    </UiSection></UiSheet>}
  </UiPage>;
}
