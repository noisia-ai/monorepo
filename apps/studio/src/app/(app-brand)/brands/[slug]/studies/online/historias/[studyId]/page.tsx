import { requireBrandSection } from "@/lib/auth/app-guards";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { studyPublication } from "@noisia/db/study-publication";
import { StoryRedirect } from "@/components/StudyReading";
import { pool } from "@/lib/db";
import { composerEnabled } from "@/lib/study-agent/catalog";
import { publicStudyId } from "@/lib/study-agent/stories";
import { availableStudies } from "@noisia/db/study-revisions";
import { legacyStoryTarget, storyPath } from "@/lib/study-stories/navigation";
import { scope } from "../../scope";

export const dynamic = "force-dynamic";

// Previous links contained just the position. A shared token only exists in the fragment.
export default async function Page({params,searchParams}:{
  params: Promise<{slug:string;studyId:string}>;
  searchParams: Promise<{study?:string|string[];revision?:string|string[];published?:string|string[]}>;
}){
  const { slug, studyId:n }=await params;
  const { s }=scope(await requireBrandSection(slug, "deliverables", searchParams, ["studies", "online", "historias", n]));
  if(!composerEnabled() || !/^(?:[1-9]\d?|[a-f0-9]{32})$/.test(n))notFound();
  const path="/brands/"+encodeURIComponent(slug)+"/studies/online";
  const query=await searchParams;
  if(query.study!==undefined || query.revision!==undefined){
    const draft=z.object({study:z.string().uuid(),revision:z.string().regex(/^[1-9]\d{0,8}$/).transform(Number)}).safeParse(query);
    if(!s.team || !draft.success || n.length > 2 || query.published !== undefined)notFound();
    redirect(storyPath(path,Number(n),draft.data));
  }
  if (Array.isArray(query.published) || (!s.team && query.published !== undefined)) notFound();
  const target = legacyStoryTarget(n, s.team && n.length <= 2 ? await availableStudies(pool,s) : [], query.published);
  if (!target) notFound();
  const {position,study,storyId} = target;
  if (s.team && !study && !storyId) redirect(path+"?chooseStory="+position);
  async function latest(token?:string){
    "use server";
    const {s:actor}=scope(await requireBrandSection(slug, "deliverables"));
    if(actor.team!==s.team || actor.actor!==s.actor || (!actor.team && (typeof token!=="string" || !/^[\w-]{43}$/.test(token))))return;
    const release=await studyPublication(pool,actor,{op:"read",study,storyId,token:actor.team?undefined:token});
    if(release?.kind==="reader" && release.spec?.has_stories)
      return storyPath(path,position,{study:publicStudyId(release.spec.study)});
  }
  if(s.team) {
    const page = new URLSearchParams({view:"page",fromStory:String(position)});
    if(study) page.set("published",study);
    if(storyId) page.set("story",storyId);
    redirect(await latest() ?? path+"?"+page);
  }
  return <StoryRedirect key={path + "/" + n} latest={latest} />;
}
