import { setTimeout as delay } from "node:timers/promises";
import { setMaxListeners } from "node:events";
import { llmCostMicroUsdV1, type FacetInput, type LlmPriceV1, type LlmUsageV1 } from "@noisia/query-engine";
import type { createSignalLabelingStoreV1, LabelingRunV1, LabelingCallV1, LabelingCallProposalV1 } from "@noisia/db";
import { validateJevResponseV1, jevProviderErrorV1, type JevProviderV1, type JevRawResponseV1,
  type JevRequestV1, type JevResponseV1, type JevProviderErrorV1 } from "../providers/typesafe-jev";

// Coalesce simultaneous slots and receipts. Each caller waits for its own
// database commit before sending or taking another slot.
function coalesce<T>(write:(rows:T[])=>Promise<void>){
  let queue:Array<{row:T;resolve:()=>void;reject:(e:unknown)=>void}>=[];
  return (row:T)=>new Promise<void>((resolve,reject)=>{
    queue.push({row,resolve,reject});
    if(queue.length===1)setTimeout(()=>{
      const batch=queue;queue=[];
      void write(batch.map(item=>item.row)).then(()=>batch.forEach(item=>item.resolve()),
        error=>batch.forEach(item=>item.reject(error)));
    },2);
  });
}

export const jevUsageV1 = (usage:JevResponseV1["usage"]):LlmUsageV1 => ({...usage,cache_read_input_tokens:0,
  cache_creation_input_tokens:0,cache_creation:{ephemeral_5m_input_tokens:0,ephemeral_1h_input_tokens:0}});
/** Shared page transport: one lease, durable raw before settlement, multi-row application.
 * JEV requests remain individual. A consumer may bound work through durable persistence. */
export async function processJevLabelingPageV1<Input extends FacetInput,Result>(args:{
  run_id:string;store:ReturnType<typeof createSignalLabelingStoreV1<Input,Result>>;provider:JevProviderV1;
  drain?:AbortSignal;lease_renewal_ms?:number;hooks:{
    price(run:LabelingRunV1):LlmPriceV1;
    propose(run:LabelingRunV1,inputs:Input[]):LabelingCallProposalV1<Input>[];
    map(run:LabelingRunV1,call:LabelingCallV1<Input>,parsed:JevResponseV1):Result[];
    error(run:LabelingRunV1,call:LabelingCallV1<Input>,code:string,unknown:boolean):Result[];
    labeled(result:Result):boolean;
    invalidUsage?(failure:JevProviderErrorV1):JevResponseV1["usage"]|undefined;
    fail_on_error?:boolean;
    durable_raw_per_response?:boolean;
    recovery_only?:boolean;
    max_in_flight?(run:LabelingRunV1):number|undefined;
  };
}){
  const {store,provider,hooks}=args,run=await store.claim(args.run_id);
  if(!run)return {status:"not_claimed"};
  const cancellation=new AbortController();setMaxListeners(201,cancellation.signal);
  let leaseError:unknown,renewal:Promise<void>|undefined;
  const interval=args.lease_renewal_ms??60_000;
  if(!Number.isSafeInteger(interval)||interval<1||interval>60_000){await store.release(run);throw new Error("jev_renewal_interval_invalid");}
  const heartbeat=setInterval(()=>{
    if(renewal||cancellation.signal.aborted)return;
    renewal=store.renew(run).catch(error=>{leaseError=error;cancellation.abort();}).finally(()=>{renewal=undefined;});
  },interval);heartbeat.unref?.();
  try{
    const price=hooks.price(run);
    const maxInFlight=hooks.max_in_flight?.(run);
    if(maxInFlight!==undefined&&(!Number.isSafeInteger(maxInFlight)||maxInFlight<1||maxInFlight>200))throw new Error("jev_page_concurrency_invalid");
    const fast=Boolean(store.dispatch && store.checkpoint);
    const limit=fast?1000:200;
    const dispatch=coalesce<string>(ids=>store.dispatch!(run,ids));
    type Entry={id:string;raw:string|null;attempts:number;throttled:number;rejected?:boolean};
    const writeJournal=coalesce<Entry>(rows=>store.checkpoint!(run,rows));
    async function journal(entry:Entry){
      for(let retry=0;;retry++){
        try{return await writeJournal(entry);}
        catch(error){
          console.warn("[mass-labeling] checkpoint write failed",{call:entry.id,retry});
          if(retry===2)throw error;
          await delay(25*2**retry);
        }
      }
    }
    const pending=(await store.calls(run)).filter(call=>!call.results_applied);
    if(hooks.fail_on_error&&pending.some(call=>call.status==="unknown"&&!call.raw_body)){
      await store.fail(run,"labeling_outcome_unknown");return {status:"outcome_unknown"};
    }
    let calls=(hooks.recovery_only?pending.filter(call=>Boolean(call.raw_body)):pending).slice(0,limit);
    if(hooks.recovery_only&&!calls.length)return {status:"recovery_unavailable"};
    if(!calls.length&&!run.error_code&&!hooks.recovery_only){
      const proposals=hooks.propose(run,await store.inputs(run));
      if(proposals.length)calls=(await store.reserve(run,proposals)).slice(0,limit);
    }
    const reserved=run.error_code?[]:calls.filter(call=>call.status==="reserved"&&!call.raw_body);
    if(reserved.length&&!fast)await store.markSubmitting(run,reserved);
    // Check policy after acquiring a rate slot, including HTTP retries.
    let slots=0,checking:Promise<void>|undefined;
    async function authorizeSend(){
      while(!slots){
        cancellation.signal.throwIfAborted();
        checking??=store.markSubmitting(run!,reserved).then(()=>{slots=64;}).catch(error=>{
          leaseError??=error;cancellation.abort();throw error;
        }).finally(()=>{checking=undefined;});
        await checking;
      }
      cancellation.signal.throwIfAborted();
      slots--;
    }
    const deferred=new Set<string>();
    const stopped=Error("jev_draining");
    let blocked:string|undefined;
    const rawPage:Array<{call:LabelingCallV1<Input>;raw:string}>=[];
    for(const call of calls){
      const staged=(call as typeof call & {jev_checkpoint?:string}).jev_checkpoint;
      if(staged&&!call.raw_body)rawPage.push({call,raw:staged});
    }
    const errors:Array<{call:LabelingCallV1<Input>;unknown:boolean;code:string;transport?:boolean}>=[];
    let nextCall=0;
    const workerCount=Math.min(reserved.length,maxInFlight??reserved.length);
    await Promise.all(Array.from({length:workerCount},async()=>{
      for(;;){
        const call=reserved[nextCall++];
        if(!call)return;
        if(fast&&cancellation.signal.aborted)return;
        // A fast reservation is still reserved until beforeSend. Stop taking
        // new work, keeping the dispatched calls and their heartbeat alive.
        if(fast&&(blocked||args.drain?.aborted)){deferred.add(call.id);continue;}
        let sent=false;
        try{
          const raw=await provider.evaluate(call.request as JevRequestV1,{signal:cancellation.signal,
            ...(fast?{beforeSend:async()=>{
              if(blocked||args.drain?.aborted)throw stopped;
              await authorizeSend();
              if(blocked||args.drain?.aborted)throw stopped;
              if(!sent){
                await dispatch(call.id);
                if(blocked||args.drain?.aborted){
                  await journal({id:call.id,raw:null,attempts:0,throttled:0,rejected:true});
                  throw stopped;
                }
                sent=true;
              }
            }}:{})});
          const encoded=JSON.stringify(raw);
          if(fast){
            if(!sent)throw Error("jev_dispatch_missing");
            rawPage.push({call,raw:encoded});
            await journal({id:call.id,raw:encoded,attempts:raw.attempts??1,throttled:raw.throttled??0});
          }else{
            if(hooks.durable_raw_per_response)await store.persistRaw(run,call,encoded);
            rawPage.push({call,raw:encoded});
          }
        }catch(error){
          if(!sent && error===stopped){deferred.add(call.id);continue;}
          const failure=jevProviderErrorV1(error);
          if(fast){
            if(sent && failure.evidence.attempts!==undefined){
              const rejected=failure.outcome==="definitely_not_sent";
              if(rejected && /^jev_http_40[123]$/u.test(failure.code))blocked=failure.code;
              try{await journal({id:call.id,raw:null,attempts:failure.evidence.attempts,
                throttled:failure.evidence.throttled??0,rejected});}
              catch(writeError){leaseError??=writeError;cancellation.abort();return;}
              if(rejected){deferred.add(call.id);continue;}
            }else{leaseError??=error;cancellation.abort();return;}
          }
          errors.push({call,unknown:failure.outcome!=="definitely_not_sent",code:failure.code,transport:true});
        }
      }
    }));
    try{if(rawPage.length&&(fast||!hooks.durable_raw_per_response))await store.persistRawPage(run,rawPage);}
    catch(error){if(hooks.fail_on_error){await store.markFailed(run,rawPage.map(page=>page.call),true);
      await store.fail(run,"labeling_outcome_unknown");}throw error;}
    if(renewal)await renewal;
    if(leaseError){
      for(const unknown of [false,true]){const group=errors.filter(error=>error.unknown===unknown);
        if(group.length)await store.markFailed(run,group.map(error=>error.call),unknown);}
      throw leaseError;
    }
    const results:Array<{call:LabelingCallV1<Input>;results:Result[]}>=[];
    const settlement:Array<{call:LabelingCallV1<Input>;usage:LlmUsageV1;settled_micro_usd:number;stop_reason:string}>=[];
    const latencies:number[]=[];
    const byId=new Map(rawPage.map(page=>[page.call.id,page.raw]));
    for(const call of calls){
      if(deferred.has(call.id))continue;
      const rawText=byId.get(call.id)??call.raw_body;
      if(!rawText){if(!errors.some(error=>error.call.id===call.id))errors.push({call,unknown:call.status!=="failed",
        code:call.status==="failed"?"jev_definitely_not_sent":"jev_outcome_unknown"});continue;}
      try{
        const raw=JSON.parse(rawText) as JevRawResponseV1,parsed=validateJevResponseV1(call.request as JevRequestV1,raw);
        const mapped=hooks.map(run,call,parsed),usage=jevUsageV1(parsed.usage);
        settlement.push({call,usage,settled_micro_usd:llmCostMicroUsdV1(usage,price),stop_reason:"completed"});
        results.push({call,results:mapped});latencies.push(raw.latency_ms);
      }catch(error){
        const failure=jevProviderErrorV1(error),observed=hooks.invalidUsage?.(failure)??failure.evidence.usage;
        if(observed){const usage=jevUsageV1(observed);settlement.push({call,usage,settled_micro_usd:llmCostMicroUsdV1(usage,price),stop_reason:failure.code});
          results.push({call,results:hooks.error(run,call,failure.code,false)});
          if(hooks.fail_on_error)errors.push({call,unknown:false,code:failure.code});
        }else errors.push({call,unknown:true,code:failure.code});
      }
    }
    const combined=fast && !errors.length && settlement.length>0 &&
      settlement.length===reserved.length && reserved.length===calls.length;
    if(!combined&&settlement.length)await store.settlePage(run,settlement);
    for(const unknown of [false,true]){
      const group=errors.filter(error=>error.unknown===unknown&&!settlement.some(page=>page.call.id===error.call.id));
      if(group.length)await store.markFailed(run,group.map(error=>error.call),unknown);
      for(const error of group){const mapped=hooks.error(run,error.call,error.code,unknown);if(mapped.length)results.push({call:error.call,results:mapped});}
    }
    if(results.length)await store.apply(run,results,combined?settlement:undefined);
    if(blocked && !errors.some(error=>error.unknown)){
      await store.fail(run,blocked);
      return {status:"failed",roots:results.length};
    }
    if(hooks.fail_on_error&&errors.length)await store.fail(run,errors.some(error=>error.unknown)?"labeling_outcome_unknown":errors[0]!.code);
    if(hooks.fail_on_error&&errors.some(error=>error.transport))throw new Error(errors.find(error=>error.transport)!.code);
    latencies.sort((a,b)=>a-b);
    return {status:await store.finish(run),roots:calls.length-deferred.size,labeled:results.filter(page=>page.results.some(hooks.labeled)).length,
      unresolved_billing_requests:errors.filter(error=>error.unknown).length,
      settled_micro_usd:settlement.reduce((sum,page)=>sum+page.settled_micro_usd,0),
      p50_ms:latencies[Math.ceil(latencies.length*0.5)-1]??null,p95_ms:latencies[Math.ceil(latencies.length*0.95)-1]??null};
  }catch(error){
    const code=error&&typeof error==="object"&&"code"in error?String(error.code):"";
    if(["labeling_forbidden","labeling_policy_changed","labeling_preparation_changed","labeling_context_changed",
      "labeling_cap_exhausted","labeling_daily_cap_exhausted","labeling_raw_receipt_invalid"].includes(code))await store.fail(run,code);
    throw error;
  }finally{clearInterval(heartbeat);if(renewal)await renewal;await store.release(run);}
}
