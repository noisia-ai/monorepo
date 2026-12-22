import assert from "node:assert/strict";
import test from "node:test";
import { syntheticDocument, syntheticRefs, syntheticResolvedPage as page } from "../study-spec/fixtures";
import { resolveDocument } from "../study-data/resolve";
import { renderStudyDocument } from "./document";
import { example, libraryPage } from "./samples";
import { chartGates } from "./gates-chart";
import { chartOptions } from "./options";

const layout = {surface:"page",width:1700,height:690,locale:"es-MX"} as const;
const resolved = (refs = syntheticRefs) => resolveDocument(syntheticDocument,refs,{role:"team",locale:"es-MX",theme:page.theme}).page;

test("R1 · only cover and closing carry the real wordmark",()=>{
  const html = renderStudyDocument(page,{mode:"print"}).split("<body>")[1]!;
  assert.equal(html.includes("<strong>noisia</strong>"),false);
  assert.equal(html.match(/<img [^>]*data-study-logo=""/g)?.length,2);
  assert.ok(!renderStudyDocument(page,{mode:"print",slides:["s02"]}).includes("data-study-logo"));
});
test("R15 · evidence gets the study base instead of a signature",()=>{
  const item = resolved().slides[4]!;
  assert.match(item.footnote,/Conversación recolectada.*México.*enero.*marzo.*2026/);
  const html = renderStudyDocument(page,{mode:"print",slides:[item.id]});
  assert.ok(html.includes(item.footnote));
});
test("R14 · a month used as a bar label cannot become Other",()=>{
  const {table}=example("line");
  const rows=["2026-02","otros","2025-12"].map((k,i)=>({...table.rows[i]!,mes:{k,l:k==="otros"?"Otros":k}}));
  const option=chartOptions({type:"bar",title:"Actividad",encoding:{label:"mes",value:"mentions"},
    table:{...table,rows,flags:["agrupado_otros"]}},layout) as {xAxis:{data:string[]};series:[{data:{value:number|null}[];smooth:number;connectNulls:boolean}]};
  const ticks=option.xAxis.data;
  assert.doesNotMatch(ticks.join(),/Otros/);
  assert.match(ticks.join(),/dic.*25.*ene.*26.*–.*feb/i);
  assert.equal(option.series[0].data[1]!.value,null);
});
test("R14 · a suppressed month keeps its date and hides all measures",()=>{
  const refs=structuredClone(syntheticRefs);
  refs.q_000000000003.rows[1]!.mentions=3;
  const line=resolved(refs).slides[5]!.blocks[0]!.chart!;
  assert.deepEqual(line.table.rows[1]?.mes,{k:"2026-02",l:"febrero"});
  assert.equal(line.table.rows[1]?.mentions,null);
  const option=chartOptions(line,layout) as {xAxis:{data:string[]};series:[{data:{value:number|null}[];smooth:number;connectNulls:boolean}]};
  assert.ok(option.series[0].smooth);
  assert.equal(option.series[0].connectNulls,false);
  assert.match(option.xAxis.data[1]!,/feb.*–/i);
});
test("without photos both cover types paint the theme background",()=>{
  for (const component of ["cover","chapter_divider"]) {
    const slide=libraryPage.slides.find(s=>s.blocks[0]?.component===component)!;
    const html=renderStudyDocument({...libraryPage,slides:[{...slide,image:undefined,blocks:[{...slide.blocks[0]!,assets:{}}]}]},{mode:"print"});
    assert.ok(/<img [^>]*data-study-background="theme"[^>]*src="data:image\/jpeg;base64,/.test(html));
  }
});

test("R9 · a missing matrix brand also suppresses the other marks on that slide",()=>{
  const cards=libraryPage.slides.find(s=>s.blocks[0]?.component==="brand_cards")!.blocks[0]!;
  const matrix=libraryPage.slides.find(s=>s.blocks[0]?.component==="motive_brand_matrix")!.blocks[0]!;
  const slide={...page.slides[6]!,layout:"two" as const,blocks:[
    {...cards,area:"left" as const},{...matrix,id:"b2",area:"right" as const,assets:{...matrix.assets}}]};
  const render=()=>renderStudyDocument({...page,slides:[slide]},{mode:"print"});
  assert.equal(render().match(/data-brand-mark="logo"/g)?.length,6);
  delete slide.blocks[1]!.assets.logo_2;
  assert.ok(!render().includes('data-brand-mark="logo"'));
  assert.equal(render().match(/data-brand-mark="name"/g)?.length,3);
});

test("white label never inherits Noisia signature, contact or artwork",()=>{
  const html=renderStudyDocument({...page,theme:{...page.theme,logo:"ninguno",firma:"Agencia Sintética",contact:"Equipo local"}},
    {mode:"print",slides:["s01","s12"]}).split("<body>")[1]!;
  assert.ok(html.includes("Equipo local") && html.includes("Agencia Sintética"));
  assert.ok(!/data-study-logo|hola@noisia|Ferdinand/.test(html));
});

test("R14 · audit catches an aggregate on a calendar axis even in a panel",()=>{
  const data=syntheticRefs.q_000000000003;
  const result=chartGates({type:"line",data:{ref:data.ref},encoding:{time:"mes",value:"mentions"},
    title:{kind:"datos",text:"Serie"}},data,{surface:"page",lamina:"s06",option:{xAxis:[{data:["ene","Otros"]}]}});
  assert.ok(result.some(f=>f.id==="tipo_cuenta" && f.detalle.includes("Otros")));
});

test("chapter opener reuses two measured facts with their real labels and base",()=>{
  const doc=structuredClone(syntheticDocument);
  doc.findings.claims[0]!.refs.push("q_000000000002.mentions[motivo=m02]");
  doc.page.slides.splice(2,0,{...doc.page.slides[2]!,id:"s13",title:"Elegir",blocks:[
    {component:"chapter_divider",id:"b1",area:"main",text:{},data:{}}]});
  const result=resolveDocument(doc,syntheticRefs,{role:"client",theme:page.theme,locale:"es-MX"}).page.slides[2]!;
  assert.equal(result.blocks[0]!.text.subtitle,"¿Qué destaca?");
  assert.equal(result.blocks[0]!.values.figure_1?.value,300);
  assert.equal(result.blocks[0]!.values.figure_2?.value,240);
  assert.match(result.blocks[0]!.text.label_2!,/Precio/);
  assert.match(result.footnote,/Menciones del motivo.*México.*enero/);
});

test("R14 · a missing month is marked only on the affected panel",()=>{
  const chart=example("small_multiples");
  chart.table.rows.splice(1,1);
  const option=chartOptions(chart,layout) as {xAxis:{data:string[]}[]};
  assert.match(option.xAxis[0]!.data[1]!,/feb.*–/i);
  assert.doesNotMatch(option.xAxis[1]!.data[1]!,/–/);
});

test("the chapter opener prioritizes the two references in its subtitle",()=>{
  const doc=structuredClone(syntheticDocument);
  const subtitle="{{ref:q_000000000002.mentions[motivo=m02]}} por precio y {{ref:q_000000000002.mentions[motivo=m01]}} por facilidad.";
  doc.page.slides.splice(2,0,{...doc.page.slides[2]!,id:"s13",title:"Elegir",blocks:[
    {component:"chapter_divider",id:"b1",area:"main",text:{subtitle},data:{}}]});
  const result=resolveDocument(doc,syntheticRefs,{role:"client",theme:page.theme,locale:"es-MX"}).page.slides[2]!;
  const block=result.blocks[0]!;
  assert.equal(block.values.figure_1?.value,240);
  assert.equal(block.values.figure_2?.value,300);
  assert.match(block.text.label_1!,/Precio/);
  assert.match(block.text.subtitle!,/240 por precio y 300/);
});

test("campaign keeps the supporting illustration when provided",()=>{
  const slide=libraryPage.slides.find(s=>s.blocks[0]?.component==="recommendations")!;
  const mark=libraryPage.slides.find(s=>s.blocks[0]?.component==="brand_cards")!.blocks[0]!.assets.logo_1!;
  const block={...slide.blocks[0]!,assets:{image_1:mark}};
  const html=renderStudyDocument({...libraryPage,slides:[{...slide,blocks:[block]}]},{mode:"print"});
  assert.ok(html.includes('src="'+mark+'"'));
});

test("R14 · a calendar on a matrix axis retains the gap and excludes the aggregate",()=>{
  const chart=example("small_multiples");
  const rows=chart.table.rows.slice(0,3).map((r,i)=>i===1?{...r,mes:{k:"otros",l:"Otros"}}:r);
  for (const horizontal of [true,false]) {
    const encoding=horizontal?{x:"mes",y:"red",value:"mentions"}:{x:"red",y:"mes",value:"mentions"};
    const option=chartOptions({...chart,type:"heatmap",encoding,table:{...chart.table,rows}},layout) as
      Record<"xAxis"|"yAxis",{data:string[]}>;
    const ticks=option[horizontal?"xAxis":"yAxis"].data;
    assert.doesNotMatch(ticks.join(),/Otros/);
    assert.match(ticks.join(),/ene.*26.*feb.*–.*mar/i);
  }
});
