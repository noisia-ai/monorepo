import { getLocale } from "next-intl/server";
import { z } from "zod";
import { boards, type BoardCommand } from "@noisia/db/analyst-boards";
import { pool } from "@/lib/db";
import { getAuthenticatedAppUser } from "@/lib/auth/session";
import { appBrandPath, canOpenAppBrandSection, isAppBrandSlug } from "@/lib/navigation/app-navigation";
import { check, digest } from "../contract";
import { boardReading } from "../brand-skills";
import { resolve } from "./scope";
import { enabled, type Answer } from "./tools";
import type { Scope } from "./service";
import type { RequestData, Plan } from "./plan";
import { definition, destination, locator, mutation, publicTitle, readCard, reportCards, safeText, type BoardView, type Offer } from "./boards";

const identity=(s:Scope)=>digest([s.actor.id,s.actor.primaryRole,s.actor.userType,s.organization,s.brand,s.workspace]);
async function current(slug:string,binding?:string){
  check(enabled() && isAppBrandSlug(slug));
  const s=await resolve(slug,(await getAuthenticatedAppUser())?.appUser);
  check(s?.visible && s.slug===slug && canOpenAppBrandSection(s.actor.primaryRole,"boards") &&
    (!binding || identity(s)===binding),"sin_acceso");
  return s;
}
async function run(s:Scope,command:BoardCommand){
  const {actor,organization,workspace,brand}=s;
  const result=await boards(pool,{actor:actor.id,organization,workspace,brand},command);
  check(result.team===(actor.userType==="noisia_internal"),"sin_acceso");
  return result;
}
function href(slug:string,key?:string){
  return appBrandPath(slug,"boards")+(key?"?board="+key:"");
}
export async function offer(s:Scope,r:RequestData,plan:Plan,answer:Answer):Promise<Offer|undefined>{
  if(!answer.chart && answer.total===null && !answer.rows.length)return;
  const {slug,language}=r;
  const binding=identity(s);
  const {canCreate,team,items}=await run(await current(slug,binding),{op:"list"});
  if(!canCreate)return;
  const query=definition(r,plan,answer);
  // The framework encrypts bound values. Only the destination and titles come
  // from the form. The server checks the original actor and current access again.
  async function save(input:unknown){
    "use server";
    try{
      const data=destination.parse(input);
      const scope=await current(slug,binding);
      const card={title:data.title,definition:query};
      const result=await run(scope,"key" in data?{op:"add",key:data.key,...card}:
        {op:"create",visibility:data.visibility,title:data.newTitle,card});
      return href(slug,result.board!.key);
    }catch{return null;}
  }
  const title=publicTitle((plan.title||answer.chart?.title||answer.subject||"").slice(0,100),language);
  return {save,title,team,items:items.filter(b=>b.editable).map(b=>({key:b.key,title:publicTitle(b.title,language)}))};
}

export async function loadBoards(slug:string,key?:string):Promise<BoardView>{
  const scope=await current(slug);
  const {items,team,canCreate,board}=await run(scope,key!==undefined?{op:"read",key:locator.parse(key)}:{op:"list"});
  const language=(await getLocale())==="es-MX"?"es":"en";
  const list={team,canCreate,items:items.map(item=>({...item,title:publicTitle(item.title,language)}))};
  if(!board)return list;
  const cards=[];
  for(const card of board.cards)cards.push(await readCard(scope,card,board.period,language));
  const fresh=await run(await current(slug,identity(scope)),{op:"read",key:board.key});
  check(fresh.board?.version===board.version);
  return {team,canCreate,items:[],board:{...board,title:publicTitle(board.title,language),cards}};
}
export async function changeBoard(slug:string,input:unknown){
  "use server";
  try{
    const cmd=mutation.parse(input);
    const result=await run(await current(slug),cmd);
    return href(slug,result.board?.key);
  }catch{return null;}
}
export async function requestReport(slug:string,key:string,version:number,turn:string){
  "use server";
  try{
    const scope=await current(slug);
    const {board}=await loadBoards(slug,locator.parse(key));
    check(board && board.version===version);
    const cards=reportCards(board.cards);
    const binding=digest(["board",key,version,cards]);
    const language=(await getLocale())==="es-MX"?"es":"en";
    const text=await boardReading(scope,z.string().uuid().parse(turn),language,{cards,binding,authorize:async()=>{
      const fresh=await run(await current(slug,identity(scope)),{op:"read",key});
      check(fresh.board?.version===version);
    }});
    return text && safeText(text)?text:null;
  }catch{return null;}
}
