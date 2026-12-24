import test from "node:test";
import assert from "node:assert/strict";
import type { Unit } from "@noisia/db/study-book/composition-units";
import { fixture, example } from "./eval";
import * as units from "./units";
import { reviewBatches, type Issue } from "./reviewer";
import { syntheticResolvedPage } from "../study-spec/fixtures";

const unit = (name:string, attempt=1) => ({name, key:name+attempt, status:"running", attempt, revision:0, language:"es-MX", thread:"thread", reserved:"2000000"}) as Unit;
const doc=fixture();
const io = {
  async read(){return {revision:1,document:doc}},
  async usage(){return {actual:1810000,bytes:44}},
  async validate(){return []},
  async review():Promise<Issue[]>{return []},
  async turn(){return {paused:false}},
};
const options={language:"es-MX",rules:[],mount:false,restart:false} as const;
const previous = (name:string): Unit[] => units.sequence(doc).slice(0,units.sequence(doc).findIndex(s=>s.name===name))
  .map(s=>({...unit(s.name),status:"done" as const,actual:"1000"}));

for(const reason of ["tool_limit","unidad_incompleta"]) test("A1 · "+reason+" retries twice without authorizing a budget extension", async()=>{
  const rows=previous("historias"), draft={...doc, stories:undefined};
  for(let attempt=1;attempt<=3;attempt++){
    const u=unit("historias",attempt);
    const result=await units.runStage(u,[],{...io,read:async()=>({revision:1,document:draft}),turn:async()=>{
      if(reason==="tool_limit")throw Error(reason);
      return {paused:false};
    }});
    assert.equal(result?.status,"done");
    assert.ok(result.pending.includes(reason));
    rows.push({...u,actual:String(result.actual),status:"done",pending:result.pending});
    const next=units.planUnit(rows,draft,1,{...options,rules:[]});
    assert.equal(next?.name,attempt<3?"historias":undefined);
    if(attempt<3)assert.ok(JSON.parse(next!.instruction).pendientes.includes(reason));
  }
});
test("A1 · a budget pause never schedules a free continuation",async()=>{
  const result=await units.runStage(unit("historias"),[],{...io,turn:async()=>({paused:true})});
  assert.equal(result?.status,"paused");
  assert.ok(result.pause);
});
test("A2 · disconnection resumes a single turn, logs only provider metadata and degrades after backoff",async t=>{
  const logs:unknown[]=[], waits:number[]=[];
  t.mock.method(console,"warn",(...args:unknown[])=>logs.push(args));
  const result=await units.runStage(unit("revision"),[],{...io,sleep:async ms=>{waits.push(ms)},turn:async()=>{
    throw Object.assign(Error("secret content"),{status:503,request_id:"req_123",headers:{"x-api-key":"private"}});
  }});
  assert.deepEqual(waits,[5000,30000]);
  assert.equal(logs.length,3);
  const log=JSON.stringify(logs);
  for(const word of ["anthropic","503","req_123","revision"])assert.match(log,new RegExp(word));
  assert.doesNotMatch(log,/secret|private|api-key/);
  assert.equal(result?.status,"done");
  assert.equal(result.actual,1810000);
  assert.ok(result.pending.includes("proveedor_no_disponible"));
});
test("A3 · repair the glossary after tool_limit without replacing the reading guide",async()=>{
  const d=fixture(), slide=d.page.slides[1]!;
  slide.blocks=[{id:"b1",component:"glossary",area:"main",text:{label_1:"Motivo",body_1:"Razón de compra"},data:{}}];
  const u=unit("apertura");
  let revision=1;
  const result=await units.runStage(u,[],{...io,read:async()=>({revision,document:d}),openingRefs:async()=>example.refs,
    turn:async()=>{throw Error("tool_limit")},
    repairOpening:async()=>{
      const changes=units.openingPatch(d,"q_000000000001");
      const {patch}=await import("./compose");
      patch(d,changes);
      revision++;
    }});
  assert.equal(result?.status,"done");
  assert.ok(units.complete(u,revision,d,example.refs));
  assert.match(JSON.stringify(d.page.slides[1]),/Razón de compra/);
  assert.ok(!result.pending.includes("unidad_incompleta"));
});
const high:Issue={lamina:"s01",severidad:"alto",regla:"cifra",detalle:"Cifra interna",arreglo:"Retírala"};
test("B4 · retry only the unanswered batch, preserving its hold",async()=>{
  const costs:(number|null)[]=[], ids:string[]=[];
  const issues=await reviewBatches({...syntheticResolvedPage,slides:syntheticResolvedPage.slides.slice(0,5)},1,{
    async reserve(ticket){return {ticket}},async settle(_,n){costs.push(n)},async open(){return []},async dismiss(){}
  },1000000,async ({body})=>{
    ids.push(JSON.parse(body).slides[0].id);
    if(ids.length===1)throw Object.assign(Error("outage"),{status:503});
    return {input:5,output:5,text:JSON.stringify({issues:ids.length===2?[high]:[]})};
  },async(_,slides)=>({data:{ids:slides,findings:[]},images:slides.map(()=>"fake")}));
  assert.deepEqual(ids,["s01","s01","s05"]);
  assert.deepEqual(costs,[null,90,90]);
  assert.deepEqual(issues,[high]);
});
test("B4 · unresolved high findings become notes after one correction",async()=>{
  const rows=previous("revision");
  let calls=0;
  {
    const u=unit("revision");
    const result=await units.runStage(u,[],{...io,review:async()=>[high],turn:async issues=>{
      calls++; assert.deepEqual(issues,[high]); return {paused:false};
    }});
    assert.equal(result?.status,"done");
    rows.push({...u,actual:"10000",status:"done",pending:result.pending});
    assert.ok(result.pending.includes("revision_alta"));
    assert.equal(units.nextStage(rows,doc)?.name,"lista");
  }
  assert.equal(calls,1);
});

for (const name of ["plan","hallazgos","revision","historias","listo"]) test("V2 · provider recovery for "+name,()=>{
  const rows=previous(name);
  const partial=name==="plan"?undefined:name==="hallazgos"?{...doc,findings:undefined}:doc;
  for(let n=1;n<=3;n++){
    rows.push({...unit(name,n),status:"done",pending:["proveedor_no_disponible"]});
    const next=units.planUnit(rows,partial,1,{...options,rules:[]});
    if(n<3){
      assert.equal(next?.name,name);
      assert.ok(next?.rotate);
      assert.deepEqual(JSON.parse(next.instruction).pendientes,["proveedor_no_disponible"]);
    } else assert.notEqual(next?.name,name);
  }
});
test("V2 · no empty prerequisites even after repeated exhausted tool budgets",()=>{
  for(const name of ["plan","hallazgos"]){
    const rows=previous(name);
    for(let n=1;n<=4;n++)rows.push({...unit(name,n),status:"done",pending:["unidad_incompleta","falta_"+name]});
    assert.equal(units.nextStage(rows,name==="plan"?undefined:{...doc,findings:undefined}),undefined);
    assert.notEqual(units.nextStage(rows,doc)?.name,name);
  }
});
test("V2 · keep high review findings across revisions until superseded",async()=>{
  const {currentPending}=await import("./notices");
  const history=[{name:"revision",status:"done",pending:["revision_alta"]}];
  assert.deepEqual(currentPending(undefined,{revision:5},history),["revision_alta"]);
  assert.deepEqual(currentPending(undefined,{revision:5},[...history,{name:"revision",status:"done",pending:[]}]),[]);
});
test("V2 · resolved prerequisites and stories leave no stale notices",async()=>{
  const {currentPending}=await import("./notices");
  const history=["plan","hallazgos","historias"].map(name=>({name,revision:1,status:"done",
    pending:["unidad_incompleta",...(name==="historias"?[]:["falta_"+name])]}));
  const head={revision:2,document:doc};
  assert.deepEqual(currentPending(history.at(-1),head,history),[]);
  const partial={...head,document:{...doc,stories:undefined}};
  assert.deepEqual(currentPending(history.at(-1),partial,history),["unidad_incompleta"]);
});

for(const name of ["apertura","cierre","revision"])test("V3 · clear resolved "+name+" without hiding a missing stage",async()=>{
  const {currentPending}=await import("./notices");
  const history=[{name,status:"done",revision:1,pending:["unidad_incompleta"]}];
  const partial=fixture();
  partial.page.slides=partial.page.slides.filter(s=>name==="revision"?false:!s.blocks.some(b=>b.component===(name==="apertura"?"conversation_total":"closing")));
  assert.deepEqual(currentPending(undefined,{revision:2,document:partial},history),["unidad_incompleta"]);
  assert.deepEqual(currentPending(undefined,{revision:3,document:doc},history),[]);
});

test("V3 · unresolved opening needs the actual total, not just a mentions pointer",async()=>{
  const {currentPending}=await import("./notices");
  const history=[{name:"apertura",status:"done",revision:1,pending:["unidad_incompleta"]}];
  const head={revision:3,document:doc};
  assert.deepEqual(currentPending(undefined,head,history,{}),["unidad_incompleta"]);
  assert.deepEqual(currentPending(undefined,head,history,example.refs),[]);
});

test("before review a missing chapter voice is sourced from the scoped motive and never from another market",async()=>{
  const {voiceChanges}=await import("./voices");
  const draft=fixture();
  draft.page.slides=draft.page.slides.filter(s=>!s.blocks.some(b=>b.component==="quote_bubble"));
  const calls:string[]=[];
  const changes=await voiceChanges(draft,{},{"slide:s04":"persona"},async motivo=>{
    calls.push(motivo);
    const q=example.refs.c_000000000001;
    return [{...q,motive:motivo,country:"AR"},{...q,id:"c_000000000003",motive:motivo,country:"MX"}];
  });
  assert.deepEqual(calls,["m01"]);
  assert.equal(changes.length,1);
  assert.equal(changes[0]?.lamina,"s03");
  assert.match(JSON.stringify(changes),/c_000000000003/);
  assert.doesNotMatch(JSON.stringify(changes),/c_000000000001/);
});
test("tool failures never echo a client message into Studio logs",async t=>{
  const {toolFailure}=await import("./compose");
  const logs:unknown[]=[];
  t.mock.method(console,"error",(...args:unknown[])=>logs.push(args));
  toolFailure(Error("private customer body"));
  assert.doesNotMatch(JSON.stringify(logs),/private customer/);
});

test("B.6b · an exhausted chapter cannot advance into a later stage",()=>{
  const name="capitulo-"+doc.plan.chapters[0]!.id;
  const rows=previous(name);
  const partial=fixture();
  partial.page.slides=partial.page.slides.filter(s=>s.chapter!==name.slice(9));
  for(let n=1;n<=3;n++){
    rows.push({...unit(name,n),status:"done",pending:["unidad_incompleta"]});
    assert.equal(units.nextStage(rows,partial)?.name,n===3?undefined:name);
  }
});

test("B.6b · older sweeps cannot restart a missing chapter after skipping ahead",()=>{
  const partial=fixture();
  const name="capitulo-"+partial.plan.chapters[0]!.id;
  partial.page.slides=partial.page.slides.filter(s=>s.chapter!==name.slice(9));
  const rows=previous(name);
  for(let n=1;n<=3;n++)rows.push({...unit(name,n),status:"done",pending:["unidad_incompleta"]});
  rows.push({...unit("cierre"),status:"done"});
  assert.equal(units.nextStage(rows,partial),undefined);
  rows.push({...unit("listo"),status:"done"});
  assert.deepEqual(units.studyProgress(rows,partial).filter(r=>r.status==="current"),
    [{label:"chapter",number:1,status:"current"}]);
});
