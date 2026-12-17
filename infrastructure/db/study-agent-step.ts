// Shared by leased worker steps and the completed study's edition. The
// reservation and settlement callbacks own their respective DB transactions.
// A settlement failure must never be classified as a transport failure.
export type AgentUsage={input_tokens:number;output_tokens:number;
  cache_creation_input_tokens?:number|null;cache_read_input_tokens?:number|null};
export type StepResult<T>=
  | {kind:"written";value:T;usage:AgentUsage;model:string;request?:string}
  | {kind:"billed";error:string;usage:AgentUsage;model:string;request?:string}
  | {kind:"unused";status:number|"no_stream"}
  | {kind:"unknown";request?:string};

export async function agentStep<M,T,R>(args:{
  reserve:number;price:{input_usd_per_mtok:number;output_usd_per_mtok:number};
  dispatch:(reserve:number)=>Promise<M>;
  send:()=>Promise<StepResult<T>>;
  interrupted:(error:unknown)=>StepResult<T>;
  settle:(marker:M,result:StepResult<T>,charge:number|null)=>Promise<R>;
}){
  if(!Number.isSafeInteger(args.reserve) || args.reserve<1)throw Error("study_cap_invalid");
  const marker=await args.dispatch(args.reserve);
  let result:StepResult<T>;
  try{result=await args.send();}catch(error){result=args.interrupted(error);}
  const charge="usage" in result?studyCharge(result.usage,args.price):result.kind==="unused"?0:null;
  return args.settle(marker,result,charge);
}

export function studyCharge(usage:AgentUsage,price:{input_usd_per_mtok:number;output_usd_per_mtok:number}){
  const amount=Math.ceil((usage.input_tokens+(usage.cache_creation_input_tokens??0)*1.25+
    (usage.cache_read_input_tokens??0)*0.1)*price.input_usd_per_mtok+usage.output_tokens*price.output_usd_per_mtok);
  if(!Number.isSafeInteger(amount) || amount<0)throw Error("invalid_usage");
  return amount;
}
