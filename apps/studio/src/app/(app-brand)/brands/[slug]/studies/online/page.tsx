import {z} from "zod";
import {ledger} from "@noisia/db/study-book/composition-units";
import {reviews} from "@noisia/db/study-book/composition-reviews";
import {revisionStore} from "@noisia/db/study-book/composition-revisions";
import {studyPublication} from "@noisia/db/study-publication";
import {composerEnabled} from "@/lib/study-agent/catalog";
import {context,schedule,shouldCompose} from "@/lib/study-agent/units";
import {sources} from "@/lib/study-agent/compose";
import {publish,safePage} from "@/lib/study-agent/publish";
import {linkedPage,drill} from "@/lib/study-agent/drill";
import {studyDocumentSchema} from "@/lib/study-spec/layers";
import {resolveDocument} from "@/lib/study-data/resolve";
import {digest} from "@/lib/agent-tools/contract";
import type {OnlineView} from "@/components/OnlineStudy";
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
  async function ask(raw:unknown,selected?:string){
    "use server";
    const {s,user}=await scope(slug);
    try{
      const actor={id:user.id,status:user.status,organizationId:user.organizationId,primaryRole:user.primaryRole,userType:user.userType};
      after(()=>cleanStudyChats().catch(()=>{}));
      return await studyChat(s,actor,await getLocale()==="es-MX"?"es-MX":"en-US",raw,selected);
    }catch{return null;}
  }
  async function detail(token:string,link?:string){
    "use server";
    try{
      const {s}=await scope(slug);
      return await drill(pool,s,token,link);
    }catch{return undefined;}
  }
  async function act(raw:unknown):Promise<OnlineView>{
    "use server";
    const {s:actor,user}=await scope(slug);
    const input=z.union([command,z.object({op:z.literal("unit"),study:z.string().uuid(),
      request:z.enum(["start","approve","continue","dismiss"]),expected:z.string().length(64),reason:z.string().trim().min(1).max(300).optional()}).strict()]).safeParse(raw);
    if(!input.success)return null;
    const cmd=input.data;
    try{
      if("study" in cmd){
        if(!actor.team)return null;
        const bound={...actor,study:cmd.study},book=ledger(pool,bound);
        if(await shouldCompose(book.legacy)){
          const who={id:user.id,status:user.status,organizationId:user.organizationId,primaryRole:user.primaryRole,userType:user.userType};
          const prior=(await book.state()).at(-1);
          const ctx=context(pool,bound,who,prior?.language??(await getLocale()==="es-MX"?"es-MX":"en-US"));
          const store=revisionStore(pool,bound);

          const head=await store.read();
          const stamp=digest([bound,prior?.key,prior?.status,head?.id]);
          if(cmd.op==="publish"){
            try{
              const result=await publish(ctx,cmd.revision);
              if(result.kind==="changed")return result;
              return {kind:"done",reviewUnavailable:result.reviewUnavailable};
            }catch(error){
              if(error instanceof Error && error.message==="publication_exists")return {kind:"publication_exists"};
              if(!(error instanceof Error) || !["review_cap","review_required"].includes(error.message))throw error;
            }
          }else if(cmd.op==="unit"){
            if(cmd.expected!==stamp)return null;
            if(cmd.request==="dismiss"){
              if(!head || !cmd.reason)return null;
              await reviews(pool,bound).dismiss(head.revision,cmd.reason);
            }else if(cmd.request==="continue" && prior?.instruction==="review-publication"){
              await book.resumePublication(prior.key);
            }else await schedule(pool,ctx,{request:cmd.request,expected:prior?.key});
          }else if(cmd.op==="select"){
            if(prior)await schedule(pool,ctx,{request:"wake",expected:prior.key});
          }else return null;
          const history=await book.state(),last=history.at(-1);
          const done=last?.name==="listo" && last.status==="done";
          const doc=studyDocumentSchema.safeParse(head?.document);
          const state=last?.status==="done"&&!done?"running":last?.status??"new";
          const pending=done?[...new Set([...history.flatMap(row=>row.pending??[]),...(head?.pending??[]),
            ...(head?.suggestions?.length?["sugerencia"]:[])])]:[];
          const agent={pending,kind:"agent" as const,study:cmd.study,state,late:!!last?.late,eta:last?.eta_seconds??0,
            step:last?.name,expected:digest([bound,last?.key,last?.status,head?.id])};
          if(last?.status==="approval" && head){
            const draft=head.document as import("@/lib/study-agent/compose").Draft;
            const summary=last.name==="plan"?draft.plan.questions.map(q=>q.text):last.name==="lista"?
              draft.story_list?.items.map(item=>item.question):Object.values(draft.findings?.three??{});
            return {...agent,summary};
          }
          if(last?.status==="failed" && head){
            const issues=await reviews(pool,bound).open(head.revision);
            return {...agent,summary:issues,high:issues.length>0};
          }
          if(!done || !head || !doc.success)return agent;
          const issues=await reviews(pool,bound).open(head.revision);
          const ready={...agent,summary:issues,high:issues.length>0};
          try{
            const {refs,theme}=await sources(ctx,doc.data,"client");
            const page=safePage(resolveDocument(doc.data,refs,{role:"client",theme,locale:doc.data.edition.language}).page);
            return {...ready,page,revision:head.id};
          }catch{return {...ready,pending:[...new Set([...pending,"revision_incompleta"])]};}
        }
      }
      if(cmd.op==="unit")return null;
      if(composerEnabled() && (cmd.op==="read" || cmd.op==="download")){
        const result=await studyPublication(pool,actor,{op:"read",token:cmd.token});
        if(result?.kind==="reader" && result.spec){
          if(cmd.op==="download"){
            const format=cmd.format??"pdf";
            if(format==="clip")return null;
            const file=await studyPublication(pool,actor,{op:"read",token:cmd.token,download:format,expectedRevision:result.spec.revision});
            return file?.kind==="reader" && file.file?{kind:"download",file:file.file.toString("base64"),format}:null;
          }
          const {study,revision,page:rawPage}=result.spec;
          const {page}=await linkedPage(pool,{...actor,study,revision,token:cmd.token},rawPage);
          return page?{kind:"spec",page}:null;
        }
      }
      const view = await deliverStudy(actor,cmd);
      if(view?.kind==="offer") return {kind:view.kind,study:view.study,offer:view.offer,language:view.language,paused:view.paused,problem:view.problem};
      return view;
    }catch(error){return cmd.op==="unit"?null:reportStudyFailure(error,cmd.op,actor.team);}
  }
  return <OnlineStudy detail={composerEnabled()?detail:undefined} catalog={catalog} initialStudy={initialStudy} ready={team && access?.ask?ready:undefined} release={pause?release:undefined} key={slug+":"+(catalog?"catalog":initialStudy)} team={team} act={act} ask={access?.ask?ask:undefined}/>;
}
