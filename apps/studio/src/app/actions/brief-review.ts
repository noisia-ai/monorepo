"use server";

import {reviewManagedBrief} from "@noisia/db";
import {z} from "zod";
import {getAuthenticatedAppUser} from "@/lib/auth/session";
import {pool} from "@/lib/db";
import {briefEnabled, briefSession, type BriefCommand} from "@/lib/agent-tools/brief-session";

export async function reviewAction(engagement:string, input:BriefCommand){
  try{
    if(!briefEnabled()) return {error:"failure"} as const;
    const actor=(await getAuthenticatedAppUser())?.appUser;
    if(!actor) return {error:"failure"} as const;
    const result=await reviewManagedBrief(pool,actor.id,z.string().uuid().parse(engagement),row=>briefSession(row,input));
    return {result};
  }catch(error){
    return {error:error instanceof Error && error.message==="revision_cambio"?"conflict":"failure"} as const;
  }
}
