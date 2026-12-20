import test from "node:test";
import assert from "node:assert/strict";
import { canonical,digest,putRef,getRefs,rerunInputs,type Entry } from "./data-refs";
import type { Database } from "./data-scope";
import { previous } from "./data-corpus";
import { mentionPage,readMentions,type Search } from "./data-mentions";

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
test("a mention cursor is bound to the actor, workspace, study, selection, ordering and native cut",()=>{
  const filter:Search={orden:"fecha",limite:50,periodo:{from:"2026-01-01",to:"2026-02-01"}};
  const {next}=mentionPage(scope,filter,"first");
  assert.ok(next);
  const again={...filter,cursor:next};
  assert.equal(mentionPage(scope,again,"first").offset,50);
  for (const field of ["workspace","brand","actor","organization","study"])
    assert.throws(()=>mentionPage({...scope,[field]:"changed"},again,"first"));
  assert.throws(()=>mentionPage(scope,again,"new population"));
  assert.throws(()=>mentionPage(scope,{...again,orden:"engagement"},"first"));
  assert.throws(()=>mentionPage(scope,{...again,pais:"MX"},"first"));
  assert.throws(()=>mentionPage(scope,{...again,cursor:"60."+next.split(".")[1]},"first"));
  assert.throws(()=>mentionPage(scope,{...filter,limite:51},"first"));
});
test("the cursor stops before scanning more than ten thousand rows",()=>{
  const f:Search={orden:"fecha",limite:50,periodo:{from:"2026-01-01",to:"2026-02-01"}};
  for(let n=0;n<199;n++) f.cursor=mentionPage(scope,f,"cut").next;
  assert.equal(mentionPage(scope,f,"cut").next,undefined);
  const cursor="10000."+digest(["cut","o","w","b","a","s", {...f,cursor:undefined},10000]).slice(0,24);
  assert.throws(()=>mentionPage(scope,{...f,cursor},"cut"));
});
test("scoped reads and writes set both local limits before authorization",async()=>{
  const visited:string[]=[];
  const pool={connect:async()=>({query:async(sql:string)=>{visited.push(sql);return {rows:[]};},release(){}})} as unknown as Database;
  for(const action of [()=>getRefs(pool,scope,[]),()=>putRef(pool,scope,{} as Entry)]) {
    visited.length=0;
    await assert.rejects(action());
    const setup=visited.slice(1,visited.findIndex(s=>s.includes("FROM"))).join(" ");
    assert.match(setup,/SET LOCAL statement_timeout\s*=\s*'15s'/);
    assert.match(setup,/SET LOCAL idle_in_transaction_session_timeout\s*=\s*'15s'/);
  }
});
