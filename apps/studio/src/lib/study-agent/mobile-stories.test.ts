import test from "node:test";
import assert from "node:assert/strict";
import type {Revision} from "@noisia/db/study-book/composition-revisions";
import {fixture,example} from "./eval";
import {mobileChart} from "../study-stories/mobile-chart";
import {compose,editorialChoice,type Runtime} from "./compose";
import {inspect} from "./gates";
import {permits,sequence} from "./units";
import {resolveDocument} from "../study-data/resolve";

function setup(){
  const doc=fixture(), sources=structuredClone(example), stories=doc.stories!;
  delete doc.stories;
  const revisions:Revision[]=[{id:"page",revision:1,document:doc}];
  const env:Runtime={edition:doc.edition,sources:async()=>sources,store:{
    async read(){return revisions.at(-1)},async replay(){return undefined},
    async save(v){
      const result={...v,id:v.key,revision:revisions.length+1};
      revisions.push(result);
      return result;
    }
  }};
  const save=(attempt:number)=>compose({...env,storyRejections:attempt-1},"historias.guardar",
    {base_revision:1,cambios:stories},"save"+attempt);
  return {doc,sources,stories,save,env,revisions};
}
for(const locale of ["es-MX","en-US"] as const)test("C5 · actionable story diagnostics in "+locale,async()=>{
  const {doc,sources,stories}=setup();
  doc.edition.language=locale;
  const stat=stories.stories[1]!.scenes[1]!;
  assert.ok(stat.type==="stat");
  stat.label="Otra cifra 37";
  stories.stories[1]!.kind="cierre";
  const result=inspect({...doc,stories},sources);
  const find=(id:string)=>result.findings.find(f=>f.id===id && f.bloque?.startsWith("b/"))?.arreglo ?? "";
  assert.match(find("una_cifra_por_pantalla"),locale==="es-MX"?/escena 2.*37.*label/i:/scene 2.*37.*label/i);
  assert.match(find("orden"),locale==="es-MX"?/historia 2.*escena.*capítulo.*cierre/i:/story 2.*scene.*chapter.*clos/i);
});
test("C6 · a 12-category graph becomes six short labels and Others without changing the page",()=>{
  const {doc,sources,stories}=setup();
  const data=sources.refs.q_000000000002;
  for(let i=8;i<=12;i++)data.rows.push({motivo:{k:"m"+i,l:"Categoría extensa "+String.fromCharCode(65+i)},mentions:64,up:40,down:24,saldo:16});
  data.total_rows=data.rows.length;
  data.rows[0]!.motivo={k:"m01",l:"Facilidad para encontrar a tiempo las opciones del menú"};
  const full={...doc,stories};
  const result=inspect(full,sources);
  const chart=result.stories!.stories[1]!.scenes[2]!;
  assert.ok(chart.type==="chart");
  assert.equal(chart.spec.type,"bar");
  const rows=chart.spec.table.rows;
  assert.equal(rows.length,7);
  assert.deepEqual(rows.at(-1)?.motivo,{k:"otros",l:"Otros"});
  assert.equal((rows.at(-1)?.mentions as {value:number}).value,410);
  assert.ok((rows[0]!.motivo as {l:string}).l.length<=24);
  assert.equal(result.page!.slides[2]!.blocks[0]!.chart!.table.rows.length,12);
  assert.deepEqual(result.findings.filter(f=>f.grupo==="historias"),[]);
  assert.deepEqual(resolveDocument(full,sources.refs,{role:"client",locale:"es-MX",theme:sources.theme}).stories,result.stories);
});
test("C7 · the list can link a short voice before proposing stories",()=>{
  assert.equal(permits("pagina.guardar","lista"),true);
  for(const stage of ["lista","historias"])assert.match(sequence().find(s=>s.name===stage)!.prompt,/citas.candidatas.*cortas.*pais.*pagina.guardar/);
});
test("C7/8 · an unavailable voice and a second visible figure become review notes on the second save",async()=>{
  const {doc,stories,save,revisions}=setup();
  const chapter=stories.stories[1]!;
  chapter.scenes.splice(3,1);
  doc.story_list!.items[1]!.scenes.splice(3,1);
  const stat=chapter.scenes[1]!;
  assert.ok(stat.type==="stat");
  stat.context="También {{ref:q_000000000002.mentions[motivo=m02]}}";
  assert.ok((await save(1)).error);
  const saved=await save(2);
  assert.ok(!saved.error,JSON.stringify(saved.data));
  assert.equal(revisions.length,2);
  assert.match(JSON.stringify(revisions[1]?.pending),/voz/i);
  assert.match(JSON.stringify(revisions[1]?.pending),/cifra/i);
});
for(const kind of ["otra lámina","privacidad","sin resolver","otra cifra en prosa"])test("C8 · repeated saves still reject "+kind,async()=>{
  const {stories,save,revisions,env}=setup();
  const stat=stories.stories[1]!.scenes[1]!;
  assert.ok(stat.type==="stat");
  if(kind==="otra lámina")stat.from_slide="s08";
  if(kind==="privacidad")stat.label="Revisa @persona";
  if(kind==="sin resolver")stat.value.ref="q_000000000099";
  if(kind==="otra cifra en prosa")stat.context="{{ref:q_000000000001.mentions}}";
  env.rejections=10;
  for(const n of [1,2,3])assert.ok((await save(n)).error);
  assert.equal(revisions.length,1);
});

test("C5 · matrix failures give both actual and allowed dimensions",()=>{
  const {doc,sources,stories}=setup();
  const data=sources.refs.q_000000000004;
  stories.stories[3]!.scenes[2]={type:"chart",variant:"story",from_slide:"s07",spec:{block:"s07/b1"},focus:"Motivos",note:"Base"};
  for(let i=3;i<=5;i++)data.rows.push({marca:{k:"cliente",l:"Marca"},motivo:{k:"m"+i,l:"Otra"},mentions:32});
  data.total_rows=data.rows.length;
  for(const locale of ["es-MX","en-US"] as const){
    doc.edition.language=locale;
    const issue=inspect({...doc,stories},sources).findings.find(f=>f.id==="limites_moviles" && f.lamina==="s07");
    assert.match(issue?.arreglo ?? "",locale==="es-MX"?/escena.*5.*máximo.*4/i:/scene.*5.*maximum.*4/i);
  }
});

test("V2 · accept a human story suggestion with an order warning",async()=>{
  const {doc,stories,env,revisions}=setup();
  for(const scenes of [stories.stories[0]!.scenes,doc.story_list!.items[0]!.scenes]) {
    const first=scenes[0]!;
    scenes[0]=scenes[1]!;
    scenes[1]=first;
  }
  const head=revisions[0]!;
  head.suggestions=[{name:"historias.guardar",input:{cambios:stories}}];
  await editorialChoice(env,head,"accept","manual",0);
  const saved=revisions.at(-1)!;
  assert.equal(saved.origin,"persona");
  assert.equal(saved.authorship?.stories,"persona");
  assert.match(JSON.stringify(saved.pending),/cover → hook/);
  assert.deepEqual(saved.suggestions,[]);
});
test("V2 · one validation of the draft per story save", async()=>{
  const {doc,stories,sources,save}=setup();
  let visits=0;
  const refs=sources.refs;
  Object.defineProperty(sources,"refs",{get(){visits++;return refs}});
  inspect({...doc,stories},sources);
  const once=visits;
  visits=0;
  await save(1);
  assert.equal(visits,once);
});
function graph(){
  const {doc,stories,sources}=setup();
  const scene=inspect({...doc,stories},sources).stories!.stories[1]!.scenes[2]!;
  assert.ok(scene.type==="chart");
  return scene.spec;
}
test("V2 · rank before grouping mobile bars and preserve the original",()=>{
  const chart=graph();
  const row=(n:number)=>({motivo:{k:"m"+n,l:"Item "+n},mentions:{value:n,text:String(n)}});
  chart.table.rows=[10,20,30,40,50,60,70,80].map(row);
  const output=mobileChart(chart,"es-MX");
  assert.deepEqual(output.table.rows.map(r=>r.mentions),[80,70,60,50,40,30,30].map(n=>row(n).mentions));
  assert.deepEqual(chart.table.rows[0],row(10));
});
for(const type of ["funnel","treemap"] as const)test("V2 · preserve a compact "+type,()=>{
  const chart=graph();
  chart.type=type;
  chart.table.rows=chart.table.rows.slice(0,3);
  assert.equal(mobileChart(chart,"es-MX").type,type);
});

test("V2 · old page wording stays pending without blocking the stories",async()=>{
  const {doc,save,revisions}=setup();
  doc.page.slides[0]!.title="Cómo potenciar el servicio";
  const result=await save(1);
  assert.ok(!result.error,JSON.stringify(result.data));
  assert.ok(revisions.at(-1)?.pending?.length);
});

function brokenPage(){
  const state=setup();
  const block=state.doc.page.slides.find(s=>s.id==="s10")!.blocks[0]!;
  assert.ok("chart" in block && "ref" in block.chart.data);
  block.chart.data.ref="q_000000000099";
  assert.ok(inspect(state.doc,state.sources).findings.some(f=>f.grupo==="cifras" && f.id==="ref_resuelve" && f.lamina==="s10"));
  return state;
}
for(const name of ["historias.guardar","historias.lista","hallazgos.guardar"])test("V3 · keep an unrelated slide's broken reference pending on "+name,async()=>{
  const {doc,env,stories,revisions}=brokenPage();
  const input=name==="historias.guardar"?{cambios:stories}:name==="historias.lista"?{items:doc.story_list!.items}:doc.findings;
  const result=await compose(env,name,{base_revision:1,...input},name);
  assert.ok(!result.error,JSON.stringify(result.data));
  assert.equal(revisions.at(-1)?.revision,2);
  assert.match(JSON.stringify(revisions.at(-1)?.pending),/(Lámina|Slide) 10/);
});
test("V3 · a new story reference is still hard on its own source slide",async()=>{
  const {stories,save,revisions}=brokenPage();
  const scene=stories.stories[1]!.scenes[1]!;
  assert.ok(scene.type==="stat");
  scene.value.ref="q_000000000098";
  const result=await save(3);
  assert.ok(result.error);
  const issues=(result.data as {findings:{lamina:string;id:string}[]}).findings;
  assert.ok(issues.some(f=>f.lamina===scene.from_slide && f.id==="ref_resuelve"));
  assert.ok(!issues.some(f=>f.lamina==="s10"));
  assert.equal(revisions.length,1);
});
