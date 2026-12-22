import {createHash} from "node:crypto";
import {isDeepStrictEqual} from "node:util";
import {after} from "next/server";
import {compileClip} from "./clip";
import {renderClip} from "./clip-render";
import {voiceConfig,narration,recordVoice} from "./clip-voice";
import {clipStep,studyPublication,type PublicationScope} from "@noisia/db/study-publication";
import {availableStudies,editStudyDraft,readStudyDraft,reserveWriting,correctWriting,settleWriting,writingBudget} from "@noisia/db/study-revisions";
import {pool} from "@/lib/db";
import {featureEnabled} from "@/lib/business-features";
import {editable,editionSchema,prepareWriting,writeEdition,revise,writingDiagnostics,rejectionRule,type Violation} from "./author";
import {measure} from "./evidence";
import {renderStudy} from "./render";
import {freezeStudy,present,type StudyCommand,type StudyView} from "./publication";
import {readingCopy} from "./continuous";
import {linkedPage,publicStudyId} from "../study-agent/drill";
import {printStudy} from "./pdf";

type Reason=Extract<StudyView,{kind:"unavailable"}>["reason"];
const unavailable=(reason:Reason)=>({kind:"unavailable" as const,reason});
type DraftCommand=Extract<StudyCommand,{study:string}>;

export async function draft(s:PublicationScope,cmd:DraftCommand,rewrite?:{id:string;chapter:0|1|2}):Promise<StudyView>{
  if(!s.team)return null;
  const {study}=cmd;
  const rejected=(issues:Violation[]):StudyView=>({kind:"unavailable",reason:"invalid",
    problem:rejectionRule(issues),retry:rewrite?undefined:study});
  const record=await readStudyDraft(pool,s,study);
  if(!record)return unavailable("insufficient");
  const requested="language" in cmd?cmd.language:undefined;
  const language=(record.version?undefined:requested)??record.job?.language??record.defaultLanguage;
  let facts;
  try{facts=measure(record.source,language);}catch{return unavailable("insufficient");}
  const previous=record.version;
  if(rewrite && (previous?.id!==rewrite.id || !["select","write"].includes(cmd.op)))return unavailable("changed");
  if(previous && !rewrite){
    const doc=editionSchema.parse(previous.document);
    if("revision" in cmd && cmd.revision!==previous.id)return unavailable("changed");
    if(cmd.op==="edit"){
      const next=revise(facts,doc,cmd.changes);
      const {manifest}=renderStudy(facts,next);
      if(!await editStudyDraft(pool,s,study,previous.id,{document:next,manifest}))return unavailable("changed");
      return draft(s,{op:"select",study});
    }
    const built=renderStudy(facts,doc);
    if(!isDeepStrictEqual(built.manifest,previous.manifest))return unavailable("changed");
    const edition=freezeStudy(built);
    const reader=present({kind:"reader",edition});
    if(reader?.kind!=="reader")return null;
    if(cmd.op==="publish"){
      const files=await printStudy(reader);
      return present(await studyPublication(pool,s,{op:"publish",version:{id:previous.id,...files,source:edition.fingerprint},edition}));
    }
    return {kind:"preview",study,revision:previous.id,number:previous.revision,reader:{...reader,html:readingCopy(reader.html)},questions:facts.questions,changes:editable(doc)};
  }
  if(record.job?.status==="dispatched" || record.job?.status==="unknown")return unavailable("unknown");
  if(cmd.op!=="select" && cmd.op!=="write")return null;
  if(!await featureEnabled("studies",s.organization) || !process.env.ANTHROPIC_API_KEY)return unavailable("configuration");
  let plan;
  try{plan=prepareWriting(facts,process.env,rewrite && previous?{chapter:rewrite.chapter,parent:editionSchema.parse(previous.document)}:undefined);}catch{return unavailable("configuration");}
  const previousJob=record.job?.job;
  const budget=writingBudget(record.budget,plan.estimate,plan.pricing.cap);
  if(!budget.possible)return unavailable("hardLimit");
  const offer=createHash("sha256").update(JSON.stringify([study,facts.digest,plan,record.budget,previousJob])).digest("hex");
  if(cmd.op==="select" || offer!==cmd.offer || cmd.resume!==budget.paused)
    return {kind:"offer",study,language,offer,estimate:plan.estimate,paused:budget.paused,problem:rejectionRule(record.job?.violations)};
  const key=process.env.ANTHROPIC_API_KEY;
  return writeEdition<string,StudyView>(facts,plan,{
    async dispatch(estimate){
      const job=await reserveWriting(pool,s,{study,language,cut:record.source.cut,estimate,
        pricing:plan.pricing,parent:rewrite?.id,resume:cmd.resume,previous:previousJob});
      if(!job)throw Object.assign(Error("reservation_conflict"),{code:"23505"});
      return job;
    },
    async correct(job,result,charge,reserve,issues){
      const next=await correctWriting(pool,s,study,job,{charge,model:result.model,request:result.request,
        usage:result.usage,pricing:plan.pricing,violations:writingDiagnostics(issues)},reserve);
      return next?{next}:{done:rejected(issues)};
    },
    send:body=>fetch("https://api.anthropic.com/v1/messages",{
      method:"POST",redirect:"error",cache:"no-store",signal:AbortSignal.timeout(120000),
      headers:{"x-api-key":key,"anthropic-version":"2023-06-01","content-type":"application/json"},body:JSON.stringify(body)
    }),
    async settle(job,result,charge,issues){
      const receipt=result.kind==="unknown"?null:result.kind==="unused"?
        {charge:0,model:plan.pricing.model,unused:true,status:result.status}:
        {charge:charge!,model:result.model,request:result.request,usage:result.usage,pricing:plan.pricing,
          ...(result.kind==="billed"?{violations:writingDiagnostics(issues)}:{})};
      let version=null;
      if(result.kind==="written"){
        try{version={document:result.value,manifest:renderStudy(facts,result.value).manifest};}
        catch(error){
          await settleWriting(pool,s,study,job,receipt,null);
          throw error;
        }
      }
      const saved=await settleWriting(pool,s,study,job,receipt,version);
      if(saved)return draft(s,{op:"select",study});
      if(result.kind==="billed")return rejected(issues);
      return unavailable(result.kind==="unknown"?"unknown":result.kind==="unused"?"refused":"changed");
    }
  });
}

export async function deliverStudy(s:PublicationScope,cmd:StudyCommand):Promise<StudyView>{
  if(!s.team && ((cmd.op!=="read" && cmd.op!=="download") || !cmd.token))return null;
  if(cmd.op==="catalog")return {kind:"catalog",studies:await availableStudies(pool,s)};
  if("study" in cmd)return draft(s,cmd);
  if(cmd.op==="clip"||cmd.op==="clipStatus"){
    const {source}=cmd;
    const current=await studyPublication(pool,s,{op:"read",study:cmd.publicationStudy,clipSource:source});
    if(current?.kind!=="reader" || current.clip?.source!==source)return null;
    const {state}=current.clip;
    if(cmd.op==="clipStatus" || state==="ready" || state==="rendering")return {kind:"clipStatus",state};
    const reader=present(current);
    if(reader?.kind!=="reader")return null;
    const clip=compileClip(reader,current.edition.manifest);
    const voice=cmd.voice?voiceConfig():null;
    if(cmd.voice && (!voice || !await featureEnabled("studies",s.organization)))return null;
    const plan=voice?narration(clip,voice.price,voice.cap):null;
    const lease=await clipStep(pool,s,source,{op:"claim",voice:cmd.voice});
    if(!lease)return null;
    after(async()=>{
      try{
        const audio=voice && plan?await recordVoice(clip,plan,voice.send,async receipt=>{
          if(!await clipStep(pool,s,source,{op:"voice",lease,receipt}))throw Error("clip_changed");
        }):undefined;
        const file=await renderClip(clip,audio);
        await clipStep(pool,s,source,{op:"save",lease,file});
      }catch{
        await clipStep(pool,s,source,{op:"save",lease,file:null}).catch(()=>null);
      }
    });
    return {kind:"clipStatus",state:"rendering"};
  }
  // Only team members can open a publication by study. Client commands
  // always require the recipient's original grant, including for downloads.
  const result=cmd.op==="publication"
    ? await studyPublication(pool,s,{op:"read",study:cmd.publicationStudy,storyId:cmd.storyId,download:cmd.format})
    : cmd.op==="download"
    ? await studyPublication(pool,s,{op:"read",token:cmd.token,download:cmd.format??"pdf"})
    : cmd.op==="read"
    ? await studyPublication(pool,s,cmd)
    : await studyPublication(pool,s,{...cmd,study:cmd.publicationStudy});
  if(cmd.op==="download" || (cmd.op==="publication" && cmd.format)){
    if(result?.kind!=="reader" || !result.file)return null;
    if(result.edition.manifest.version!==3 && !present(result))return null;
    return {kind:"download",format:cmd.format??"pdf",file:result.file.toString("base64")};
  }
  if(result?.kind==="reader" && result.spec && cmd.op==="publication" && s.team){
    const {study,revision,page:raw,has_stories}=result.spec;
    const {page}=await linkedPage(pool,{...s,study,revision},raw);
    return page?{kind:"spec",page,studyId:publicStudyId(study),publicationStudy:study,stories:has_stories}:null;
  }
  const view=present(result);
  if(view?.kind==="empty" && s.team)return {kind:"catalog",studies:await availableStudies(pool,s)};
  if(view?.kind==="reader" && view.clip && s.team)view.clip.canVoice=!!voiceConfig() && !view.clip.voiceUsed;
  return view?.kind==="reader"?{...view,html:readingCopy(view.html)}:view;
}
