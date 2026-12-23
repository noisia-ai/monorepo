"use server";

import { getAuthenticatedAppUser } from "@/lib/auth/session";
import { resolve as resolveScope } from "./scope";
import {planQuestion} from "../brand-skills";
import { enabled } from "./tools";
import { chapters } from "./read";
import { offer } from "./board-service";
import { ask } from "./service";

async function resolve(slug:string) {
  return resolveScope(slug,(await getAuthenticatedAppUser())?.appUser);
}

// Next checks Origin for Server Actions. A caller may choose a slug, never the tenant, role, budget or query.
export async function askBrand(data:unknown){
  const {state,answer,prose,aggregate,offer:save} = await ask(data,{resolve,offer,managed:planQuestion});
  return {state,answer,...(save?{offer:save}:{}),...(aggregate?{aggregate}:{}),...(prose?{prose}:{})};
}

export async function publishedChapter(slug:string,reference:string){
  if(!enabled() || !/^[a-f0-9]{64}$/u.test(reference))return null;
  const scope=await resolve(slug);
  if(!scope?.visible || scope.slug!==slug)return null;
  return chapters(await scope.source.published()).find(chapter=>chapter?.reference===reference)??null;
}
