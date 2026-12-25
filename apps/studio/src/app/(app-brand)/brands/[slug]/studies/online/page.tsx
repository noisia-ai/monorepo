import {cancelEdition,editionStatus,startEdition} from "@noisia/db/study-book/edition-update";
import {requireBrandSection} from "@/lib/auth/app-guards";
import {z} from "zod";
import {ledger} from "@noisia/db/study-book/composition-units";
import {reviews} from "@noisia/db/study-book/composition-reviews";
import {chatChanges,revisionStore} from "@noisia/db/study-book/composition-revisions";
import {studyPublication} from "@noisia/db/study-publication";
import {composerEnabled} from "@/lib/study-agent/catalog";
import {missingChapter} from "@/lib/study-agent/notices";
import {context,openingReferences,schedule,shouldCompose,dispatchUnit,previewRecovery,unitState,studyProgress} from "@/lib/study-agent/units";
import {photoOptions,choosePhoto} from "@/lib/study-agent/photo-choice";
import {sources,editorialChoice,runtime,suggestionCards,type Draft} from "@/lib/study-agent/compose";
import {boundedNotes,currentPending} from "@/lib/study-agent/notices";
import {publish,safePage,PublicationGates} from "@/lib/study-agent/publish";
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
import {scope} from "./scope";
import {readDraft,publicStudyId} from "@/lib/study-agent/stories";
import {command,reportStudyFailure} from "@/lib/study-preview/publication";
import {DraftReading} from "@/components/StudyReading";
import {OnlineStudy} from "@/components/OnlineStudy";

export const dynamic = "force-dynamic";

export default async function Page({params,searchParams}:{params:Promise<{slug:string}>;searchParams:Promise<{study?:string|string[];prepare?:string;revision?:string}>}){
  const {slug}=await params;
  const {s,user:viewer}=scope(await requireBrandSection(slug, "deliverables"));
  const {team}=s;
  const {study,prepare,revision}=await searchParams;
  let initialStudy:string|undefined;
  let catalog=false;
  if(team && study!==undefined){
    if(typeof study!=="string" || !command.safeParse({op:"select",study}).success)notFound();
    initialStudy=study;
    if(revision!==undefined){
      if(typeof revision!=="string" || !/^[1-9]\d{0,8}$/.test(revision))notFound();
      const draft=await readDraft(pool,s,viewer,{study,revision:Number(revision)}).catch(()=>null);
      if(!draft)notFound();
      return <DraftReading page={draft.page} study={study} revision={Number(revision)}/>;
    }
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
    const {s:current}=scope(await requireBrandSection(slug, "deliverables"));
    return current.team && await studyChatEnabled(current) && await readyStudy(pool,current);
  }
  async function release(){
    "use server";
    const {s:current}=scope(await requireBrandSection(slug, "deliverables"));
    if(pause && recipient && current.team && await studyChatEnabled(current) && studyAccess(true).release===recipient){
      await clientPause(pool,current,pause);
      revalidatePath(`/brands/${slug}/studies/online`);
    }
  }
  async function ask(raw:unknown,selected?:string){
    "use server";
    const {s,user}=scope(await requireBrandSection(slug, "deliverables"));
    try{
      const actor={id:user.id,status:user.status,organizationId:user.organizationId,primaryRole:user.primaryRole,userType:user.userType};
      after(()=>cleanStudyChats().catch(()=>{}));
      return await studyChat(s,actor,await getLocale()==="es-MX"?"es-MX":"en-US",raw,selected);
    }catch{return null;}
  }
  async function detail(token:string,link?:string){
    "use server";
    try{
      const {s}=scope(await requireBrandSection(slug, "deliverables"));
      return await drill(pool,s,token,link);
    }catch{return undefined;}
  }
  async function older(study:string,before:number){
    "use server";
    const {s}=scope(await requireBrandSection(slug,"deliverables"));
    const input=z.object({study:z.string().uuid(),before:z.number().int().positive().max(2147483647)}).safeParse({study,before});
    if(!input.success || !s.team || !composerEnabled())return null;
    const bound={...s,study:input.data.study};
    if(await ledger(pool,bound).legacy())return null;
    return chatChanges(pool,bound,input.data.before);
  }
  async function act(raw:unknown):Promise<OnlineView>{
    "use server";
    const {s:actor,user}=scope(await requireBrandSection(slug, "deliverables"));
    const input=z.union([command,z.object({op:z.literal("update"),cancel:z.string().uuid().optional(),study:z.string().uuid(),revision:z.string().uuid()}).strict(),z.object({op:z.literal("photo"),study:z.string().uuid(),expected:z.string().length(64),key:z.string().regex(/^a_[0-9a-f]{12}$/),action:z.enum(["view","approve"])}).strict(),z.object({op:z.literal("editorial"),study:z.string().uuid(),expected:z.string().length(64),
      action:z.enum(["accept","discard","keepStories"]),index:z.number().int().min(0).max(9).optional()}).strict(),z.object({op:z.literal("unit"),study:z.string().uuid(),
      request:z.enum(["start","approve","continue","restart","dismiss"]),expected:z.string().length(64),reason:z.string().trim().min(1).max(300).optional()}).strict()]).safeParse(raw);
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

          let head=await store.read();
          let notice: string | undefined;
          const stamp=digest([bound,prior?.key,prior?.status,head?.id]);
          let preview;
          if(cmd.op==="update"){
            if(prior?.name!=="listo" || prior.status!=="done" || head?.id!==cmd.revision)return null;
            if(cmd.cancel)await cancelEdition(pool,bound,cmd.revision,cmd.cancel);
            else await startEdition(pool,bound,cmd.revision);
          }else if(cmd.op==="photo"){
            if(!head || cmd.expected!==stamp || !prior || prior.status==="running")return null;
            const choice=await choosePhoto(ctx,head,cmd.key,cmd.action);
            if(choice?.kind==="photo_repair")return choice;
            preview=choice;
            head=await store.read();
          }else if(cmd.op==="publish"){
            try{
              const result=await publish(ctx,cmd.revision);
              if(result.kind==="changed")return result;
              return {kind:"done",reviewUnavailable:result.reviewUnavailable};
            }catch(error){
              if(error instanceof PublicationGates)return {kind:"gates",issues:error.issues};
              if(!(error instanceof Error) || !["review_cap","review_required"].includes(error.message))throw error;
            }
          }else if(cmd.op==="editorial"){
            if(!head || cmd.expected!==stamp || !(prior?.status==="approval" || (prior?.status==="done" && prior.name==="listo")))return null;
            await editorialChoice(await runtime(ctx),head,cmd.action,digest([stamp,cmd.action,cmd.index]),cmd.index);
            head=await store.read();
          }else if(cmd.op==="unit" || cmd.op==="select"){
            if(cmd.op==="unit" && cmd.expected!==stamp){
              if(cmd.request!=="continue" && cmd.request!=="restart")return null;
              notice="continuar_sin_efecto_revision_cambio";
            }else if(cmd.op==="unit" && cmd.request==="dismiss"){
              if(!head || !cmd.reason)return null;
              await reviews(pool,bound).dismiss(head.revision,cmd.reason);
            }else if(cmd.op==="unit" && cmd.request==="continue" && prior?.instruction==="review-publication"){
              await book.resumePublication(prior.key);
            }else if(cmd.op==="unit"){
              const current=await previewRecovery(book,prior);
              const outcome=await dispatchUnit(cmd,current,start=>schedule(pool,ctx,{...start,expectedHead:head?.id}));
              if(outcome){
                notice="continuar_sin_efecto_"+outcome.continuar_sin_efecto;
                head=await store.read();
              }
            }
          }else return null;
          const history=await book.state(),last=history.at(-1);
          const final=last?.name==="listo" && last.status==="done";
          const editionUpdate=final?await editionStatus(pool,bound):undefined;
          if(editionUpdate && editionUpdate.revision!==head?.id)head=await store.read();
          const doc=studyDocumentSchema.safeParse(head?.document);
          const incomplete=final && (!doc.success || !!missingChapter(doc.data));
          const done=final && !incomplete;
          const state=incomplete?"failed":unitState(last);
          const draft=head?.document as Draft|undefined;
          const opening=(done || state==="approval") && draft?.page?.slides.length &&
            history.some(u=>u.name==="apertura" && u.pending?.includes("unidad_incompleta"))
              ? await openingReferences(ctx,draft) : undefined;
          const pending=incomplete?["revision_incompleta"]:state==="failed"?
            (last?.pending ?? []).filter(code=>["mapa_reemplazado","acceso_denegado","estudio_incompleto","unidad_incompleta",
              "revision_incompleta","falta_plan","falta_hallazgos","proveedor_no_disponible"].includes(code)):
            done || state==="approval"?currentPending(last,head,history,opening):state==="paused"?
            ["limitReached",...boundedNotes(last?.pending ?? [])]:
            state==="running" && (last?.stale || last?.status!=="running")?["pausa"]:[];
          if(doc.success && doc.data.page.slides.some(slide=>slide.background==="tema"&&!slide.image&&
            slide.blocks.some(b=>b.component==="cover"||b.component==="chapter_divider")))pending.push("themeFallback");
          if(state==="running" && (await pool.query("SELECT FROM signal_studio_pending WHERE workspace_id=$1 AND NOT coverage LIMIT 1",[bound.workspace])).rowCount)
            pending.unshift("marca_actualizando");
          if(notice)pending.unshift(notice);
          const editable=done || state==="approval";
          const photos=doc.success && last && state!=="running"?await photoOptions(ctx,doc.data):[];
          const agent={photos,preview,pending,restartInMs:last?.restartInMs,...(head?await chatChanges(pool,bound):{}),suggestions:editable?suggestionCards(head):[],
            keepStories:editable && head?.authorship?.stories==="persona" && !!draft?.stories && !!draft.stale?.length,kind:"agent" as const,study:cmd.study,state,late:!!last?.late,eta:last?.eta_seconds??0,
            progress:studyProgress(history,draft),expected:digest([bound,last?.key,last?.status,head?.id])};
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
          const ready={...agent,editionUpdate,summary:issues,high:issues.length>0};
          try{
            const {refs,theme,photos}=await sources(ctx,doc.data,"client");
            const page=safePage(resolveDocument(doc.data,refs,{role:"client",theme,photos,locale:doc.data.edition.language}).page);
            return {...ready,page,revision:head.id,storyRevision:doc.data.stories?.stories.length && !doc.data.stale?.length?head.revision:undefined};
          }catch{return {...ready,pending:boundedNotes(["revision_incompleta",...pending])};}
        }
      }
      if(cmd.op==="update" || cmd.op==="unit" || cmd.op==="editorial" || cmd.op==="photo")return null;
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
          return page?{kind:"spec",page,studyId:publicStudyId(study),stories:result.spec.has_stories}:null;
        }
      }
      const view = await deliverStudy(actor,cmd);
      if(view?.kind==="offer") return {kind:view.kind,study:view.study,offer:view.offer,language:view.language,paused:view.paused,problem:view.problem};
      if(actor.team && composerEnabled() && view?.kind==="spec" && view.publicationStudy){
        const bound={...actor,study:view.publicationStudy};
        // Reading the published copy does not require permission to remeasure it.
        try{
          const last=(await ledger(pool,bound).state()).at(-1);
          if(last?.status==="done" && last.name==="listo")
            return {...view,editionUpdate:await editionStatus(pool,bound)};
        }catch(error){
          if(!(error instanceof Error && error.message==="acceso_denegado"))throw error;
        }
      }
      return view;
    }catch(error){return cmd.op==="unit" || cmd.op==="editorial" || cmd.op==="photo"?null:reportStudyFailure(error,cmd.op==="update"?"select":cmd.op,actor.team);}
  }
  return <OnlineStudy older={team?older:undefined} detail={composerEnabled()?detail:undefined} catalog={catalog} initialStudy={initialStudy} ready={team && access?.ask?ready:undefined} release={pause?release:undefined} key={slug+":"+(catalog?"catalog":initialStudy)} team={team} act={act} ask={access?.ask?ask:undefined}/>;
}
