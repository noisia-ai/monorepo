"use client";
import {useEffect,useState} from "react";
import {useTranslations} from "next-intl";
import type {BriefCommand,BriefPanel} from "@/lib/agent-tools/brief-session";
import {UiButton,UiLinkButton,UiNotice,UiProperties,UiProperty,UiStack,UiSwitch} from "@/components/ui";
import {Overlay} from "@/components/ui/primitives/surfaces";
import {UiSelectField} from "@/components/ui/primitives/inputs";

// The editor can render without opening a review or loading the server action.
async function reviewAction(engagement:string,input:BriefCommand){
  const actions=await import("@/app/actions/brief-review");
  return actions.reviewAction(engagement,input);
}

type Team=NonNullable<BriefPanel["team"]>;
type Command=Extract<BriefCommand,{action:"share"|"revoke"}>;

export function BriefSharing({team,base,busy,send,href}:{team:Team;base:number;busy:boolean;send:(input:Command)=>Promise<void>;href:string}){
  const t=useTranslations("BriefReview");
  const [recipient,pick]=useState(""),[edit,allow]=useState(false);
  const [message,say]=useState(""),[visible,show]=useState(false);
  const who=team.recipients.find(p=>p.email===recipient);
  const clear=()=>{say("");show(false);};
  const url=!busy && visible && who && team.url ? location.origin+href+team.url : null;
  return <UiStack>
    {team.recipients.length ? <>
      <UiNotice>{t("instructions",{n:base})}</UiNotice>
      <UiSelectField label={t("choose")} disabled={busy} value={recipient}
        onChange={value=>{clear();pick(value);allow(false);}}
        options={[{value:"",label:t("choose")},...team.recipients.map(r=>({value:r.email,label:r.email}))]}/>
      {who?.editable && <UiSwitch label={t("shareEdit")} disabled={busy} checked={edit} onChange={value=>{clear();allow(value);}}/>}
      {!url && <UiButton variant="primary" disabled={busy||!who} onClick={()=>{
        if(!who)return;
        clear();
        void send({action:"share",base,email:who.email,edit:edit&&who.editable}).then(()=>show(true));
      }}>{t("createLink")}</UiButton>}
    </>:<UiNotice>{t("noRecipient")}</UiNotice>}
    {url && <>
      <UiProperties><UiProperty label={t("share")}>{url}</UiProperty></UiProperties>
      <UiButton onClick={async()=>{
        try{await navigator.clipboard.writeText(url);say("saved");}catch{say("manualCopy");}
      }}>{t("copy")}</UiButton>
      {message && <UiNotice>{t(message)}</UiNotice>}
    </>}
    <UiProperties>{team.links.map(l=><UiProperty key={l.key} label={l.email} action={
      <UiButton disabled={busy} onClick={()=>{clear();void send({action:"revoke",key:l.key});}}>{t("revoke")}</UiButton>
    }>{t("revision",{n:l.revision})}</UiProperty>)}</UiProperties>
  </UiStack>;
}

export function BriefSharePanel({engagement,base,href,close}:{engagement:string;base:number;href:string;close:()=>void}){
  const t=useTranslations("BriefReview");
  const [team,setTeam]=useState<Team>(),[error,fail]=useState(""),[busy,wait]=useState(true);
  useEffect(()=>{
    let active=true;
    void reviewAction(engagement,{action:"open"}).then(({result})=>{
      if(!active)return;
      if(!result?.team)fail("failure");
      else if(result.revision!==base)fail("conflict");
      else setTeam(result.team);
    }).catch(()=>{if(active)fail("failure");}).finally(()=>{if(active)wait(false);});
    return ()=>{active=false;};
  },[engagement,base]);
  async function send(input:Command){
    if(busy)return;
    wait(true);
    try{
      const {result,error}=await reviewAction(engagement,input);
      if(!result?.team || result.revision!==base){setTeam(undefined);fail(error??"conflict");}
      else setTeam(result.team);
    }catch{setTeam(undefined);fail("failure");}
    finally{wait(false);}
  }
  return <Overlay kind="sheet" open title={t("share")} onOpenChange={open=>{if(!open)close();}}>
    <UiStack>
      {busy && <UiNotice>{t("loading")}</UiNotice>}
      {error && <UiNotice tone="error">{t(error)}</UiNotice>}
      {team && <BriefSharing team={team} base={base} href={href} busy={busy} send={send}/>}
      <UiLinkButton href={href}>{t("title")}</UiLinkButton>
    </UiStack>
  </Overlay>;
}
