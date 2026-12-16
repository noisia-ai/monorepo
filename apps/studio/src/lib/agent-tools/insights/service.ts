import { toolConversation } from "..";
import { appSessionAudience,canOpenAppBrandSection,isAppBrandSlug } from "@/lib/navigation/app-navigation";
import { check,digest,type Actor } from "../contract";
import { choose,type Billing,type Ledger,type send } from "./planner";
import { readCut,type Sources } from "./read";
import { request,type Plan } from "./plan";
import { answer,enabled,type Answer,type ReadName } from "./tools";

export type Scope={actor:Actor;organization:string;brand:string;workspace:string;slug:string;
  mayProcess:boolean;visible:boolean;today:string;source:Sources};
export type Result={state:"unavailable"|"paused"|"quote"|"ready";billing?:Billing;answer?:Answer};
type Dependencies={resolve:(slug:string)=>Promise<Scope|null>;journal:Ledger;transport:typeof send};
const names:Record<Plan["intent"],ReadName>={
  change:"datos.topicos",topics:"datos.topicos",position:"datos.topicos",mentions:"datos.evidencia",
  report:"estudio.leer",summary:"datos.resumir",weekday:"datos.resumir",clarify:"datos.presentar"
};
function authorized(scope:Scope|null,slug:string):asserts scope is Scope{
  check(scope && scope.slug===slug && scope.visible && scope.actor.status==="active" &&
    appSessionAudience(scope.actor) && canOpenAppBrandSection(scope.actor.primaryRole,"knowledge") &&
    (scope.actor.userType==="noisia_internal" || scope.actor.organizationId===scope.organization),"sin_acceso");
}
export async function ask(raw:unknown,deps:Dependencies):Promise<Result>{
  try{
    check(enabled());
    const r=request.parse(raw);
    check(isAppBrandSlug(r.slug));
    const scope=await deps.resolve(r.slug);
    authorized(scope,r.slug);
    const {actor,organization,workspace,brand}=scope;
    const identity=(s:Scope)=>digest([s.actor.id,s.actor.primaryRole,s.organization,s.brand,s.workspace]);
    const paid=scope.mayProcess && appSessionAudience(actor)==="team";
    const decision=await choose(r,paid,identity(scope),deps);
    const account=paid && decision.billing?{billing:decision.billing}:{};
    if(!decision.plan)return {state:decision.state,...account};
    const p=decision.plan;
    const expected=names[p.intent];
    const thread=digest([identity(scope),r.key]);
    const session=toolConversation({thread,organizationId:organization,monitoring:{workspace,brand},
      revision:1,sheet:{},brief:"",template:"insights",version:1,gaps:{}},{
      actor:async()=>actor,
      async access(){
        const current=await deps.resolve(r.slug);
        authorized(current,r.slug);
        check(identity(current)===identity(scope) && (!paid||current.mayProcess),"sin_acceso");
        return {thread,actorId:actor.id,organizationId:organization,epoch:1,edit:false,shared:true,
          directory:[],materials:[],insight:{workspace,brand,async run(name){
            check(name===expected);
            return readCut(current.source,r,p,current.today);
          }}};
      }
    });
    const result=await session.run(r.key,{herramienta:expected,entrada:{}});
    if(result.estado!=="done")return {state:"unavailable",...account};
    return {state:"ready",...account,answer:answer.parse(result.resultado)};
  }catch{return {state:"unavailable"};}
}
