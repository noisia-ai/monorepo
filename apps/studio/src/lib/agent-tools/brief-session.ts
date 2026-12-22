import {briefValue} from "./brief-value";
import { z } from "zod";
import type {ManagedBriefScope, ManagedBriefUpdate} from "@noisia/db";
import {briefTemplateFor} from "@/lib/engagements/brief";
import {check,digest,name,revision,type Grant,type Draft} from "./contract";
import {toolConversation,toolsEnabled} from "./index";
import {reviewIntent,shareIntent,type ReviewState} from "./reviews";
import {suggestion} from "./managed-catalog";

export const briefEnabled=()=>toolsEnabled() && process.env.NOISIA_AGENT_ENABLED==="true" && process.env.NOISIA_AGENT_BRIEF_ENABLED==="true";
const link=z.string().regex(/^#brief=[\w-]{43}$/u);
const value=z.union([z.string().trim().min(1).max(4000),z.array(name).min(1).max(24)]);
const command=z.discriminatedUnion("action",[
  z.object({action:z.literal("open"),link:link.optional()}).strict(),
  z.object({action:z.literal("propose"),base:revision,field:name,value,link:link.optional()}).strict(),
  z.object({action:z.literal("resolve"),base:revision,proposal:name,decision:z.enum(["aceptar","editar","rechazar"]),value:value.optional()}).strict(),
  z.object({action:z.literal("share"),base:revision,email:name,edit:z.boolean()}).strict(),
  z.object({action:z.literal("revoke"),key:name}).strict()
]);
export type BriefCommand=z.infer<typeof command>;
type State={reviews?:ReviewState; imported?:boolean; epochs:Record<string,string>; requests:string[]};
type Answer=string|string[];
export type BriefPanel={
  revision:number; answers:Record<string,Answer>; fields:{key:string;kind:string;options?:readonly string[]}[];
  canEdit:boolean; team?:{
    mayShare:boolean;
    proposals:{key:string;field:string;value:Answer;origin:string;stale:boolean}[];
    recipients:{email:string;editable:boolean}[]; links:{key:string;email:string;revision:number}[]; url?:string;
  }
};

/** Called only inside reviewManagedBrief. The person can send an edit or a decision.
 * Evidence and grants come from the locked journal and the current account. */
export async function briefSession(row:ManagedBriefScope,raw:unknown):Promise<ManagedBriefUpdate<BriefPanel>>{
  check(briefEnabled(),"sin_acceso");
  const input=command.parse(raw);
  const {actor,brand,organization,engagement,people}=row;
  const team=actor.userType==="noisia_internal";
  const token="link" in input ? input.link : undefined;
  check(team ? !token : !!token,"sin_acceso");
  const template=briefTemplateFor(row.kind,row.version);
  check(template,"sin_acceso");
  const fields=template.sections.filter(s=>!s.internal).flatMap(s=>s.fields.map(({key,kind,options})=>({key,kind,options})));
  const state:State=structuredClone(row.state as State|null)??{epochs:{},requests:[]};
  const draft:Draft={thread:engagement,organizationId:organization,revision:row.revision,template:row.kind,version:row.version,
    brief:"Brief",sheet:{},gaps:{},reviews:state.reviews};
  for(const field of fields){
    const v=row.answers[field.key];
    if(v!==undefined) draft.sheet["brief."+field.key]={value:v,seq:row.revision,source:row.sources[field.key]?.by==="agent"?"agent":"person"};
  }
  const me=people.find(p=>p.id===actor.id);
  const selected=state.reviews?.links.find(l=>l.hash===digest(token??"") && l.recipient===actor.id);
  if(!team)check(me && selected && state.epochs[selected.hash]===me.epoch,"sin_acceso");
  const mayShare=team && ["noisia_admin","admin","founder","kam"].includes(actor.primaryRole);
  const grant:Grant={thread:engagement,organizationId:organization,actorId:actor.id,shared:!!token,epoch:state.reviews?.tick??0,
    edit:team || (!!me?.editable && selected?.access==="editar"),materials:[],
    directory:[{...row.workspace,organizationId:organization,hasBrandAccess:true,status:"active",
      subject:{type:"brand",id:brand},corpora:[],countries:[],industry:""}],
    review:{brand,mayShare,link:token,participants:people.map(p=>({label:p.email,brand,canEdit:p.editable,
      actor:{id:p.id,primaryRole:p.role,status:"active",organizationId:organization,userType:"client"}}))}};
  const runner=toolConversation(draft,{actor:async()=>actor,access:async()=>grant});
  const run=async (op:string,args:Record<string,unknown>,human=false)=>{
    if(human) grant.review!.humanIntent=reviewIntent(actor,draft,brand,op,args);
    const out=await runner.run(digest([op,args]),{herramienta:op,entrada:{...args,modo:"detallado"}});
    if(out.estado!=="done") throw Error(out.codigo);
    return out.resultado as Record<string,unknown>;
  };
  const brief=draft.brief;
  let dirty=false;
  if(team && !state.imported){
    for(const item of suggestion.array().max(40).parse(row.pending??[])){
      if(item.template!==row.kind || !fields.some(f=>f.key===item.campo)) continue;
      grant.review!.source=item.origen;
      await run("brief.proponer_cambio",{brief,base:row.revision,campo:item.campo,valor:item.valor,origen:item.origen});
    }
    delete grant.review!.source;
    state.imported=true;
    dirty=true;
  }
  let change:ManagedBriefUpdate<BriefPanel>["change"],url:string|undefined;
  if(input.action==="propose"){
    check(team || (me?.editable && selected?.access==="editar" && selected.expiresAt>Date.now()),"sin_acceso");
    const key=digest([actor.id,input]);
    if(!state.requests.includes(key)){
      check(state.requests.length<1000,"sin_acceso");
      await run("brief.proponer_cambio",{brief,base:input.base,campo:input.field,valor:input.value,origen:"persona"},true);
      state.requests.push(key);
      dirty=true;
    }
  }else if(input.action==="resolve"){
    check(team,"sin_acceso");
    const pending=draft.reviews?.proposals[input.proposal];
    check(pending,"revision_cambio");
    if(pending.link && input.decision!=="rechazar"){
      const shared=draft.reviews?.links.find(l=>l.hash===pending.link && l.recipient===pending.author);
      check(shared && shared.expiresAt>Date.now() && people.some(p=>p.id===pending.author && p.editable &&
        state.epochs[shared.hash]===p.epoch),"sin_acceso");
    }
    await run("brief.resolver_revision",{brief,base:input.base,propuesta:input.proposal,decision:input.decision,
      ...(input.value!==undefined?{valor:input.value}:{})},true);
    if(input.decision!=="rechazar")change={field:pending.campo,value:draft.sheet["brief."+pending.campo]!.value as Answer};
    dirty=true;
  }else if(input.action==="share"){
    const person=people.find(p=>p.email===input.email);
    check(mayShare && person && input.base===draft.revision,"sin_acceso");
    const args={brief,revision:input.base,destinatario:person.email,acceso:input.edit?"editar" as const:"leer" as const};
    grant.review!.humanIntent=shareIntent(actor,draft,brand,person.id,args);
    url=String((await run("brief.compartir_revision",args)).enlace);
    state.epochs[digest(url)]=person.epoch;
    dirty=true;
  }else if(input.action==="revoke"){
    check(mayShare && draft.reviews?.links.some(l=>l.hash===input.key),"sin_acceso");
    grant.review!.revokeHash=input.key;
    await run("brief.revocar",{brief,enlace:input.key});
    delete state.epochs[input.key];
    dirty=true;
  }
  const visible=await run("brief.leer",{encargo:brief});
  state.reviews=draft.reviews;
  const result:BriefPanel={revision:Number(visible.revision),answers:Object.fromEntries(Object.entries(visible.respuestas as Record<string,Answer>)
    .filter(([key])=>!team || draft.sheet["brief."+key]?.source==="person")),fields,canEdit:grant.edit};
  if(team)result.team={
    mayShare,
    proposals:Object.entries(draft.reviews?.proposals??{}).map(([key,p])=>({
      key,field:p.campo,value:p.valor as Answer,origin:p.origen,stale:p.base!==draft.revision})),
    recipients:mayShare?people.map(({email,editable})=>({email,editable})):[],
    links:mayShare?(draft.reviews?.links??[]).map(l=>({key:l.hash,revision:l.revision,email:people.find(p=>p.id===l.recipient)?.email??"—"})):[],
    ...(url?{url}:{})
  };
  return {result,...(dirty?{state}:{}),change};
}

/** Resolve the recipient's frozen revision under the same locks as the shared page. */
export async function clientBrief(row:ManagedBriefScope,link:string,translate:(key:string)=>string){
  check(row.actor.userType==="client","sin_acceso");
  const {result}=await briefSession(row,{action:"open",link});
  check(!result.team,"sin_acceso");
  const answers=Object.fromEntries(Object.entries(result.answers).map(([key,v])=>[key,briefValue(result,key,v,translate)]));
  return {revision:result.revision,answers,
    scope:{actor:row.actor.id,organization:row.organization,brand:row.brand,workspace:row.workspace.id,team:false}};
}
