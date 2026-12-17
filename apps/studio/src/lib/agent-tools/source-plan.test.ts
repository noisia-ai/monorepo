import assert from "node:assert/strict";
import test from "node:test";
import {sourceQueries,planCapture} from "./source-plan";

const identity={name:"Faro Nueve",aliases:["faro nueve","Nueve Faro","OR (bad*)","a".repeat(510)],
  competitors:[{label:"Rival",aliases:["Rival Sur"]}],categories:[{canonical_name:"Servicios",aliases:[]}]};
const slots=["primary_brand","competitor","category","reference"].map((scope,i)=>({
  scope,slot_key:String(i),desired_state:"active",label:["Primary brand","Rival","Servicios","Other"][i]!
}));

test("an approved identity produces bounded literal queries, excludes retired slots and never executes alias syntax",()=>{
  const files=sourceQueries(identity,[...slots,{...slots[0]!,desired_state:"retired"}]);
  assert.deepEqual(files.map(f=>f.query),['"Faro Nueve" OR "Nueve Faro" OR "OR bad"','"Rival" OR "Rival Sur"','"Servicios"']);
  assert.throws(()=>sourceQueries({...identity,name:"*",aliases:[]},slots));
});

test("the reviewed API covers only its slot and no delegated spend is inferred from approval",async()=>{
  const files=sourceQueries(identity,slots);
  const sent:string[]=[];
  const start=async(slot:string)=>{sent.push(slot);return slot==="1";};
  assert.deepEqual(await planCapture(files,false,start),files);
  assert.deepEqual(sent,[]);
  assert.deepEqual((await planCapture(files,true,start)).map(f=>f.slot),["0","2"]);
  assert.deepEqual(sent,["0","1","2"]);
});

import { sourceThread, sourceTurn, sourceRequest } from "./source-session";
import { digest } from "./contract";
test("source retries bind the displayed failure to one revision and reuse its budget",()=>{
  const root=sourceThread("brand","job",1);
  for(const other of [sourceThread("other","job",1),sourceThread("brand","other",1),sourceThread("brand","job",2)])
    assert.notEqual(root,other);
  const turn=digest(root);
  const data={attempts:{[turn]:{final:{estado:"siguiente"}}}};
  const token=sourceTurn(root,data).token!;
  assert.ok(token.startsWith("retry:"));
  const retry=sourceTurn(root,data,token);
  assert.equal(retry.resume,false);
  assert.notEqual(retry.key,root);
  assert.equal(sourceTurn(root,data).key,root);
  const next=digest(retry.key);
  data.attempts[next]={final:{estado:"propuesta"}};
  assert.throws(()=>sourceTurn(root,data,token));
  assert.deepEqual(sourceTurn(root,{...data,tools:{prepare:next}}),{key:retry.key,token:undefined,resume:false});
  const paused={...data,paused:true,pausedAt:next};
  assert.equal(sourceTurn(root,paused,next).resume,true);
  assert.throws(()=>sourceTurn(root,paused,turn));
});

test("the source request follows the onboarding language",()=>{
  assert.deepEqual(sourceRequest("es-MX"),{language:"es-MX",message:"Prepara las fuentes del brief aprobado."});
  assert.deepEqual(sourceRequest("en-US"),{language:"en-US",message:"Prepare approved sources"});
});
