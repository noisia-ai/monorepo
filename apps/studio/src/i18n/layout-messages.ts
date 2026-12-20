import {gzipSync} from "node:zlib";
import type {AbstractIntlMessages} from "next-intl";
import {isInternalRole} from "../lib/auth/roles";
import {readerMessages} from "./reader-messages";

export type Audience = {userType:string; primaryRole:string};
const shell=["App","UiSystem","Session","Controls","Nav","Unauthorized","ClientWorkspaceEntry"];
const study=["StudyPages","Studies","StudyExample","BrandQuestions","ConversationExport"];
const operations=["BrandProgress","BrandContextPreparation","ClientProcessing","ClientBrandContextProcessing",
  "Mfp","StudyLabeling","StudyStance","Listening","LabelingStudySettings","ClassicProcessingPolicy","AdminActions"];
const scopes={
  root:shell,
  workspace:[...shell,...study,"SignalV2","TopicsV4","Listening","Briefs","BriefReview"],
  brand:[...shell,"BrandProgress","Briefs","BriefReview","BrandAccess","Engagements","Brands","BrandOs","BrandDetail","BrandEdit"],
  settings:[...shell,...operations,"BrandAccess","BrandOs","BrandDetail","BrandEdit","CompetitorManager",
    "KnowledgeBaseManager","Team","AccountFeatures","ConnectorStatus"],
  sources:[...shell,...operations,"ImportReceipts","SearchSpaces","ConnectorStatus","BrandOs","BrandEdit","AccountFeatures"],
  studies:[...shell,...operations,...study,"Engagements","Briefs","BriefReview","SignalV2","NewStudy","NewStudyPage"],
};
export type Scope = keyof typeof scopes | "all";

function subset(all:AbstractIntlMessages,scope:Scope){
  if(scope==="all")return all;
  const selected=Object.fromEntries(Object.entries(all).filter(([k])=>scopes[scope].includes(k)));
  if(["settings","studies","sources"].includes(scope) && typeof all.AdminWorkspace==="object"){
    const groups=Object.entries(all.AdminWorkspace).filter(([key])=>{
      if(key==="data")return scope==="sources";
      if(key==="brandOs")return scope==="settings";
      if(key==="topics")return scope!=="studies";
      return true;
    });
    selected.AdminWorkspace=Object.fromEntries(groups);
  }
  return selected;
}

// Use the actor already authorized by the layout. No session refresh, public
// chunk, browser request or cache shared between users.
export async function layoutMessages(scope:Scope,user:Audience|undefined,
  team:()=>Promise<AbstractIntlMessages>,fallback:()=>Promise<AbstractIntlMessages>){
  const pack=(messages:AbstractIntlMessages)=>gzipSync(JSON.stringify(subset(messages,scope))).toString("base64");
  if(user?.userType==="noisia_internal" && isInternalRole(user.primaryRole)){
    try { return pack(await team()); }
    catch { /* Resolve only the public leaves if the team dictionary is unavailable. */ }
  }
  return pack(readerMessages(await fallback()));
}
