import {notFound} from "next/navigation";
import {getLocale} from "next-intl/server";
import {studyPublication} from "@noisia/db/study-publication";
import {pool} from "@/lib/db";
import {requireBrandSection} from "@/lib/auth/app-guards";
import {canApproveAnalysis} from "@/lib/auth/roles";
import {command,freezeExample,present} from "@/lib/study-preview/publication";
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
    const cmd=input.data;
    if(!actor.team && (cmd.op!=="read" || !cmd.token))return null;
    try{
      const request=cmd.op==="publish"?{op:"publish" as const,
        edition:freezeExample(await getLocale()==="es-MX"?"es-MX":"en-US",cmd.theme)}:cmd;
      return present(await studyPublication(pool,actor,request));
    }catch{return null;}
  }
  return <OnlineStudy key={slug} team={team} act={act}/>;
}
