import {sourceTool} from "@noisia/db/source-plans";
import { questionContinuation } from "./file-continuation";
import {sessionTransport} from "./workspace-file";
import {surveyFile,aggregateText,sandboxPermission,importSummary} from "./sandbox";
import {reviewRequest,splitBudget} from "./study-intent";
import {teamProse,readerProse} from "./conversation-prose";
import { sourceThread, sourceTurn, sourceRequest } from "./source-session";
import { studyJournal } from "@noisia/db/study-agent";
import { pool } from "@/lib/db";
import { z } from "zod";
import { digest, check } from "./contract";
import { managedClient, managedSettings } from "./managed-transport";
import { managedTurn, turnReceipt } from "./managed-turn";
import { teamStore, remember } from "./brand-memory";
import { plan, readingPlan, type RequestData } from "./insights/plan";
import type { Planning } from "./insights/planner";
import type { Scope } from "./insights/service";
import type { PublicationScope } from "@noisia/db/study-publication";
import type { ToolMemory } from "./managed-catalog";

type Snapshot = {
  active?: string;
  recoverable?: string;
  pausedAt?: string;
  paused?: boolean;
  approvedPause?: string;
  tools?: ToolMemory;
  attempts?: Record<string, { continuation?: boolean; hash?:string; openingCents?: string | null; final?: { estado: string; mensaje?:string } }>;
  receipts?: Record<string, string | null>;
};
async function runSkill(
  s: PublicationScope,
  feature: "questions" | "connectors",
  input: {
    key: string;
    message: string;
    csv?:string;
    resume?: boolean;
    screen?:ReturnType<typeof analystScreen>;
    board?: {cards:ReturnType<typeof import("./insights/boards").reportCards>;binding:string;authorize:()=>Promise<void>};
    sourcePause?: string;
    sourceChat?: boolean;
    shared?: {binding:string;fields:string[];editable:boolean;options:Record<string,readonly string[]>;authorize:()=>Promise<void>};
    language?: string;
    role: string;
    revision?: number;
    engagement?: string;
  },
) {
  check(
    process.env.NOISIA_AGENT_ENABLED === "true" && process.env.NOISIA_AGENT_TOOLS_ENABLED === "true",
    "sin_acceso",
  );
  const sources = feature === "connectors";
  check(!sources || s.team, "sin_acceso");
  if(input.csv){check(!sources && s.team,"sin_acceso");surveyFile(input.csv);}
  const config = managedSettings(input.board ? "analista" : !s.team ? "cliente" : sources ? "fuentes" : "analista");
  const {conversation,tranche}=splitBudget(config.cents,s.team && !sources);
  const store = s.team && !input.board ? await teamStore(s) : null;
  const profile = sources
    ? digest([config, feature, store, input.sourceChat ? [s.actor,input.engagement,input.revision] : input.key])
    : digest([config,conversation,feature,s,input.role,store,input.language,"read-only-v2",input.csv?digest(input.csv):null,
        ...(input.shared?[input.shared.binding]:[]),...(input.board?[input.board.binding]:[])]);
  const storage = studyJournal(pool, {
    ...s, skill: feature,
    source: sources ? { engagement: input.engagement!, revision: input.revision!,chat:input.sourceChat } : undefined,
  }, sources && !input.sourceChat ? input.key : profile);
  const client = managedClient();
  const before = (await storage.read()).data as Snapshot | undefined;
  const source = sources && !input.sourceChat ? sourceTurn(input.key, before, input.sourcePause) : undefined;
  const resume = source ? source.resume :
    before?.pausedAt && before.paused && (s.team ? input.resume : before.approvedPause === before.pausedAt);
  let key = source?.key ?? input.key;
  let resumedFrom: string | undefined;
  // Follow the already reserved continuation on redelivery, even when the
  // first turn still has its permanent "paused" outcome.
  while (!sources && before?.attempts?.[digest(key)]?.final?.estado === "pausa") {
    const next = digest([input.key, digest(key)]);
    if (!before.attempts[digest(next)]) break;
    resumedFrom = digest(key);
    key = next;
  }
  if (!sources && resume) {
    questionContinuation(key, input.message, before?.pausedAt, before?.attempts);
    resumedFrom = before!.pausedAt;
    key = digest([input.key, resumedFrom]);
  } else if (!sources && input.resume && !before?.paused) {
    // A redelivery can recover the in-flight continuation or its final result.
    const reserved = before?.attempts?.[digest(key)];
    check(reserved?.final || (resumedFrom && reserved?.continuation && (before?.active ?? before?.recoverable) === digest(key)), "revision_cambio");
  }
  const turn = digest(key);
  const result = await managedTurn({
    key,
    storage,
    profile,
    meter:config,limitCents:conversation,
    reviewer:!s.team || sources?undefined:{tranche,run:()=>reviewRequest(input.message,{},body=>client.messages.create(body))},
    continueStep: resume ? "step-" + before?.pausedAt : undefined,
    personMessage: input.message,
    text: JSON.stringify({
      skill: feature,
      screen: input.screen,
      board: input.board?.cards,
      survey:input.csv?"/mnt/session/uploads/survey.csv":undefined,
      role: input.role,
      locale: input.language,
      sharedBrief: input.shared ? {fields:input.shared.fields,editable:input.shared.editable,options:input.shared.options} : undefined,
      message: input.message,
      revision: input.revision,
    }),
    api: sessionTransport(client,{...config,cents:conversation},store,storage.orphan,input.csv),
    allowNative:(name,data)=>!input.board && s.team && !sources && sandboxPermission(name,data,!!input.csv),
    discardProse:!!input.csv || !!input.shared,
    authorize: async () => {
      await storage.authorize();
      await input.shared?.authorize();
      await input.board?.authorize();
      if (store) check((await teamStore(s)) === store, "sin_acceso");
    },
    async execute(event, memory,_remote,authority) {
      const refusal = { data: { codigo: "no_disponible" }, error: true };
      if (event.thread || input.board) return refusal;
      if(input.shared){
        if(s.team || sources || memory.briefDraft?.turn===turn)return refusal;
        if(event.name==="brief__proponer_cambio" && input.shared.editable){
          const {proposalInput}=await import("./brief-session");
          const parsed=proposalInput.safeParse(event.input);
          if(!parsed.success || !input.shared.fields.includes(parsed.data.campo) || !input.message.includes(parsed.data.motivo))return refusal;
          await input.shared.authorize();
          memory.briefDraft={turn,proposal:parsed.data};
          return {data:{estado:"pendiente_de_confirmacion"}};
        }
        if(event.name!=="brief__leer" || memory.briefField?.turn===turn)return refusal;
        const parsed=z.object({campo:z.string().min(1).max(120)}).strict().safeParse(event.input);
        if(!parsed.success || !input.shared.fields.includes(parsed.data.campo))return refusal;
        await input.shared.authorize();
        memory.briefField={turn,field:parsed.data.campo};
        // The reader selects a field. Only Studio resolves its value from the current grant.
        return {data:{estado:"lectura"}};
      }
      if(input.csv){
        if(event.name!=="archivo__incorporar" || memory.fileResult?.turn===turn)return refusal;
        try{
          const data=await importSummary(client,_remote,event.input,input.csv);
          await storage.authorize();
          memory.fileResult={turn,data};
          return {data};
        }catch{return refusal;}
      }
      if (sources) {
        try {
          const red=z.enum(["x","tiktok","instagram","youtube","facebook","news","maps"]);
          const consulta=z.string().trim().min(1).max(120);
          const adjustment=z.object({red,version:z.number().int().positive(),motivo:z.string().trim().min(1).max(180),
            consulta:consulta.optional(),respaldo:z.boolean().optional(),restaurar:z.number().int().positive().optional()}).strict()
            .refine(v=>[v.consulta,v.respaldo,v.restaurar].filter(x=>x!==undefined).length===1);
          const change=event.name==="fuentes__ajustar"?adjustment.parse(event.input):
            event.name==="fuentes__probar" && z.object({red,consulta}).strict().safeParse(event.input).success?
              z.object({red,consulta}).strict().parse(event.input):undefined;
          if(!change)z.object({}).strict().parse(event.input);
          if(change && (!input.sourceChat || (change.consulta && !input.message.toLowerCase().includes(change.consulta.toLowerCase()))))return refusal;
          await storage.authorizeMutation();
          const data=await sourceTool(pool,{...s,engagement:input.engagement!,revision:input.revision!},event.name,change);
          if(["fuentes__lanzar","fuentes__proponer_plan"].includes(event.name))memory.prepare=turn;
          return {data};
        }catch{return refusal;}
      }
      if (store && event.name === "memoria__anotar") {
        try {
          if(resume || input.resume || authority.continuation)return refusal;
          await storage.authorizeMutation();
          if((await authority.review())?.action!=="preferencia")return refusal;
          await storage.authorizeMutation();
          return { data: await remember(client, s, store, event.input,input.message) };
        } catch {
          return refusal;
        }
      }
      if (event.name !== "datos__consultar" || memory.readPlan?.turn === turn) return refusal;
      const proposed = (s.team ? plan : readingPlan).safeParse(event.input);
      if (!proposed.success) return refusal;
      const { term, intent } = proposed.data;
      if (term && (intent !== "mentions" || !input.message.includes(term))) return refusal;
      // Keep only an offset into the user's question. No corpus or raw text
      // goes back to the planner. Readers execute after fresh authorization.
      memory.readPlan = {
        turn,
        plan: { ...proposed.data, term: input.message.indexOf(term) + ":" + term.length },
      };
      return { data: { estado: "planificado" } };
    },
  });
  const saved = (await storage.read()).data as Snapshot;
  return { paused: result.estado === "pausa", saved, turn, resumedFrom, prose:result.estado==="pausa"?"":result.mensaje };
}

// Untrusted filter values are data. Never send actor, brand, thread or workspace IDs.
export function analystScreen(r:RequestData) {
  return {page:r.screen??"overview",period:{from:r.start,to:r.end},countries:r.countries??(r.country?[r.country]:[]),
    networks:r.audience?.networks??[],topic:r.topic,segment:r.segment,focus:r.focus,passing:r.passing,
    search:r.search,sentiment:r.sentiment,language:r.audience?.language};
}

export async function planQuestion(scope: Scope, r: RequestData): Promise<Planning> {
  const { workspace, organization, brand, actor } = scope;
  const s = { workspace, organization, brand, actor: actor.id, team: actor.userType === "noisia_internal" };
  const { paused, saved, turn, prose, resumedFrom } = await runSkill(s, "questions", {
    key: r.key,
    message: r.question,csv:r.csv,
    screen:s.team?analystScreen(r):undefined,
    language: r.language,
    role: actor.primaryRole,
    resume: r.action === "continue",
  });
  if (paused) return { state: "paused" };
  if(r.csv){
    const record=saved.tools?.fileResult;
    if(!s.team || !record || (record.turn!==turn && record.turn!==resumedFrom))return {state:"unavailable"};
    return {state:"ready",aggregate:aggregateText(record.data,r.language==="es"),
      prose:r.language==="es"?"Comprobé el resultado con el archivo.":"I checked the result against the file."};
  }
  const answer = saved.tools?.readPlan;
  if (!answer || answer.turn !== turn) {
    const message = s.team && teamProse(prose);
    return message ? { state: "ready", prose: message } : { state: "unavailable" };
  }
  const [start, length] = answer.plan.term.split(":").map(Number);
  const billing = s.team
    ? turnReceipt(saved.attempts?.[digest(r.key)]?.openingCents, saved.receipts?.[turn])
    : undefined;
  return {
    state: "ready",
    prose:s.team?teamProse(prose):readerProse(prose,r.language,"questions"),
    plan: plan.parse({ ...answer.plan, term: r.question.slice(start!, start! + length!) }),
    ...(billing ? { billing } : {}),
  };
}

export async function boardReading(scope:Scope,key:string,language:"es"|"en",board:NonNullable<Parameters<typeof runSkill>[2]["board"]>){
  const {actor,organization,brand,workspace}=scope;
  const team=actor.userType==="noisia_internal";
  await board.authorize();
  const result=await runSkill({actor:actor.id,organization,brand,workspace,team},"questions",{
    key,board,role:actor.primaryRole,language,message:language==="es"?"Redacta una lectura del tablero.":"Write a reading of this board."
  });
  await board.authorize();
  return teamProse(result.prose);
}

export async function sourcePause(s: PublicationScope, engagement: string, revision: number) {
  if (!s.team) return;
  const key = sourceThread(s.brand, engagement, revision);
  const before = (await studyJournal(pool, { ...s, skill: "connectors", source: { engagement, revision } }, key).read()).data as Snapshot | undefined;
  const latest = sourceTurn(key, before);
  const turn=digest(latest.key);
  if(latest.token)return latest.token;
  if(before?.tools?.prepare===turn)return {prose:teamProse(before.attempts?.[turn]?.final?.mensaje??"")};
}

export async function proposeSources(
  s: PublicationScope,
  engagement: string,
  revision: number,
  language: "es-MX" | "en-US",
  pause?: string,
) {
  const result = await runSkill(s, "connectors", {
    key: sourceThread(s.brand, engagement, revision),
    engagement,
    ...sourceRequest(language),
    sourcePause: pause,
    resume: !!pause,
    revision,
    role: "team",
  });
  return !result.paused && result.saved.tools?.prepare === result.turn;
}

export async function chatSources(s:PublicationScope,engagement:string,revision:number,key:string,message:string,language:string){
 const result=await runSkill(s,"connectors",{key,engagement,revision,message,language,role:"team",sourceChat:true});
 return {paused:result.paused,prose:teamProse(result.prose)};
}

export async function sharedBriefQuestion(
  load:()=>Promise<Awaited<ReturnType<typeof import("./brief-session").clientBrief>>>,
  input:{key:string;text:string;token:string},role:string,language:string,missing:string,
  stage:(draft:{proposal:NonNullable<ToolMemory["briefDraft"]>["proposal"];turn:string;base:number;question:string})=>Promise<void>,
  review:string
) {
  const {briefReading}=await import("./client-reading");
  const first=await load();
  const identity=(value:typeof first)=>digest(["sharedBrief",value.scope,input.token,value.revision]);
  const binding=identity(first);
  const current=async()=>{
    const grant=await load();
    check(binding===identity(grant),"sin_acceso");
    return grant;
  };
  const editable=first.editable;
  const fields=editable?first.fields.map(f=>f.key):Object.keys(first.answers);
  const options=Object.fromEntries(first.fields.filter(f=>editable && f.options).map(f=>[f.key,f.options!]));
  const result=await runSkill(first.scope,"questions",{
    key:input.key,message:input.text,language,role,shared:{binding,fields,editable,options,authorize:async()=>{await current();}},
  });
  const grant=await current();
  if(result.paused)return {waiting:true} as const;
  const draft=result.saved.tools?.briefDraft;
  if(draft?.turn===result.turn){
    check(editable && grant.editable,"sin_acceso");
    await stage({proposal:draft.proposal,turn:draft.turn,question:input.text,base:first.revision});
    return {text:review,steps:[]};
  }
  const choice=result.saved.tools?.briefField;
  return briefReading(grant.answers,result.turn,choice,missing);
}
