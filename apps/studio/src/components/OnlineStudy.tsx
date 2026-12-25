"use client";

import {canOpenStudyChat,refreshPublication} from "@/lib/study-preview/publication-refresh";
import {canRestartStage} from "@noisia/db/study-book/turn-recovery";
import {StoryEntry} from "./StudyReading";
import {StudyConversation,type AskStudy} from "./StudyConversation";
import {useEffect,useState} from "react";
import {useTranslations} from "next-intl";
import {UiSelectField} from "./ui/primitives/inputs";
import type {StudyCommand,StudyView,StudyFailure} from "@/lib/study-preview/publication";
import {UiPage} from "./ui/primitives/surfaces";
import {UiSheet,UiSection,UiStack,UiSplit,UiProperties,UiProperty} from "./ui/UiSheet";
import {UiField,UiTextInput,UiLabeledInput,UiSwitch} from "./ui/UiField";
import {UiChipRow} from "./ui/UiTag";
import {UiNotice,UiStep} from "./ui/UiFeedback";
import {UiButton,UiLinkButton} from "./ui/UiButton";
import {UiSkeleton} from "./ui/UiEmpty";
import {UiStudyPage} from "./ui/UiStudyPage";
import type {ResolvedPage} from "@/lib/study-spec/resolved";
import {usePathname,useSearchParams} from "next/navigation";
import {UiPresentation,UiStudyVideo} from "./ui/UiPresentation";

type EditionUpdate=import("@noisia/db/study-book/edition-update").EditionStatus;
type UnitAction={op:"update";study:string;revision:string;cancel?:string}|{op:"photo";study:string;expected:string;action:"view"|"approve";key:string}|{op:"editorial";study:string;expected:string;action:"accept"|"discard"|"keepStories";index?:number}|{op:"unit";study:string;request:"start"|"approve"|"continue"|"restart"|"dismiss";expected:string;reason?:string};
type Hit={text:string;date:string;network:string;author?:string};
type ChatHistory=Awaited<ReturnType<typeof import("@noisia/db/study-book/composition-revisions").chatChanges>>;
type OlderChanges=(study:string,before:number)=>Promise<ChatHistory|null>;
export type OnlineView=(StudyView & {editionUpdate?:EditionUpdate}) | null | {kind:"photo_repair";arreglo:"photo_low_luminance"} | {kind:"gates";issues:string[]} | {kind:"done";reviewUnavailable:boolean} | {kind:"changed";slides:string[]}
  | {kind:"agent";editionUpdate?:EditionUpdate;photos?:{key:string;scene:string;reason:string;defects:string[]}[];preview?:{key:string;src:string};study:string;state:string;changes?:ChatHistory["changes"];moreChanges?:boolean;suggestions?:{label:string;text:string}[];keepStories?:boolean;progress?:{label:string;number?:number;status:string}[];storyRevision?:number;restartInMs?:number;expected:string;late:boolean;eta:number;pending?:string[];summary?:string[];high?:boolean;page?:ResolvedPage;revision?:string};
export function OnlineStudy({team,act,ask,release,ready,initialStudy,catalog,detail,older}:{older?:OlderChanges;detail?:(token:string,link?:string)=>Promise<Hit[]|undefined>;catalog?:boolean;initialStudy?:string;ready?:()=>Promise<boolean>;release?:()=>Promise<void>;team:boolean;ask?:(input:unknown,study?:string)=>ReturnType<AskStudy>;act:(cmd:StudyCommand|UnitAction)=>Promise<OnlineView>}){
  const params=useSearchParams();
  const base=usePathname()?.replace(/\/+$/, "");
  const published=team?params?.get("published")??undefined:undefined;
  const position=team?params?.get("chooseStory"):null;
  const chooseStory=position && /^[1-9]\d?$/.test(position) ? position : null;
  const storyId=team?params?.get("story")??undefined:undefined;
  const t=useTranslations("StudyExample");
  const [finished,notify]=useState(false);
  useEffect(()=>{
    if(!team || !ready || finished)return;
    let canceled=false;
    let timer:ReturnType<typeof setTimeout>;
    async function poll(){
      if(canceled || !ready)return;
      if(!document.hidden && await ready().catch(()=>false)){
        if(!canceled)notify(true);
      }else if(!canceled)timer=setTimeout(poll,10000);
    }
    void poll();
    return ()=>{canceled=true;clearTimeout(timer);};
  },[ready,team,finished]);
  const [view,setView]=useState<OnlineView>();
  const edition=team && (view?.kind==="agent" || view?.kind==="spec")?view.editionUpdate:undefined;
  const updating=edition?.state==="running";
  const a=useTranslations("StudyAgent");
  const [detailRows,showDetail]=useState<Hit[]>();
  const [issues,showIssues]=useState<string[]>();
  const [advice,advise]=useState<"revision_no_disponible">();
  const [reason,setReason]=useState("");
  useEffect(()=>{
    showDetail(undefined);
    const study=view?.kind==="agent"?view.study:updating && view?.kind==="spec"?view.publicationStudy:undefined;
    const delay=updating || (view?.kind==="agent" && view.state==="running")?8000:
      view?.kind==="agent" && view.state==="paused"?view.restartInMs:undefined;
    if(!study || delay===undefined)return;
    let alive=true;
    const id=setTimeout(()=>void act({op:"select",study}).then(next=>{if(alive)setView(next);}).catch(()=>{if(alive)say("error");}),delay);
    return ()=>{alive=false;clearTimeout(id);};
  },[act,view,updating]);
  const [target,pointTo]=useState<string>();
  const [jump,resetFrame]=useState(0);
  const [index,go]=useState(0);
  const [email,setEmail]=useState("");
  const [link,setLink]=useState("");
  const [movie,setMovie]=useState<string>();
  const [voice,setVoice]=useState(false);
  const [includeClip,setIncludeClip]=useState(false);
  const [busy,setBusy]=useState(false);
  const [photoRepair,setPhotoRepair]=useState<"photo_low_luminance">();
  const [notice,say]=useState<StudyFailure|"error"|"revoked"|"copied"|"withdrawn"|null>(null);

  const publicationStudy=team && (view?.kind==="spec" || view?.kind==="reader")?view.publicationStudy:undefined;
  const selected=team && (view?.kind==="agent" || view?.kind==="preview" || view?.kind==="offer")?view.study:publicationStudy;
  const clip=view?.kind==="reader"?view.clip:null;
  useEffect(()=>{
    setMovie(undefined);setVoice(false);setIncludeClip(false);setLink("");
  },[clip?.source,publicationStudy]);
  useEffect(()=>()=>{if(movie)setTimeout(()=>URL.revokeObjectURL(movie),1000);},[movie]);
  useEffect(()=>{
    if(!team || clip?.state!=="rendering")return;
    let active=true;
    let timer:ReturnType<typeof setTimeout>;
    const source=clip.source;
    async function pollClip(){
      const result=await act({op:"clipStatus",source,publicationStudy}).catch(()=>null);
      if(!active)return;
      if(result?.kind==="clipStatus" && result.state==="rendering"){
        timer=setTimeout(pollClip,4000);return;
      }
      const updated=await act({op:"publication",publicationStudy}).catch(()=>null);
      if(active)setView(updated);
    }
    timer=setTimeout(pollClip,3000);
    return ()=>{active=false;clearTimeout(timer);};
  },[act,team,clip?.state,clip?.source,publicationStudy]);
  useEffect(()=>{
    let current=0;
    function read(){
      const seq=++current;
      setView(undefined);
      go(0);
      const token=window.location.hash.slice(1);
      pointTo(new URLSearchParams(location.search).get("slide")??undefined);
      if(!team && !token){setView(null);return;}
      void act(!team?{op:"read",token}:initialStudy?{op:"select",study:initialStudy}:catalog || chooseStory?{op:"catalog"}:{op:"publication",publicationStudy:published,storyId}).catch(()=>null).then(result=>{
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
  },[team,act,initialStudy,catalog,published,storyId,chooseStory]);

  const preview=view?.kind==="preview"?view:null;
  const restart=view?.kind==="agent" && view.state==="paused" && canRestartStage(view.pending);
  const needsReview=view?.kind==="agent" && view.high;
  // Saving from the end of the long form otherwise leaves the new cover
  // and its heading partly behind the mobile shell.
  useEffect(()=>{
    if(!view?.kind)return;
    document.getElementById("app-content")?.scrollTo({top:0,behavior:"instant"});
    window.scrollTo({top:0,behavior:"instant"});
  },[preview?.revision,view?.kind,advice,needsReview,issues]);
  const reader=preview?.reader??(view?.kind==="reader"?view:null);
  const current=reader?.pages[index];

  async function submit(cmd:StudyCommand|UnitAction){
    setBusy(true);say(null);setPhotoRepair(undefined);advise(undefined);showIssues(undefined);
    try{
      const result=await act(cmd);
      if(!result){say("error");return;}
      if(result.kind==="photo_repair"){setPhotoRepair(result.arreglo);return;}
      if(result.kind==="gates"){showIssues(result.issues);return;}
      if(result.kind==="done" && "reviewUnavailable" in result && result.reviewUnavailable)advise("revision_no_disponible");
      if(result.kind==="failure"){say(result.reason);return;}
      if(result.kind==="link")setLink(window.location.origin+window.location.pathname+"#"+result.token);
      if(result.kind==="done" && (cmd.op==="withdraw" || cmd.op==="revoke" || cmd.op==="publish"))setLink("");
      if(cmd.op==="revoke" && result.kind==="done")say("revoked");
      if(result.kind==="clipStatus" && cmd.op==="clip"){
        setView(old=>old?.kind==="reader"&&old.clip?.source===cmd.source?
          {...old,clip:{...old.clip,state:result.state}}:old);
      }
      if(result.kind==="download"){
        const bytes=Uint8Array.from(atob(result.file),c=>c.charCodeAt(0));
        if(result.format==="clip"){
          if(!team && (cmd.op!=="download" || cmd.token!==window.location.hash.slice(1)))return;
          setMovie(URL.createObjectURL(new Blob([bytes],{type:"video/mp4"})));
          return;
        }
        const type=result.format==="pptx"?"application/vnd.openxmlformats-officedocument.presentationml.presentation":"application/pdf";
        const url=URL.createObjectURL(new Blob([bytes],{type}));
        const anchor=document.createElement("a");
        anchor.href=url;anchor.download="study."+result.format;
        document.body.append(anchor);anchor.click();anchor.remove();
        setTimeout(()=>URL.revokeObjectURL(url),30000);
      }
      if(cmd.op==="withdraw"){say("withdrawn");setEmail("");}
      if(result.kind==="done" && (cmd.op==="publish"||cmd.op==="withdraw")){
        go(0);setView(await act(cmd.op==="publish"?{op:"publication",publicationStudy:cmd.study}:{op:"catalog"}));
      }else if(["reader","catalog","offer","preview","unavailable","spec","agent","changed"].includes(result.kind)){
        go(0);setView(result);
      }
    }catch{say("error");}
    finally{setBusy(false);}
  }
  function download(format:"pdf"|"pptx"|"clip"){
    return submit(team?{op:"publication",publicationStudy,format}:{op:"download",format,token:window.location.hash.slice(1)});
  }
  async function copy(){
    try{await navigator.clipboard.writeText(link);say("copied");}
    catch{say("error");}
  }
  return <UiPage title={t("online")} subtitle={team?t("teamIntro"):undefined}>
    <UiStack>
      {view===undefined?<UiSkeleton label={t("loading")}/>:!view?<UiNotice tone="warning">{t("error")}</UiNotice>:null}
      {team && view?.kind==="failure" && <UiNotice tone="error">{t(view.reason)}</UiNotice>}
      {team && issues?.map((issue,i)=><UiNotice key={i} tone="warning">{issue}</UiNotice>)}
      {team && advice && <UiNotice tone="warning">{a(advice)}</UiNotice>}
      {team && finished && <UiNotice>{t("chat.ready")}</UiNotice>}
      {team && release && <UiNotice tone="warning">{t("chat.clientPause")} <UiButton onClick={()=>void release()}>{t("chat.resume")}</UiButton></UiNotice>}
      <UiSplit shown="both" aside=
      {ask && view && canOpenStudyChat(team,view) && <StudyConversation key={initialStudy ?? published ?? storyId} ask={raw=>ask(raw,selected)} team={team}
        onResult={async result=>{
          if(result.published && team){setView(await refreshPublication(act,selected));go(0);}
          if(!result.published && view.kind==="agent")setView(await act({op:"select",study:view.study}));
          if(result.preview){setView(result.preview);go(0);}
          if(result.page){go(result.page-1);resetFrame(n=>n+1);}
        }}/>}
      main={<UiStack>
      {edition && selected && <UiSheet><UiSection title={a("edition_"+(edition.reason==="license"?"license":edition.state))}>
        <UiStack>
          {edition.state!=="replaced" && <UiNotice>{a("editionDates",{through:edition.through,until:edition.until})}</UiNotice>}
          {edition.reason && edition.reason!=="license" && <UiNotice>{a("edition_"+edition.reason)}</UiNotice>}
          {(edition.state==="available" || edition.state==="failed" || edition.state==="takeover") &&
            <UiButton variant="primary" disabled={busy} busy={busy} onClick={()=>void submit({op:"update",study:selected,revision:edition.revision})}>
              {a("updateStudy")}
            </UiButton>}
          {edition.measurement && <UiButton disabled={busy} onClick={()=>void submit({op:"update",study:selected,revision:edition.revision,cancel:edition.measurement})}>{a("editionCancel")}</UiButton>}
          {edition.changes && <>
            {edition.changes?.length?edition.changes.map(change=>
              <UiNotice key={change.kind+change.id}>{a(change.kind==="slide"?"updatedSlide":"updatedStory",{id:change.id})} · {change.reason}</UiNotice>
            ):<UiNotice>{a("editionSame")}</UiNotice>}
            {view?.kind==="spec" && <UiButton onClick={()=>void submit({op:"select",study:selected})}>{a("openEdition")}</UiButton>}
          </>}
        </UiStack>
      </UiSection></UiSheet>}
      {team && view?.kind==="catalog" && <UiSheet><UiSection title={t("choose")}>
        <UiStack>{view.studies.length?view.studies.map(study=>base && chooseStory && study.published
          ? <UiLinkButton key={study.id} href={base+"/historias/"+chooseStory+"?published="+encodeURIComponent(study.id)}>{study.name}</UiLinkButton>
          : <UiButton key={study.id} disabled={busy}
          onClick={()=>void submit(study.published?{op:"publication",publicationStudy:study.id}:{op:"select",study:study.id})}>{study.name}</UiButton>):<UiNotice>{t("none")}</UiNotice>}</UiStack>
      </UiSection></UiSheet>}
      {team && view?.kind==="unavailable" && <UiNotice tone="warning">
        {view.problem?t("rejection."+view.problem):t(view.reason)}
        {view.retry && <UiButton disabled={busy} onClick={()=>void submit({op:"select",study:view.retry!})}>{t("retryWriting")}</UiButton>}
      </UiNotice>}
      {team && (view?.kind==="offer" || view?.kind==="preview" || view?.kind==="catalog") &&
        <UiNotice>{t("filesAfterPublication")}</UiNotice>}
      {team && view?.kind==="offer" && <UiSheet><UiSection title={t("writing")}>
        <UiStack>
          {view.problem && <UiNotice tone="warning">{t("rejection."+view.problem)}</UiNotice>}
          <UiSelectField segmented label={t("editionLanguage")} value={view.language} disabled={busy}
            options={[{value:"es-MX",label:"Español (México)"},{value:"en-US",label:"English (US)"}]}
            onChange={language=>{if(language==="es-MX"||language==="en-US")void submit({op:"select",study:view.study,language});}}/>
          {view.paused?<UiNotice tone="warning">{t("paused")}</UiNotice>:null}
          <UiButton variant="primary" busy={busy} disabled={busy} onClick={()=>void submit({op:"write",study:view.study,language:view.language,offer:view.offer,resume:view.paused})}>{t(view.paused?"resume":"write")}</UiButton>
        </UiStack>
      </UiSection></UiSheet>}
      {view?.kind==="changed" && <UiNotice tone="warning">{a("changed",{slides:view.slides.join(", ")})}</UiNotice>}
      {team && view?.kind==="agent" && <UiSheet><UiSection title={a("title")}>
        <UiStack>
          {view.progress && <Progress steps={view.progress} state={view.state}/>}
          {view.changes?.length ? <ChangeLog key={view.study+":"+view.changes[0]!.revision}
            study={view.study} initial={{changes:view.changes,moreChanges:!!view.moreChanges}} older={older}/> : null}
          {view.late && <UiNotice tone="warning">{a("late")}</UiNotice>}
          {view.state==="running" && <UiNotice>{a("running",{minutes:Math.ceil(view.eta/60)})}</UiNotice>}
          {view.state==="failed" && <UiNotice tone="warning">{a("failed")}</UiNotice>}
          {view.state==="done" && !!view.pending?.length && <UiNotice tone="warning">{a("pending")}</UiNotice>}
          {view.pending?.map((note,i)=><UiNotice key={"pending-"+i}>{a.has(note)?a(note):note}</UiNotice>)}
          {view.photos?.map(({key,scene,reason,defects},i)=><UiStack key={key}>
            <UiButton disabled={busy} onClick={()=>void submit({op:"photo",action:"view",key,study:view.study,expected:view.expected})}>{a("viewPhoto",{number:i+1,scene})}</UiButton>
            {view.preview?.key===key && <>
              <UiNotice tone="warning">{[reason,...defects].map(code=>a.has("photo_"+code)?a("photo_"+code):a("photo_pending")).join(" · ")}</UiNotice>
              {photoRepair && "photo_"+reason!==photoRepair && <UiNotice tone="warning">{a(photoRepair)}</UiNotice>}
              <img alt={a("photoAlt",{scene})} src={view.preview.src} width="100%" referrerPolicy="no-referrer"/>
              <UiButton disabled={busy} onClick={()=>void submit({op:"photo",action:"approve",key,study:view.study,expected:view.expected})}>{a("approvePhoto")}</UiButton>
            </>}
          </UiStack>)}
          {view.suggestions?.map(({label,text},index)=><UiStack key={"suggestion-"+index}>
            <UiNotice>{a(label)}{text?" · "+text:""}</UiNotice>
            <UiChipRow>
              <UiButton disabled={busy} onClick={()=>void submit({op:"editorial",action:"accept",index,expected:view.expected,study:view.study})}>{a("accept")}</UiButton>
              <UiButton disabled={busy} onClick={()=>void submit({op:"editorial",action:"discard",index,expected:view.expected,study:view.study})}>{a("discard")}</UiButton>
            </UiChipRow>
          </UiStack>)}
          {view.keepStories && <UiButton disabled={busy} onClick={()=>void submit({op:"editorial",action:"keepStories",expected:view.expected,study:view.study})}>{a("keepStories")}</UiButton>}
          {view.summary?.map((item,i)=><UiNotice key={i}>{item}</UiNotice>)}
          {view.high && <>
            <UiLabeledInput label={a("reason")} maxLength={300} value={reason} onChange={setReason}/>
            <UiButton disabled={busy||!reason.trim()} onClick={()=>void submit({op:"unit",study:view.study,request:"dismiss",expected:view.expected,reason})}>{a("dismiss")}</UiButton>
          </>}
          {(view.state==="new" || view.state==="approval" || restart || (view.state==="paused" && view.pending?.includes("limitReached"))) && <UiButton variant="primary" disabled={busy} onClick={()=>void submit({
            op:"unit",study:view.study,expected:view.expected,request:view.state==="new"?"start":view.state==="approval"?"approve":restart?"restart":"continue"
          })}>{view.state==="new"?a("compose"):view.state==="approval"?a("approve"):restart?a("restart"):a("resume")}</UiButton>}
          {view.storyRevision && <StoryEntry study={view.study} revision={view.storyRevision} shared={false} automatic={!!initialStudy && !busy && !edition}/>}
          {view.page && view.revision && <><UiStudyPage page={view.page} preserveFragment/>
            <UiButton variant="primary" disabled={busy} onClick={()=>void submit({op:"publish",study:view.study,revision:view.revision!})}>{a("publish")}</UiButton></>}
        </UiStack>
      </UiSection></UiSheet>}
      {view?.kind==="spec" && <UiSheet>
        <UiSection>
          {view.stories && <StoryEntry study={view.studyId} shared={!team} automatic={!advice && !edition}/>}
          <UiStudyPage key={jump} page={view.page} initialSlide={jump?index:target??index} preserveFragment onDrill={detail?token=>{
            const link=team?undefined:window.location.hash.slice(1);
            showDetail(undefined);
            void detail(token,link).then(items=>{
              if(!team && window.location.hash.slice(1)!==link)return;
              if(items)showDetail(items);else say("error");
            }).catch(()=>say("error"));
          }:undefined}/>
        </UiSection>
        {detailRows && <UiSection title={a("mentions")}><UiStack>
          {detailRows.length?detailRows.map((item,i)=><UiNotice key={i}>{item.network} · {item.date} {team?item.author:""} {item.text}</UiNotice>):<UiNotice>{a("empty")}</UiNotice>}
          <UiButton onClick={()=>showDetail(undefined)}>{a("close")}</UiButton>
        </UiStack></UiSection>}
        <UiSection><UiChipRow>
          <UiButton disabled={busy} onClick={()=>void download("pdf")}>{t("pdf")}</UiButton>
          <UiButton disabled={busy} onClick={()=>void download("pptx")}>{t("pptx")}</UiButton>
        </UiChipRow></UiSection>
      </UiSheet>}
      {reader && current && <UiSheet>
        <UiSection>
          <UiPresentation key={(preview?.revision??"edition")+jump} srcDoc={reader.html} personal={!team} share={!preview && team?()=>document.getElementById("recipient")?.focus():undefined} title={t("online")} index={index} onPage={go} count={reader.pages.length}
            words={{previous:t("previous"),next:t("next"),position:t("position",{page:index+1,total:reader.pages.length}),error:t("error")}}/>
        </UiSection>
        <UiSection title={current.title}>
          <UiStack>{current.text.map((line,i)=><p key={i}>{line}</p>)}
            {current.links?.map(link=><UiLinkButton external key={link.url} href={link.url}>{link.network} · {link.date} ↗</UiLinkButton>)}
          </UiStack>
        </UiSection>
        {!preview && current.links && <UiSection><UiChipRow>
          <UiButton disabled={busy} onClick={()=>void download("pdf")}>{t("pdf")}</UiButton>
          {reader.hasPresentation && <UiButton disabled={busy} onClick={()=>void download("pptx")}>{t("pptx")}</UiButton>}
          {clip && <UiButton disabled={busy||clip.state==="rendering"} onClick={()=>clip.state==="ready"?
            movie?setMovie(undefined):void download("clip"):void submit({op:"clip",publicationStudy,source:clip.source,voice})}>
            {t(movie?"closeClip":clip.state==="rendering"?"renderingClip":"clip")}</UiButton>}
        </UiChipRow></UiSection>}
        {!preview && clip && <UiSection>
          {clip.state==="rendering" && <UiNotice>{t("clipPending")}</UiNotice>}
          {clip.state==="failed" && <UiNotice tone="warning">{t("clipFailed")}</UiNotice>}
          {clip.canVoice && (clip.state==="idle"||clip.state==="failed") &&
            <UiSwitch checked={voice} onChange={setVoice} disabled={busy} label={t("clipVoice")}/>}
          {movie && <UiStudyVideo src={movie} label={t("clip")}/>}
        </UiSection>}
      </UiSheet>}
      {team && preview && <Draft key={preview.revision} view={preview} busy={busy} submit={submit}/>}
      {team && view && ["offer","preview","unavailable"].includes(view.kind) &&
        <UiChipRow><UiButton disabled={busy} onClick={()=>void submit({op:"catalog"})}>{t("back")}</UiButton></UiChipRow>}
      {team && view?.kind==="reader" && current?.links && !view.hasPresentation &&
        <UiNotice tone="warning">{t("presentationPending")}</UiNotice>}
      {team && (view?.kind==="reader" || view?.kind==="spec") && <UiSheet><UiSection title={t("sharing")}>
        <UiStack>
          <UiField label={t("recipient")} hint={t("expires")} htmlFor="recipient">
            <UiTextInput id="recipient" disabled={busy} type="email" maxLength={254} value={email}
              onChange={value=>{setEmail(value);setLink("");say(null);}}/>
          </UiField>
          {clip?.state==="ready" && <UiSwitch checked={includeClip} disabled={busy}
            onChange={v=>{setIncludeClip(v);setLink("");}} label={t("includeClip")}/>}
          <UiChipRow>
            <UiButton variant="primary" disabled={busy||!email} onClick={()=>void submit({op:"share",publicationStudy,email,...(clip?.state==="ready"&&includeClip?{clip:clip.source}:{})})}>{t("share")}</UiButton>
            <UiButton disabled={busy||!email} onClick={()=>void submit({op:"revoke",publicationStudy,email})}>{t("revoke")}</UiButton>
          </UiChipRow>
          {link && <UiButton onClick={()=>void copy()}>{t("copy")}</UiButton>}
          <UiChipRow><UiButton variant="danger" disabled={busy} onClick={()=>void submit({op:"withdraw",publicationStudy})}>{t("withdraw")}</UiButton></UiChipRow>
        </UiStack>
      </UiSection></UiSheet>}
      </UiStack>} />
      {notice && <UiNotice tone={["copied","withdrawn","revoked"].includes(notice)?"success":"error"}>{t(notice)}</UiNotice>}
    </UiStack>
  </UiPage>;
}


function ChangeLog({study,initial,older}:{study:string;initial:ChatHistory;older?:OlderChanges}){
  const a=useTranslations("StudyAgent"), t=useTranslations("StudyExample");
  const [{changes,moreChanges},setHistory]=useState(initial);
  const [busy,setBusy]=useState(false);
  const [failed,setFailed]=useState(false);
  async function more(){
    const before=changes.at(-1)?.revision;
    if(!older || !before || busy)return;
    setBusy(true);
    setFailed(false);
    try{
      const page=await older(study,before);
      if(!page){setFailed(true);return;}
      setHistory({changes:[...changes,...page.changes],moreChanges:page.moreChanges});
    }catch{setFailed(true);}
    finally{setBusy(false);}
  }
  return <>
    {changes.map(({revision,person,tool})=>
      <UiNotice key={revision}>
        {a("chatChanges",{person,revision})} · {a(tool==="historias.lista"?"phase_lista":
          tool==="historias.guardar"?"phase_historias":tool==="hallazgos.guardar"?"phase_hallazgos":
          tool==="plan.proponer"?"phase_plan":tool==="exploracion.agregar"?"chatExploration":"chatPage")}
      </UiNotice>)}
    {failed && <UiNotice tone="warning">{t("error")}</UiNotice>}
    {moreChanges && older && <UiButton busy={busy} disabled={busy} onClick={()=>void more()}>{a("moreChanges")}</UiButton>}
  </>;
}

function Progress({steps,state}:{steps:NonNullable<Extract<OnlineView,{kind:"agent"}>["progress"]>;state:string}){
  const t=useTranslations("StudyAgent");
  const names=(status:string)=>steps.filter(s=>s.status===status).map(s=>t("phase_"+s.label,{n:s.number??0})).join(" · ");
  const now=names("current"),done=names("done"),pending=names("pending");
  return <UiStack>
    {now && <UiStep state={state==="running"?"working":state==="failed"?"failed":"paused"} title={now} detail={t("current")}/>}
    <UiProperties>
      {done && <UiProperty label={t("completed")}>{done}</UiProperty>}
      {pending && <UiProperty label={t("remaining")}>{pending}</UiProperty>}
    </UiProperties>
  </UiStack>;
}

function Draft({view,busy,submit}:{view:Extract<StudyView,{kind:"preview"}>;busy:boolean;submit:(cmd:StudyCommand)=>Promise<void>}){
  const t=useTranslations("StudyExample");
  const [edit,change]=useState(view.changes);
  const [open,toggle]=useState(false);
  const {study,revision}=view;
  return <UiSheet><UiSection title={t("preview",{n:view.number})}>
    <UiStack>
      {open?<UiStack narrow>
        <UiLabeledInput label={t("heading")} maxLength={92} value={edit.title} disabled={busy}
          onChange={title=>change({...edit,title})}/>
        <UiLabeledInput label={t("summary")} rows={3} maxLength={165} value={edit.summary} disabled={busy}
          onChange={summary=>change({...edit,summary})}/>
        <UiSwitch label={t("ink")} disabled={busy} checked={edit.accent==="ink"}
          onChange={checked=>change({...edit,accent:checked?"ink":"teal"})}/>
        {edit.chapters.map((chapter,i)=>{
          const update=(patch:Partial<typeof chapter>)=>change({...edit,chapters:edit.chapters.map((ch,j)=>i===j?{...ch,...patch}:ch)});
          return <UiStack key={i}>
            <strong>{t("chapter",{n:i+1})}</strong>
            <UiSelectField label={t("question",{n:i+1})} options={view.questions.map((label,k)=>({label,value:String(k)}))}
              value={String(chapter.question)} disabled={busy} onChange={value=>update({question:Number(value)})}/>
            <UiLabeledInput label={t("finding",{n:i+1})} rows={2} maxLength={115} value={chapter.finding}
              disabled={busy} onChange={finding=>update({finding})}/>
            {(["interpretation","contrast","limit"] as const).map(key=><UiLabeledInput key={key} rows={3}
              maxLength={{interpretation:205,contrast:160,limit:170}[key]} disabled={busy}
              label={t(key)} value={chapter[key]} onChange={v=>update({[key]:v})}/>)}
            {chapter.actions.map((a,j)=><UiStack key={j}>
              {(["test","how"] as const).map(key=><UiLabeledInput key={key} rows={2} disabled={busy}
                maxLength={key==="test"?65:150} label={t(key,{n:j+1})} value={a[key]}
                onChange={value=>update({actions:chapter.actions.map((item,k)=>j===k?{...item,[key]:value}:item)})}/>)}
            </UiStack>)}
          </UiStack>;
        })}
        <UiChipRow>
          <UiButton variant="primary" disabled={busy} onClick={()=>void submit({op:"edit",study,revision,changes:edit})}>{t("save")}</UiButton>
          <UiButton disabled={busy} onClick={()=>{change(view.changes);toggle(false);}}>{t("cancel")}</UiButton>
        </UiChipRow>
      </UiStack>:<UiChipRow>
        <UiButton disabled={busy} onClick={()=>toggle(true)}>{t("edit")}</UiButton>
        <UiButton variant="primary" busy={busy} disabled={busy} onClick={()=>void submit({op:"publish",study,revision})}>{t("publishRevision")}</UiButton>
      </UiChipRow>}
    </UiStack>
  </UiSection></UiSheet>;
}
