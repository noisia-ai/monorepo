import {after} from "next/server";
import {pool} from "@/lib/db";
import {readyStudy} from "@noisia/db/agent-platform";
import {clientPause} from "@noisia/db/study-agent";
import {revalidatePath} from "next/cache";
import {studyChat,studyChatEnabled,cleanStudyChats} from "@/lib/agent-tools/study-chat";
import {managedSettings} from "@/lib/agent-tools/managed-transport";
import {notFound} from "next/navigation";
import {getLocale} from "next-intl/server";
import {deliverStudy} from "@/lib/study-preview/delivery";
import {requireBrandSection} from "@/lib/auth/app-guards";
import {canApproveAnalysis} from "@/lib/auth/roles";
import {command,reportStudyFailure} from "@/lib/study-preview/publication";
import {OnlineStudy} from "@/components/OnlineStudy";

export const dynamic = "force-dynamic";

async function scope(slug:string){
  const {brand,session,navigation}=await requireBrandSection(slug, "deliverables");
  if(!brand.workspace)notFound();
  return {user:session.appUser,s:{workspace:brand.workspace.id,brand:brand.id,organization:brand.organizationId,
    actor:session.appUser.id,team:navigation.audience==="team" && canApproveAnalysis(session.appUser.primaryRole)}};
}

export default async function Page({params}:{params:Promise<{slug:string}>}){
  const {slug}=await params;
  const {s}=await scope(slug);
  const {team}=s;
  let budget:number|undefined;
  if(await studyChatEnabled(s)){
    try{budget=managedSettings(team?"estudio":"cliente").cents;}catch{/* Missing configuration does not disable the reader. */}
  }
  const pause=budget && team?await clientPause(pool,s).catch(()=>null):null;
  async function ready(){
    "use server";
    const {s:current}=await scope(slug);
    return current.team && await studyChatEnabled(current) && await readyStudy(pool,current);
  }
  async function release(){
    "use server";
    const {s:current}=await scope(slug);
    if(pause && current.team && await studyChatEnabled(current) && managedSettings("cliente").cents===budget){
      await clientPause(pool,current,pause);
      revalidatePath(`/brands/${slug}/studies/online`);
    }
  }
  async function ask(raw:unknown){
    "use server";
    const {s,user}=await scope(slug);
    try{
      const actor={id:user.id,status:user.status,organizationId:user.organizationId,primaryRole:user.primaryRole,userType:user.userType};
      after(()=>cleanStudyChats().catch(()=>{}));
      return await studyChat(s,actor,await getLocale()==="es-MX"?"es-MX":"en-US",raw);
    }catch{return null;}
  }
  async function act(raw:unknown){
    "use server";
    const input=command.safeParse(raw);
    if(!input.success)return null;
    const {s:actor}=await scope(slug);
    try{
      const view = await deliverStudy(actor,input.data,await getLocale()==="es-MX"?"es-MX":"en-US");
      if(view?.kind==="offer") return {kind:view.kind,study:view.study,offer:view.offer,paused:view.paused};
      return view;
    }catch(error){return reportStudyFailure(error,input.data.op,actor.team);}
  }
  return <OnlineStudy ready={team && budget?ready:undefined} release={pause?release:undefined} key={slug} team={team} act={act} ask={budget?ask:undefined}/>;
}
