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
