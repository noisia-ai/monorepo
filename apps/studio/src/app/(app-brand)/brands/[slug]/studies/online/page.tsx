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
  return {workspace:brand.workspace.id,brand:brand.id,organization:brand.organizationId,
    actor:session.appUser.id,team:navigation.audience==="team" && canApproveAnalysis(session.appUser.primaryRole)};
}

export default async function Page({params}:{params:Promise<{slug:string}>}){
  const {slug}=await params;
  const {team}=await scope(slug);
  async function act(raw:unknown){
    "use server";
    const input=command.safeParse(raw);
    if(!input.success)return null;
    const actor=await scope(slug);
    try{
      return await deliverStudy(actor,input.data,await getLocale()==="es-MX"?"es-MX":"en-US");
    }catch(error){return reportStudyFailure(error,input.data.op,actor.team);}
  }
  return <OnlineStudy key={slug} team={team} act={act}/>;
}
