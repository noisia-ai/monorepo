import { toolConversation } from "..";
import { appSessionAudience,canOpenAppBrandSection,isAppBrandSlug } from "@/lib/navigation/app-navigation";
import { check,digest,type Actor } from "../contract";
import { choose,type Billing,type Ledger,type Transport,type Planning } from "./planner";
import { readCut,type Sources } from "./read";
import { request,localPlan,type Plan } from "./plan";
import { answer,enabled,type Answer,type ReadName } from "./tools";

export type Scope={actor:Actor;organization:string;brand:string;workspace:string;slug:string;
  visible:boolean;today:string;source:Sources;bounds:{date_from:string|null;date_to:string|null}|null};
export type Result={offer?:import('./boards').Offer;aggregate?:string;state:"unavailable"|"paused"|"ready";prose?:string;billing?:Billing;answer?:Answer};
type Dependencies={offer?:typeof import('./board-service').offer;resolve:(slug:string)=>Promise<Scope|null>;} & ({journal:Ledger;transport:Transport}|{managed:(scope:Scope,request:import("./plan").RequestData)=>Promise<Planning>});
const names:Record<Plan["intent"],ReadName>={
  change:"datos.topicos",topics:"datos.topicos",position:"datos.topicos",mentions:"datos.evidencia",
  report:"estudio.leer",summary:"datos.resumir",weekday:"datos.resumir",clarify:"datos.presentar"
};
function authorized(scope:Scope|null,slug:string):asserts scope is Scope{
  check(scope && scope.slug===slug && scope.visible && scope.actor.status==="active" &&
    appSessionAudience(scope.actor) && canOpenAppBrandSection(scope.actor.primaryRole,"knowledge") &&
    (scope.actor.userType==="noisia_internal" || scope.actor.organizationId===scope.organization),"sin_acceso");
}
function withinBrand(scope:Scope,period:Plan["period"],from:string,to:string){
  if(appSessionAudience(scope.actor)==="team")return;
  const b=scope.bounds;
  check(b?.date_from && b.date_to && b.date_from<=b.date_to,"sin_acceso");
  if(period==="screen")check(from>=b.date_from && to<=b.date_to,"sin_acceso");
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
    const team=appSessionAudience(actor)==="team";
    // Reject an explicit out-of-bounds screen before planning. Recheck the actual
    // period against the fresh grant in case the planner chose another range.
    if(!team)withinBrand(scope,localPlan(r.question).period,r.start,r.end);
    if(r.csv)check(team && "managed" in deps,"sin_acceso");
    const decision="managed" in deps?await deps.managed(scope,r):await choose(r,{hash:identity(scope),actor:actor.id,workspace},deps);
    const account=team && decision.billing?{billing:decision.billing}:{};
    if(r.csv){
      const current=await deps.resolve(r.slug);
      authorized(current,r.slug);
      check(identity(current)===identity(scope) && current.actor.userType==="noisia_internal","sin_acceso");
      return decision.state==="ready" && decision.aggregate?{state:"ready",aggregate:decision.aggregate,prose:decision.prose}:
        {state:decision.state==="paused"?"paused":"unavailable"};
    }
    if (!decision.plan) {
      if (decision.state === "paused") return {state:"paused",...account};
      if (!team || !decision.prose || decision.state !== "ready") return {state:"unavailable",...account};
      const current = await deps.resolve(r.slug);
      authorized(current, r.slug);
      check(identity(current) === identity(scope) && current.actor.userType === "noisia_internal", "sin_acceso");
      return {state:"ready",prose:decision.prose,...account};
    }
    const p=decision.plan;
    const expected=names[p.intent];
    const thread=digest([identity(scope),r.key]);
    const session=toolConversation({thread,organizationId:organization,monitoring:{workspace,brand},
      revision:1,sheet:{},brief:"",template:"insights",version:1,gaps:{}},{
      actor:async()=>actor,
      async access(){
        const current=await deps.resolve(r.slug);
        authorized(current,r.slug);
        check(identity(current)===identity(scope),"sin_acceso");
        return {thread,actorId:actor.id,organizationId:organization,epoch:1,edit:false,shared:true,
          directory:[],materials:[],insight:{workspace,brand,async run(name){
            check(name===expected);
            withinBrand(current,p.period,r.start,r.end);
            return readCut(current.source,r,p,current.today,team ? undefined : {
              from:current.bounds!.date_from!, to:current.bounds!.date_to!,
            });
          }}};
      }
    });
    const result=await session.run(r.key,{herramienta:expected,entrada:{}});
    if(result.estado!=="done")return {state:"unavailable",...account};
    const value=answer.parse(result.resultado);
    const offer=await deps.offer?.(scope,r,p,value).catch(()=>undefined);
    return {state:"ready",...account,...(decision.prose?{prose:decision.prose}:{}),answer:value,...(offer?{offer}:{})};
  }catch{return {state:"unavailable"};}
}
