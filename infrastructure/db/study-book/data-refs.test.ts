import test from "node:test";
import assert from "node:assert/strict";
import { canonical,digest,putRef,getRefs,rerunInputs,type Entry } from "./data-refs";
import type { Database } from "./data-scope";
import { previous } from "./data-corpus";
import { readMentions } from "./data-mentions";

test("canonical keys are recursive, arrays ordered, period alignment is civil",()=>{
  assert.equal(digest({a:{z:2,b:1},x:3}),digest({x:3,a:{b:1,z:2}}));
  assert.notEqual(canonical([1,2]),canonical([2,1]));
  assert.deepEqual(previous({from:"2024-03-01",to:"2024-03-02"}),{from:"2024-02-28",to:"2024-02-29"});
});
const scope={workspace:"w",organization:"o",brand:"b",actor:"a",study:"s",team:true};
test("all storage paths fail closed before any unauthorized table access",async()=>{
  const visited:string[]=[];
  const pool={connect:async()=>({query:async(sql:string)=>{visited.push(sql);return {rows:[]};},release(){}})} as unknown as Database;
  await assert.rejects(getRefs(pool,scope,[]));
  await assert.rejects(rerunInputs(pool,scope,[]));
  await assert.rejects(putRef(pool,scope,{} as Entry));
  await assert.rejects(readMentions(pool,scope,{orden:"fecha",limite:1,periodo:{from:"2026-01-01",to:"2026-02-01"}}));
  assert.ok(!visited.some(v=>/study_refs|signal_studies|FROM mentions/.test(v)));
  assert.equal(visited.filter(v=>v==="ROLLBACK").length,4);
});
