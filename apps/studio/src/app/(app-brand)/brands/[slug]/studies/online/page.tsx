import {after} from "next/server";
import {pool} from "@/lib/db";
import {availableStudies} from "@noisia/db/study-revisions";
import {readyStudy} from "@noisia/db/agent-platform";
import {clientPause} from "@noisia/db/study-agent";
import {revalidatePath} from "next/cache";
import {studyChat,studyChatEnabled,cleanStudyChats} from "@/lib/agent-tools/study-chat";
import {studyAccess} from "@/lib/agent-tools/study-access";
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

export default async function Page({params,searchParams}:{params:Promise<{slug:string}>;searchParams:Promise<{study?:string|string[];prepare?:string}>}){
  const {slug}=await params;
  const {s}=await scope(slug);
  const {team}=s;
  const {study,prepare}=await searchParams;
  let initialStudy:string|undefined;
  let catalog=false;
  if(team && study!==undefined){
    if(typeof study!=="string" || !command.safeParse({op:"select",study}).success)notFound();
    initialStudy=study;
  }else if(team && prepare==="1"){
    // Never pick the newest of several alternatives on the editor's behalf.
    const options=await availableStudies(pool,s);
    if(options.length===1 && !options[0]!.published)initialStudy=options[0]!.id;
    catalog=options.length>1;
  }
  const access=await studyChatEnabled(s) ? studyAccess(team) : undefined;
  const recipient=access?.release;
  const pause=recipient ? await clientPause(pool,s).catch(()=>null) : null;
  async function ready(){
    "use server";
    const {s:current}=await scope(slug);
    return current.team && await studyChatEnabled(current) && await readyStudy(pool,current);
  }
  async function release(){
    "use server";
    const {s:current}=await scope(slug);
    if(pause && recipient && current.team && await studyChatEnabled(current) && studyAccess(true).release===recipient){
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
      const view = await deliverStudy(actor,input.data);
      if(view?.kind==="offer") return {kind:view.kind,study:view.study,offer:view.offer,language:view.language,paused:view.paused,problem:view.problem};
      return view;
    }catch(error){return reportStudyFailure(error,input.data.op,actor.team);}
  }
  return <OnlineStudy catalog={catalog} initialStudy={initialStudy} ready={team && access?.ask?ready:undefined} release={pause?release:undefined} key={slug+":"+(catalog?"catalog":initialStudy)} team={team} act={act} ask={access?.ask?ask:undefined}/>;
}
