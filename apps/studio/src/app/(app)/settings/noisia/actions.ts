"use server";

import {z} from "zod";
import {notFound} from "next/navigation";
import {requireAppUser} from "@/lib/auth/app-guards";
import {canConfigure,deployed} from "@/lib/business-features";
import {changeBusinessFeature,featureKeys,readBusinessSettings,readSpending,readUsage} from "@noisia/db/noisia-features";
import {changeSignalAutomaticProcessingV1,readSignalAutomaticProcessingSwitchesV1} from "@noisia/db/signal-automatic-processing";
import {pool} from "@/lib/db";

async function admin(){
  const {appUser}=await requireAppUser("/settings/noisia");
  if(!canConfigure(appUser))notFound();
  return appUser.id;
}

export async function loadSettings(){
  await admin();
  const {organizations,settings}=await readBusinessSettings(pool);
  return {organizations,settings,brands:await readSignalAutomaticProcessingSwitchesV1(pool),available:deployed()};
}

export async function loadUsage(page:number){
  await admin();
  const data=await readUsage(pool,page);
  return {data,initial:await readBusinessSettings(pool)};
}

const schema=z.object({
  organization:z.string().uuid().nullable(),feature:z.enum(featureKeys),enabled:z.boolean().nullable()
}).strict();
export async function saveSetting(value:unknown){
  const actor=await admin();
  const parsed=schema.safeParse(value);
  if(!parsed.success || !deployed()[parsed.data.feature])return false;
  try {
    await changeBusinessFeature(pool,actor,parsed.data);
    return true;
  } catch {return false;}
}

// Whether the engine processes a brand's new mentions by itself. One switch per brand.
const brand=z.object({workspace:z.string().uuid(),enabled:z.boolean()}).strict();
export async function saveBrandProcessing(value:unknown){
  const actor=await admin();
  const parsed=brand.safeParse(value);
  if(!parsed.success)return false;
  try {
    await changeSignalAutomaticProcessingV1(pool,{actor_user_id:actor,workspace_id:parsed.data.workspace,enabled:parsed.data.enabled});
    return true;
  } catch {return false;}
}

const paging=z.object({
  page:z.number().int().min(0).max(1_000_000),
  detail:z.object({organization:z.string().uuid().nullable(),month:z.string().regex(/^[12][0-9]{3}-(0[1-9]|1[0-2])$/u)}).strict().optional()
}).strict();
export async function spending(value:unknown){
  await admin();
  return readSpending(pool,paging.parse(value));
}
