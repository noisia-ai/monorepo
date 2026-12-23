"use server";

import {reviewManagedBrief} from "@noisia/db";
import {z} from "zod";
import {getAuthenticatedAppUser} from "@/lib/auth/session";
import {pool} from "@/lib/db";
import {getLocale,getTranslations} from "next-intl/server";
import {briefChatAccess} from "@/lib/agent-tools/study-access";
import {sharedBriefQuestion} from "@/lib/agent-tools/brand-skills";
import {clientBrief,briefEnabled, briefSession, type BriefCommand} from "@/lib/agent-tools/brief-session";

export async function reviewAction(engagement:string, input:BriefCommand){
  try{
    if(!briefEnabled()) return {error:"failure"} as const;
    const actor=(await getAuthenticatedAppUser())?.appUser;
    if(!actor || (input?.action==="confirm" && !await briefChatAccess(actor.organizationId))) return {error:"failure"} as const;
    const result=await reviewManagedBrief(pool,actor.id,z.string().uuid().parse(engagement),row=>briefSession(row,input));
    return {result};
  }catch(error){
    return {error:error instanceof Error && error.message==="revision_cambio"?"conflict":"failure"} as const;
  }
}

export async function askSharedBrief(engagement:string,raw:unknown){
  try{
    const actor=(await getAuthenticatedAppUser())?.appUser;
    if(!briefEnabled() || !actor || actor.userType!=="client" || !await briefChatAccess(actor.organizationId))return null;
    const id=z.string().uuid().parse(engagement);
    const input=z.object({key:z.string().uuid(),text:z.string().trim().min(1).max(1500),
      token:z.string().regex(/^brief=[\w-]{43}$/),resume:z.literal(false)}).strict().parse(raw);
    const translate=await getTranslations("Briefs");
    const load=()=>reviewManagedBrief(pool,actor.id,id,async row=>({result:await clientBrief(row,"#"+input.token,translate)}));
    const chat=await getTranslations("StudyExample.chat");
    const messages=await getTranslations("BriefReview");
    return await sharedBriefQuestion(load,input,actor.primaryRole,await getLocale(),chat("briefMissing"),async draft=>{
      await reviewManagedBrief(pool,actor.id,id,async row=>briefSession(row,{action:"open",link:"#"+input.token},draft));
    },messages("reviewChange"));
  }catch{return null;}
}
