import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {usageEvent,flushUsage,startUsageDelivery} from "./usage";
const row={id:randomUUID(),observed_at:new Date(),actor_id:randomUUID(),organization_id:randomUUID(),
  brand_id:randomUUID(),workspace_id:randomUUID(),feature:"preguntas",profile:"analista",profile_version:2,
  model:"claude-sonnet-5-5",estimated_cents:"100",actual_cents:"3.7",paused:true,prompt:"private",email:"private"};
test("agent_spend includes only typed accounting attributes and internal IDs",async()=>{
  assert.deepEqual(usageEvent(row),{event:"agent_spend",uuid:row.id,timestamp:row.observed_at,distinctId:row.actor_id,
    properties:{feature:"preguntas",profile:"analista",profile_version:2,model:row.model,organization_id:row.organization_id,
      brand_id:row.brand_id,workspace_id:row.workspace_id,estimated_cents:100,actual_cents:3.7,paused:true,$process_person_profile:false}});
  assert.equal(usageEvent({...row,model:"private"}).properties.model,null);
  assert.throws(()=>usageEvent({...row,actor_id:"private"}));
  for (const feature of ["fuentes","preguntas","motor","estudios"] as const)
    assert.equal(usageEvent({...row,feature,actor_id:null}).distinctId,"system:"+feature);
  assert.throws(()=>usageEvent({...row,feature:"invalid",actor_id:null} as unknown as typeof row));
});
test("disabled delivery warns once at startup without logging credentials", t=>{
  const warnings:string[]=[];
  t.mock.method(console,"warn",(text:string)=>warnings.push(text));
  assert.equal(startUsageDelivery({} as never,{NODE_ENV:"test",POSTHOG_KEY:"synthetic"}),undefined);
  assert.deepEqual(warnings,["[usage] delivery disabled, missing POSTHOG_HOST"]);
  assert.equal(startUsageDelivery({} as never,{NODE_ENV:"test"}),undefined);
  assert.deepEqual(warnings.slice(1),["[usage] delivery disabled, missing POSTHOG_KEY, POSTHOG_HOST"]);
});
test("unconfirmed uploads retain the same event id for retry",async()=>{
  const sent:string[]=[];
  const db={query:async(_:string,ids?:string[])=>{if(ids)sent.push(...ids);return {rows:[row]};}};
  await flushUsage(db as never,{captureImmediate:async()=>{throw Error("lost");}});
  assert.deepEqual(sent,[]);
  await flushUsage(db as never,{captureImmediate:async e=>{assert.equal(e.uuid,row.id);}});
  assert.deepEqual(sent,[row.id]);
});

import {usageDestination} from "./usage";
test("the real SDK reports delivery only on an acknowledged POST and retains its UUID",async()=>{
  let sent=0;
  let status=503;
  const sink=usageDestination("synthetic","https://analytics.example.invalid",async(url,options)=>{
    assert.equal(new URL(String(url)).origin,"https://analytics.example.invalid");
    assert.equal(options?.method,"POST");
    assert.equal(options?.redirect,"error");
    const {batch}=JSON.parse(String(options?.body));
    assert.equal(batch.length,1);
    assert.equal(batch[0].uuid,row.id);
    assert.equal(batch[0].event,"agent_spend");
    assert.equal(batch[0].distinct_id,row.actor_id);
    assert.ok(!JSON.stringify(batch).includes("private"));
    sent++;
    return new Response(null,{status});
  });
  await assert.rejects(sink.captureImmediate(usageEvent(row)),/delivery_unconfirmed/);
  status=200;
  await sink.captureImmediate(usageEvent(row));
  assert.equal(sent,2);
});

test("the worker drains on startup, does not overlap batches and waits at shutdown",async()=>{
  let leases=0;
  let unblock!:()=>void;
  const waiting=new Promise<void>(resolve=>{unblock=resolve;});
  const db={async query(){leases++;await waiting;return {rows:[]};}};
  const job=startUsageDelivery(db as never,{POSTHOG_KEY:"synthetic",POSTHOG_HOST:"https://example.invalid"},
    ()=>({async captureImmediate(){throw Error("unexpected");}}),1)!;
  await new Promise(resolve=>setTimeout(resolve,15));
  assert.equal(leases,1);
  let stopped=false;
  const done=job.close().then(()=>{stopped=true;});
  await Promise.resolve();
  assert.equal(stopped,false);
  unblock();
  await done;
  assert.equal(stopped,true);
});
