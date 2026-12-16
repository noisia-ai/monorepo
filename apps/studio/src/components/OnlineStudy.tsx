"use client";

import {useEffect,useState} from "react";
import {useTranslations} from "next-intl";
import type {StudyCommand,StudyView} from "@/lib/study-preview/publication";
import {UiPage} from "./ui/primitives/surfaces";
import {UiSheet,UiSection,UiStack} from "./ui/UiSheet";
import {UiField,UiTextInput} from "./ui/UiField";
import {UiChipRow} from "./ui/UiTag";
import {UiNotice} from "./ui/UiFeedback";
import {UiButton} from "./ui/UiButton";
import {UiSkeleton} from "./ui/UiEmpty";
import {UiPresentation} from "./ui/UiPresentation";

export function OnlineStudy({team,act}:{team:boolean;act:(cmd:StudyCommand)=>Promise<StudyView>}){
  const t=useTranslations("StudyExample");
  const [view,setView]=useState<StudyView>();
  const [index,go]=useState(0);
  const [email,setEmail]=useState("");
  const [link,setLink]=useState("");
  const [busy,setBusy]=useState(false);
  const [notice,say]=useState<"error"|"revoked"|"copied"|"withdrawn"|null>(null);

  useEffect(()=>{
    let current=0;
    function read(){
      const seq=++current;
      setView(undefined);
      go(0);
      const token=window.location.hash.slice(1);
      if(!team && !token){setView(null);return;}
      void act(team?{op:"read"}:{op:"read",token}).catch(()=>null).then(result=>{
        if(seq===current)setView(result);
      });
    }
    function hide(){current++;setView(undefined);setLink("");}
    function restore(event:PageTransitionEvent){if(event.persisted)read();}
    read();
    window.addEventListener("hashchange",read);
    window.addEventListener("pagehide",hide);
    window.addEventListener("pageshow",restore);
    return ()=>{
      current++;
      window.removeEventListener("hashchange",read);
      window.removeEventListener("pagehide",hide);
      window.removeEventListener("pageshow",restore);
    };
  },[team,act]);

  async function submit(cmd:StudyCommand){
    setBusy(true);say(null);setLink("");
    try{
      const result=await act(cmd);
      if(!result){say("error");return;}
      if(result.kind==="link")setLink(window.location.origin+window.location.pathname+"#"+result.token);
      if(cmd.op==="revoke")say("revoked");
      if(cmd.op==="withdraw"){setView({kind:"empty"});say("withdrawn");go(0);}
      if(cmd.op==="publish")setView(await act({op:"read"}));
    }catch{say("error");}
    finally{setBusy(false);}
  }
  async function copy(){
    try{await navigator.clipboard.writeText(link);say("copied");}
    catch{say("error");}
  }
  return <UiPage title={t("online")} subtitle={t("demo")}>
    <UiStack>
      {view===undefined?<UiSkeleton label={t("loading")}/>:!view?<UiNotice tone="warning">{t("error")}</UiNotice>:null}
      {view?.kind==="reader" && <UiSheet>
        <UiSection>
          <UiPresentation srcDoc={view.html} title={t("title")} index={index} onPage={go} count={view.pages.length}
            words={{previous:t("previous"),next:t("next"),position:t("position",{page:index+1,total:view.pages.length}),error:t("error")}}/>
        </UiSection>
        <UiSection title={view.pages[index]!.title}>
          <UiStack>{view.pages[index]!.text.map(line=><p key={line}>{line}</p>)}</UiStack>
        </UiSection>
      </UiSheet>}
      {team && view?.kind==="empty" && <UiSheet><UiSection title={t("theme")}>
        <UiChipRow>{(["kit","faro"] as const).map(theme=><UiButton key={theme} disabled={busy}
          onClick={()=>void submit({op:"publish",theme})}>{t("publish",{theme:t(theme)})}</UiButton>)}</UiChipRow>
      </UiSection></UiSheet>}
      {team && view?.kind==="reader" && <UiSheet><UiSection title={t("sharing")}>
        <UiStack>
          <UiField label={t("recipient")} hint={t("expires")} htmlFor="recipient">
            <UiTextInput id="recipient" disabled={busy} type="email" maxLength={254} value={email}
              onChange={value=>{setEmail(value);setLink("");say(null);}}/>
          </UiField>
          <UiChipRow>
            <UiButton variant="primary" disabled={busy||!email} onClick={()=>void submit({op:"share",email})}>{t("share")}</UiButton>
            <UiButton disabled={busy||!email} onClick={()=>void submit({op:"revoke",email})}>{t("revoke")}</UiButton>
          </UiChipRow>
          {link && <UiButton onClick={()=>void copy()}>{t("copy")}</UiButton>}
          <UiChipRow><UiButton variant="danger" disabled={busy} onClick={()=>void submit({op:"withdraw"})}>{t("withdraw")}</UiButton></UiChipRow>
        </UiStack>
      </UiSection></UiSheet>}
      {notice && <UiNotice tone={notice==="error"?"error":"success"}>{t(notice)}</UiNotice>}
    </UiStack>
  </UiPage>;
}
