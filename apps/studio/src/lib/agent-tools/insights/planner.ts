import type { QuestionScope, QuestionAccount } from "@noisia/db";
import {z} from "zod";
import {digest,check} from "../contract";
import {plan,type Plan,type RequestData} from "./plan";

const model="claude-sonnet-5-5";
const maximum=1024;
// No history, tools, URLs or retrieved text enter this bounded request. Reserve more than the
// UTF-8 byte length plus the schema and protocol overhead, including the full output allowance.
const hold=8192*2+maximum*10;
const tranche=100_000;
const idleMs=30*60_000;
const schema={
  type:"object",additionalProperties:false,required:["intent","period","network","country","term"],
  properties:{
    intent:{type:"string",enum:plan.shape.intent.options},period:{type:"string",enum:plan.shape.period.options},
    network:{type:"string",enum:plan.shape.network.options},country:{type:"string"},term:{type:"string"}
  }
};
export const bodyFor=(question:string)=>({
  model,max_tokens:maximum,output_config:{effort:"low",format:{type:"json_schema",schema}},
  messages:[{role:"user",content:JSON.stringify({question})}]
});
const receipt=z.object({
  id:z.string().max(180),stop_reason:z.string(),usage:z.object({input_tokens:z.number().int().nonnegative(),output_tokens:z.number().int().nonnegative()}),
  content:z.array(z.object({type:z.string(),text:z.string().optional()}))
});
export type Transport=(body:ReturnType<typeof bodyFor>)=>Promise<unknown>;
export type Account = QuestionAccount<Plan>;
type RecordOfCall = Account["calls"][string];
export type Ledger = <T>(scope:QuestionScope,transaction:(a:Account)=>T)=>Promise<T>;
export const ledger:Ledger = async (scope,transaction) => {
  const {changeQuestionAccount} = await import("@noisia/db");
  const {pool} = await import("@/lib/db");
  return changeQuestionAccount(pool,scope,tranche,transaction);
};

export type Billing={receipt:number};
export type Planning={aggregate?:string;state:"paused"|"ready"|"unavailable";prose?:string;billing?:Billing;plan?:Plan};
export async function choose(r:RequestData, identity:{actor:string;workspace:string;hash:string}, deps:{journal:Ledger;transport:Transport}):Promise<Planning>{
  const scope={...identity,hash:digest([model,identity.hash]),key:r.key,model};
  const {action,...input}=r;
  const fingerprint=digest(input);
  const reservation=await deps.journal(scope,a=>{
    const now=Date.now();
    if(a.lastActivity!==undefined && now-a.lastActivity>=idleMs){
      a.spent=0;
      a.limit=tranche;
    }
    a.lastActivity=now;
    const saved=a.calls[r.key];
    if(saved){
      check(saved.fingerprint===fingerprint);
      const retry=saved.state==="invalid" && saved.input===undefined && action==="ask";
      if(!retry && (saved.state!=="paused" || action!=="continue"))return saved;
    }else check(action==="ask");
    if(saved?.state==="paused" && a.limit<a.spent+hold)a.limit+=tranche;
    if(a.spent+hold>a.limit){
      return a.calls[r.key]={fingerprint,state:"paused" as const,cost:0};
    }
    a.spent+=hold;
    a.calls[r.key]={fingerprint,state:"held",cost:hold};
    return null;
  });
  // A redelivery recomputes the authorized answer, never returns cached evidence.
  if(reservation){
    if(reservation.state==="done" && reservation.plan){
      const [offset,length]=reservation.plan.term.split(":").map(Number);
      return {state:"ready",plan:plan.parse({...reservation.plan,term:r.question.slice(offset!,offset!+length!)}),
        billing:{receipt:reservation.cost}};
    }
    return {state:reservation.state==="paused"?"paused":"unavailable",...(reservation.state==="invalid"?{billing:{receipt:reservation.cost}}:{})};
  }
  let result:Plan|undefined;
  const record:RecordOfCall={fingerprint,state:"invalid",cost:0};
  try{
    const raw=await deps.transport(bodyFor(r.question));
    const response=receipt.pick({id:true,usage:true}).parse(raw);
    record.provider=response.id;
    record.input=response.usage.input_tokens;
    record.output=response.usage.output_tokens;
    record.cost=2*record.input+10*record.output;
    record.state="invalid";
    const message=receipt.parse(raw);
    if(message.stop_reason==="end_turn"){
      const parts=message.content.filter(b=>b.type==="text");
      check(parts.length===1);
      const parsed=plan.parse(JSON.parse(parts[0]!.text!));
      const offset=r.question.indexOf(parsed.term);
      check(offset>=0 && (!parsed.term || parsed.intent==="mentions"));
      record.plan={...parsed,term:offset+":"+parsed.term.length};
      record.state="done";
      result={...parsed,term:r.question.slice(offset,offset+parsed.term.length)};
    }
  }catch{ /* Settle only reported usage, even if the answer failed validation. */ }
  await deps.journal(scope,a=>{
    check(a.calls[r.key]?.state==="held" && a.calls[r.key]?.fingerprint===fingerprint);
    a.spent+=record.cost-hold;
    a.calls[r.key]=record;
  });
  return {state:result?"ready":"unavailable",plan:result,
    billing:{receipt:record.cost}};
}
