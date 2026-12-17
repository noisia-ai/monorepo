import {createHash} from "node:crypto";
import {isDeepStrictEqual} from "node:util";
import {studyPublication,type PublicationScope} from "@noisia/db/study-publication";
import {availableStudies,editStudyDraft,readStudyDraft,reserveWriting,settleWriting,writingBudget} from "@noisia/db/study-revisions";
import {pool} from "@/lib/db";
import {featureEnabled} from "@/lib/business-features";
import {editable,editionSchema,prepareWriting,writeEdition,revise} from "./author";
import {measure} from "./evidence";
import {renderStudy} from "./render";
import {freezeStudy,present,type StudyCommand,type StudyView} from "./publication";
import {readingCopy} from "./continuous";
import {printStudy} from "./pdf";
import type {Language} from "./example";

type Reason=Extract<StudyView,{kind:"unavailable"}>["reason"];
const unavailable=(reason:Reason)=>({kind:"unavailable" as const,reason});
type DraftCommand=Extract<StudyCommand,{study:string}>;

export async function draft(s:PublicationScope,cmd:DraftCommand,locale:Language,rewrite?:{id:string;chapter:0|1|2}):Promise<StudyView>{
  const {study}=cmd;
  const record=await readStudyDraft(pool,s,study);
  if(!record)return unavailable("insufficient");
  const language=record.job?.language??locale;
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
      return draft(s,{op:"select",study},language);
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
    return {kind:"offer",study,offer,estimate:plan.estimate,paused:budget.paused};
  const key=process.env.ANTHROPIC_API_KEY;
  const body=JSON.stringify(plan.body);
  return writeEdition<string,StudyView>(facts,plan,{
    async dispatch(estimate){
      const job=await reserveWriting(pool,s,{study,language,cut:record.source.cut,estimate,
        pricing:plan.pricing,parent:rewrite?.id,resume:cmd.resume,previous:previousJob});
      if(!job)throw Object.assign(Error("reservation_conflict"),{code:"23505"});
      return job;
    },
    send:()=>fetch("https://api.anthropic.com/v1/messages",{
      method:"POST",redirect:"error",cache:"no-store",signal:AbortSignal.timeout(120000),
      headers:{"x-api-key":key,"anthropic-version":"2023-06-01","content-type":"application/json"},body
    }),
    async settle(job,result,charge){
      const receipt=result.kind==="unknown"?null:result.kind==="unused"?
        {charge:0,model:plan.pricing.model,unused:true,status:result.status}:
        {charge:charge!,model:result.model,request:result.request,usage:result.usage,pricing:plan.pricing};
      let version=null;
      if(result.kind==="written"){
        try{version={document:result.value,manifest:renderStudy(facts,result.value).manifest};}
        catch(error){
          await settleWriting(pool,s,study,job,receipt,null);
          throw error;
        }
      }
      const saved=await settleWriting(pool,s,study,job,receipt,version);
      if(saved)return draft(s,{op:"select",study},language);
      return unavailable(result.kind==="unknown"?"unknown":result.kind==="unused"?"refused":
        result.kind==="billed"?"invalid":"changed");
    }
  });
}

export async function deliverStudy(s:PublicationScope,cmd:StudyCommand,language:Language):Promise<StudyView>{
  if(!s.team && ((cmd.op!=="read" && cmd.op!=="download") || !cmd.token))return null;
  if("study" in cmd)return draft(s,cmd,language);
  if(cmd.op==="download"){
    const result=await studyPublication(pool,s,{op:"read",token:cmd.token,download:cmd.format??"pdf"});
    if(result?.kind!=="reader" || !result.file || !present(result))return null;
    return {kind:"download",format:cmd.format??"pdf",file:result.file.toString("base64")};
  }
  const view=present(await studyPublication(pool,s,cmd));
  if(view?.kind==="empty" && s.team)return {kind:"catalog",studies:await availableStudies(pool,s)};
  return view?.kind==="reader"?{...view,html:readingCopy(view.html)}:view;
}
