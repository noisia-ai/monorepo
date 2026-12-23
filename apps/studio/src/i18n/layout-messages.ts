import {gzipSync} from "node:zlib";
import type {AbstractIntlMessages} from "next-intl";
import {isInternalRole} from "../lib/auth/roles";
import type {AppLocale} from "./locales";
import {readerMessages} from "./reader-messages";

export type Audience = {userType:string; primaryRole:string};
const shell=["Boards","BrandQuestions","TopicsV4","App","UiSystem","Session","Controls","Nav","Unauthorized","ClientWorkspaceEntry"];
const study=["StudyAgent","StudyPages","Studies","StudyExample","BrandQuestions","ConversationExport"];
const operations=["BrandProgress","BrandContextPreparation","ClientProcessing","ClientBrandContextProcessing",
  "Mfp","StudyLabeling","StudyStance","Listening","LabelingStudySettings","ClassicProcessingPolicy","AdminActions"];
const scopes={
  root:["App","Controls","Session","Unauthorized","Nav","UiSystem"],
  workspace:[...shell,...study,"StudyPage","SignalV2","Listening","Mfp"],
  brand:[...shell,"StudyPage","BrandProgress","Briefs","BriefReview","Engagements"],
  settings:[...shell,...operations,"BrandAccess","BrandOs","BrandDetail","BrandEdit","CompetitorManager",
    "KnowledgeBaseManager","Team","AccountFeatures","ConnectorStatus","ContinuousIngestion"],
  sources:[...shell,"SourceDiscovery","ClientBrandContextProcessing","Listening","LabelingStudySettings","StudyLabeling","StudyStance",
    "SignalV2","ConversationExport","ImportReceipts","SearchSpaces","ConnectorStatus","BrandOs"],
  studies:[...shell,...operations,...study,"AnalysisReview","StudyPage","StudyStories","Engagements","Briefs","BriefReview","SignalV2","NewStudy","NewStudyPage"],
};
export type Scope = keyof typeof scopes | "all";

function subset(all:AbstractIntlMessages,scope:Scope){
  if(scope==="all")return all;
  const selected=Object.fromEntries(Object.entries(all).filter(([k])=>scopes[scope].includes(k)));
  if(["settings","studies","sources"].includes(scope) && typeof all.AdminWorkspace==="object"){
    const {data,topics={},brandOs={},reports={}}=all.AdminWorkspace;
    const fields=(node:AbstractIntlMessages|string|undefined,skip:string[])=>
      typeof node==="object"?Object.fromEntries(Object.entries(node).filter(([k])=>!skip.includes(k))):{};
    const common=Object.fromEntries(Object.entries(all.AdminWorkspace).filter(([name])=>
      ["actions","states","feedback","loading","a11y"].includes(name)));
    if(scope==="settings")selected.AdminWorkspace={...common,brandOs,topics,
      data:typeof data==="object"?{corpusEmbeddings:data.corpusEmbeddings??{}}:{}};
    if(scope==="studies")selected.AdminWorkspace={...common,reports};
    if(scope==="sources"){
      selected.AdminWorkspace={...common,topics:fields(topics,["consolidation","definedInterestDecision","preparation","computation"]),
        data:fields(data,["discoveryReview","semanticReview"])};
      selected.SignalV2=fields(selected.SignalV2,["monthlyInsights","triggersBarriers","topicsNarratives","finishedStudies","cards"]);
    }
  }
  return selected;
}

// Use the actor already authorized by the layout. No session refresh, public
// chunk, browser request or cache shared between users.
export async function layoutMessages(scope:Scope,user:Audience|undefined,
  team:()=>Promise<AbstractIntlMessages>,fallback:()=>Promise<AbstractIntlMessages>,locale:AppLocale="en-US"){
  const pack=(messages:AbstractIntlMessages)=>gzipSync(JSON.stringify(subset(messages,scope))).toString("base64");
  if(user?.userType==="noisia_internal" && isInternalRole(user.primaryRole)){
    try { return pack(await team()); }
    catch { /* Resolve only the public leaves if the team dictionary is unavailable. */ }
  }
  return pack(readerMessages(await fallback(),locale));
}
