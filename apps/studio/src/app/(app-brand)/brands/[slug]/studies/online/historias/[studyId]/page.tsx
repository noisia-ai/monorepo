import { requireBrandSection } from "@/lib/auth/app-guards";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { studyPublication } from "@noisia/db/study-publication";
import { StoryRedirect } from "@/components/StudyReading";
import { pool } from "@/lib/db";
import { composerEnabled } from "@/lib/study-agent/catalog";
import { publicStudyId } from "@/lib/study-agent/stories";
import { storyPath } from "@/lib/study-stories/navigation";
import { scope } from "../../scope";

export const dynamic = "force-dynamic";

// Previous links contained just the position. A shared token only exists in the fragment.
export default async function Page({params,searchParams}:{
  params: Promise<{slug:string;studyId:string}>;
  searchParams: Promise<{study?:string|string[];revision?:string|string[]}>;
}){
  const { slug, studyId:n }=await params;
  const { s }=scope(await requireBrandSection(slug, "deliverables"));
  if(!composerEnabled() || !/^[1-9]\d?$/.test(n))notFound();
  const path="/brands/"+encodeURIComponent(slug)+"/studies/online";
  const query=await searchParams;
  if(query.study!==undefined || query.revision!==undefined){
    const draft=z.object({study:z.string().uuid(),revision:z.string().regex(/^[1-9]\d{0,8}$/).transform(Number)}).safeParse(query);
    if(!s.team || !draft.success)notFound();
    redirect(storyPath(path,Number(n),draft.data));
  }
  async function latest(token?:string){
    "use server";
    const {s:actor}=scope(await requireBrandSection(slug, "deliverables"));
    if(actor.team!==s.team || actor.actor!==s.actor || (!actor.team && (typeof token!=="string" || !/^[\w-]{43}$/.test(token))))return;
    const release=await studyPublication(pool,actor,{op:"read",token:actor.team?undefined:token});
    if(release?.kind==="reader" && release.spec?.has_stories)
      return storyPath(path,Number(n),{study:publicStudyId(release.spec.study)});
  }
  if(s.team)redirect(await latest() ?? path+"?view=page");
  return <StoryRedirect key={path + "/" + n} latest={latest} />;
}
