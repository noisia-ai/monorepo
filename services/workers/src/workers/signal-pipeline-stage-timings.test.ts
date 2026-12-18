import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test from "node:test";
import {flushPipelineEvents,pipelineEvent} from "./usage";

test("pipeline delivery retries the same event without sending cost or payload fields",async()=>{
  const row={workspace_id:randomUUID(),run_id:randomUUID(),id:randomUUID(),observed_at:new Date(),event:"pipeline_stage_progress",
    stage:"map",items:"250",total:"1000",elapsed_ms:"60000",waiting_ms:"100",cause:"storage",prompt:"private",amount:42};
  const event=pipelineEvent(row);
  assert.equal(event.properties.rate_per_minute,250);
  assert.equal(event.properties.remaining_minutes,3);
  assert.doesNotMatch(JSON.stringify(event),/private|amount|prompt/u);
  const sent:string[]=[];
  const db={query:async(sql:string,ids:string[])=>{if(sql.startsWith("DELETE"))sent.push(...ids);return {rows:[row]}}};
  await flushPipelineEvents(db as never,{async captureImmediate(){throw Error("not delivered")}});
  assert.deepEqual(sent,[]);
  await flushPipelineEvents(db as never,{async captureImmediate(value){assert.equal(value.uuid,row.id)}});
  assert.deepEqual(sent,[row.id]);
});
