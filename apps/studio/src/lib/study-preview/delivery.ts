import {createHash} from "node:crypto";
import {isDeepStrictEqual} from "node:util";
import {studyPublication,type PublicationScope} from "@noisia/db/study-publication";
import {availableStudies,editStudyDraft,readStudyDraft,reserveWriting,settleWriting} from "@noisia/db/study-revisions";
import {pool} from "@/lib/db";
import {featureEnabled} from "@/lib/business-features";
import {editable,editionSchema,prepareWriting,readWriting,revise} from "./author";
import {measure} from "./evidence";
import {renderStudy} from "./render";
import {freezeStudy,present,type StudyCommand,type StudyView} from "./publication";
import {printStudy} from "./pdf";
import type {Language} from "./example";

type Reason=Extract<StudyView,{kind:"unavailable"}>["reason"];
const unavailable=(reason:Reason)=>({kind:"unavailable" as const,reason});
type DraftCommand=Extract<StudyCommand,{study:string}>;

async function draft(s:PublicationScope,cmd:DraftCommand,locale:Language):Promise<StudyView>{
  const {study}=cmd;
  const record=await readStudyDraft(pool,s,study);
  if(!record)return unavailable("insufficient");
  const language=record.job?.language??locale;
  let facts;
  try{facts=measure(record.source,language);}catch{return unavailable("insufficient");}
  const previous=record.version;
  if(previous){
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
      const pdf=await printStudy(reader);
      return present(await studyPublication(pool,s,{op:"publish",version:{id:previous.id,pdf},edition}));
    }
    return {kind:"preview",study,revision:previous.id,number:previous.revision,reader,changes:editable(doc)};
  }
  if(record.job)return unavailable("reserved");
  if(cmd.op!=="select" && cmd.op!=="write")return null;
  if(!await featureEnabled("studies",s.organization) || !process.env.ANTHROPIC_API_KEY)return unavailable("configuration");
  let plan;
  try{plan=prepareWriting(facts,process.env);}catch{return unavailable("configuration");}
  const offer=createHash("sha256").update(JSON.stringify([study,facts.digest,plan])).digest("hex");
  if(cmd.op==="select" || offer!==cmd.offer || plan.paused)
    return {kind:"offer",study,offer,estimate:plan.estimate,paused:plan.paused};
  const job=await reserveWriting(pool,s,{study,language,cut:record.source.cut,estimate:plan.estimate,pricing:plan.pricing});
  if(!job)return unavailable("reserved");
  let receipt=null,version=null;
  try{
    const response=await fetch("https://api.anthropic.com/v1/messages",{
      method:"POST",redirect:"error",cache:"no-store",signal:AbortSignal.timeout(120000),
      headers:{"x-api-key":process.env.ANTHROPIC_API_KEY,"anthropic-version":"2023-06-01","content-type":"application/json"},
      body:JSON.stringify(plan.body)
    });
    if(response.ok){
      const result=readWriting(facts,plan,await response.json());
      receipt=result.receipt;
      if(result.edition)version={document:result.edition,manifest:renderStudy(facts,result.edition).manifest};
    }
  }catch{/* An ambiguous delivery stays reserved. No automatic retry. */}
  const saved=await settleWriting(pool,s,study,job,receipt,version);
  return saved?draft(s,{op:"select",study},language):unavailable(receipt?"invalid":"reserved");
}

export async function deliverStudy(s:PublicationScope,cmd:StudyCommand,language:Language):Promise<StudyView>{
  if(!s.team && ((cmd.op!=="read" && cmd.op!=="download") || !cmd.token))return null;
  if("study" in cmd)return draft(s,cmd,language);
  if(cmd.op==="download"){
    const result=await studyPublication(pool,s,{op:"read",token:cmd.token,download:true});
    if(result?.kind!=="reader" || !result.pdf || !present(result))return null;
    return {kind:"download",file:result.pdf.toString("base64")};
  }
  const view=present(await studyPublication(pool,s,cmd));
  if(view?.kind==="empty" && s.team)return {kind:"catalog",studies:await availableStudies(pool,s)};
  return view;
}
