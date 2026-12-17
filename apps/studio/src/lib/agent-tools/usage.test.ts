import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {usageEvent,flushUsage,deliverUsage} from "./usage";
const row={id:randomUUID(),observed_at:new Date(),actor_id:randomUUID(),organization_id:randomUUID(),
  brand_id:randomUUID(),workspace_id:randomUUID(),feature:"preguntas",profile:"analista",profile_version:2,
  model:"claude-sonnet-5-5",estimated_cents:"100",actual_cents:"3.7",paused:true,prompt:"private",email:"private"};
test("agent_spend includes only typed accounting attributes and internal IDs",async()=>{
  assert.deepEqual(usageEvent(row),{event:"agent_spend",uuid:row.id,timestamp:row.observed_at,distinctId:row.actor_id,
    properties:{feature:"preguntas",profile:"analista",profile_version:2,model:row.model,organization_id:row.organization_id,
      brand_id:row.brand_id,workspace_id:row.workspace_id,estimated_cents:100,actual_cents:3.7,paused:true,$process_person_profile:false}});
  assert.equal(usageEvent({...row,model:"private"}).properties.model,null);
  assert.throws(()=>usageEvent({...row,actor_id:"private"}));
  await deliverUsage({NODE_ENV:"test"});
});
test("unconfirmed uploads retain the same event id for retry",async()=>{
  const sent:string[]=[];
  const db={query:async(_:string,ids?:string[])=>{if(ids)sent.push(...ids);return {rows:[row]};}};
  await flushUsage(db as never,{captureImmediate:async()=>{throw Error("lost");}});
  assert.deepEqual(sent,[]);
  await flushUsage(db as never,{captureImmediate:async e=>{assert.equal(e.uuid,row.id);}});
  assert.deepEqual(sent,[row.id]);
});
