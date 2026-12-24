import test from "node:test";
import assert from "node:assert/strict";
import { syntheticDocument,syntheticRefs,syntheticResolvedPage,syntheticResolvedStories } from "../study-spec/fixtures";
import type { StudyDocument } from "../study-spec/layers";
import { gatesByGroup } from "../study-spec/gates";
import { assertClientSafe } from "../study-spec/privacy";
import { resolveDocument,verifyDrill } from "./resolve";
import { numberGates,type References } from "./gates-numbers";
import { privacyGates } from "./gates-privacy";
import { changes } from "./refresh";

const options={role:"team",locale:"es-MX",theme:syntheticResolvedPage.theme} as const;
const resolve=(refs:References=syntheticRefs,document=syntheticDocument)=>resolveDocument(document,refs,options);
test("golden P0, all tables and story scenes, no poster before composition",()=>{
  const {page,stories,findings}=resolve();
  assert.deepEqual(findings,[]);
  assert.deepEqual(page,syntheticResolvedPage);
  assert.deepEqual(stories,JSON.parse(JSON.stringify(syntheticResolvedStories,(k,v)=>k==="poster"?undefined:v)));
  const refs=structuredClone(syntheticRefs) as References;
  Object.assign(refs.c_000000000001!,{author:"Persona sintética"});
  assert.match(JSON.stringify(resolve(refs).page),/Persona sintética/);
  const client=resolveDocument(syntheticDocument,refs,{...options,role:"client"});
  assertClientSafe(client);
  assert.deepEqual(client.page,syntheticResolvedPage);
});
test("drill binds the reference, row, reader and expiry without exposing any id",()=>{
  const previous=process.env.NOISIA_STUDY_DRILL_HMAC_KEY;
  process.env.NOISIA_STUDY_DRILL_HMAC_KEY="synthetic".repeat(5);
  try {
    const {page}=resolveDocument(syntheticDocument,syntheticRefs,{...options,drill:true});
    const token=page.slides[2]!.blocks[0]!.chart!.table.drill!["0"]!;
    const grant={ref:"q_000000000002",fila:0,rol:"team" as const};
    assert.ok(verifyDrill(token,grant));
    assert.ok(!token.includes(grant.ref));
    assert.ok(!verifyDrill(token,{...grant,fila:1}));
    assert.ok(!verifyDrill(token,{...grant,rol:"client"}));
    assert.ok(!verifyDrill(token,{...grant,ref:"q_000000000003"}));
    assert.ok(!verifyDrill(token,grant,Date.now()+360000));
  } finally {
    if (previous===undefined) delete process.env.NOISIA_STUDY_DRILL_HMAC_KEY;
    else process.env.NOISIA_STUDY_DRILL_HMAC_KEY=previous;
  }
});
test("two small categories collapse, one small category cannot be read by pointer",()=>{
  const refs=structuredClone(syntheticRefs);
  const rows=refs.q_000000000005.rows;
  rows[0]!.mentions=2;rows[1]!.mentions=4;
  const t=resolve(refs).page.slides[8]!.blocks[0]!.chart!.table;
  assert.equal(t.rows.length,2);
  assert.deepEqual(t.rows[1]!.red,{k:"otros",l:"Otros"});
  assert.deepEqual(t.rows[1]!.mentions,{text:"6",value:6});
  rows[1]!.mentions=9;
  const suppressed=resolve(refs);
  const visible=suppressed.page.slides[8]!.blocks[0]!.chart!.table;
  assert.equal(visible.rows.length,2);
  assert.ok(!visible.flags?.includes("agrupado_otros"));
  assert.deepEqual(Object.keys(suppressed.derivedRefs??{}),[]);
  refs.q_000000000001.rows[0]!.mentions=2;
  assert.throws(()=>resolve(refs),/celda_menor_5/);
});
test("refresh only reports changed display values and their dependent slides and stories",()=>{
  const refs=structuredClone(syntheticRefs);
  refs.q_000000000001.rows[0]!.mentions=1200.01;
  assert.deepEqual(changes(syntheticDocument,syntheticRefs,refs,options),[]);
  refs.q_000000000001.rows[0]!.mentions=1250;
  assert.deepEqual(changes(syntheticDocument,syntheticRefs,refs,options),[{ref:"q_000000000001",slides:["s02"],stories:["a"]}]);
});
test("markers resolve in titles, free HTML and footnotes with distinct bases",()=>{
  const doc=structuredClone(syntheticDocument);
  const s=doc.page.slides[10]!;
  s.title="Voces {{ref:q_000000000001.mentions|entero}}";
  Object.assign(s.blocks[0]!,{html:"<p>{{ref:q_000000000002.saldo[motivo=m01]}}</p>"});
  s.footnote={extra:"Nota"};
  const slide=resolve(syntheticRefs,doc).page.slides[10]!;
  assert.equal(slide.title,"Voces 1,200");
  assert.equal(slide.blocks[0]!.html,"<p>+180</p>");
  assert.match(slide.footnote,/Conversación recolectada.*Menciones del motivo.*Nota/);
});
for (const id of [...gatesByGroup.cifras,...gatesByGroup.privacidad]) test("reject "+id,()=>{
  const document:StudyDocument=structuredClone(syntheticDocument);
  const resolved=structuredClone(syntheticResolvedPage);
  const refs=structuredClone(syntheticRefs);
  const slide=resolved.slides[2]!,table=slide.blocks[0]!.chart!.table;
  const source=document.page.slides[2]!;
  switch (id) {
    case "ref_resuelve":source.title="{{ref:q_000000000002.mentions}}";break;
    case "cifra_tecleada":source.title="Creció 40%";break;
    case "asercion":document.findings.claims[0]!.asserts[0]!.expr="a > b";break;
    case "formato_mercado":table.rows[0]!.mentions={value:300,text:"3,00"};break;
    case "base_presente":slide.footnote="";break;
    case "base_chica":refs.q_000000000006.columns[0]!.type="ratio";break;
    case "cifra_prohibida":source.title="Muestra procesada";break;
    case "embudo_conteos":source.title="Embudo de conteos";break;
    case "id_interno":slide.title="q_000000000001";break;
    case "autor_en_grafica":table.columns[0]!.label="@persona";break;
    case "celda_menor_5":table.rows[0]!.mentions={value:3,text:"3"};break;
    case "herramienta_o_proveedor":source.title="corpus__total";break;
    case "exclusion_cliente":Object.assign(slide,{notes:"privado"});break;
  }
  const input={document,resolved,role:"client" as const};
  assert.ok([...numberGates(refs)(input),...privacyGates(input)].some(f=>f.id===id));
});
test("order by the encoded measure before limiting, preserving original detail row indexes",()=>{
  const doc=structuredClone(syntheticDocument);
  const refs=structuredClone(syntheticRefs);
  const block=doc.page.slides[8]!.blocks[0]!;
  assert.ok("chart" in block);
  const data=refs.q_000000000005;
  data.rows.forEach((row,i)=>{row.mentions=[10,90,20][i]!;});
  const previous=process.env.NOISIA_STUDY_DRILL_HMAC_KEY;
  process.env.NOISIA_STUDY_DRILL_HMAC_KEY="synthetic".repeat(5);
  try {
    for (const [sort,expected,other,index] of [["desc",90,30,1],["asc",10,110,0],["none",10,110,0]] as const) {
      block.chart.options={sort,limit:2};
      const result=resolveDocument(doc,refs,{...options,drill:true});
      const t=result.page.slides[8]!.blocks[0]!.chart!.table;
      assert.deepEqual(t.rows.map(row=>row.mentions),[expected,other].map(value=>({value,text:String(value)})));
      assert.ok(verifyDrill(t.drill!["0"]!,{ref:data.ref,fila:index,rol:"team"}));
      assert.equal(t.drill!["1"],undefined);
    }
    assert.equal(data.rows[0]!.mentions,10);
  } finally {
    if (previous===undefined) delete process.env.NOISIA_STUDY_DRILL_HMAC_KEY;
    else process.env.NOISIA_STUDY_DRILL_HMAC_KEY=previous;
  }
});
test("reference lines must resolve a pointer, including in the story chart",()=>{
  const document=structuredClone(syntheticDocument),b=document.page.slides[2]!.blocks[0]!;
  assert.ok("chart" in b);
  b.chart.options={reference_line:{y:42}};
  assert.throws(()=>resolveDocument(document,syntheticRefs,{...options,role:"client"}),/cifra_tecleada/);
  assert.ok(numberGates(syntheticRefs)({document,role:"team"}).some(f=>f.id==="cifra_tecleada"));
  b.chart.options.reference_line={y:"q_000000000001.mentions"};
  const result=resolve(syntheticRefs,document);
  const scene=result.stories!.stories[1]!.scenes[1]!;
  assert.ok(scene.type==="chart");
  assert.deepEqual(scene.spec.options?.reference_line,{y:1200});
  assert.match(result.page.slides[2]!.footnote,/Conversación recolectada/);
});

test("a zero count is citable",()=>{
  const refs=structuredClone(syntheticRefs);
  refs.q_000000000001.rows[0]!.mentions=0;
  assert.match(JSON.stringify(resolve(refs).page.slides[1]),/"value":0/);
});
test("the id gate excludes links and requires a standalone id",()=>{
  const resolved=structuredClone(syntheticResolvedPage);
  const slide=resolved.slides[0]!;
  slide.title="secuenciaq_000000000001x";
  slide.image="https://example.invalid/12345678-abcd-1234-abcd-123456789abc";
  const ids=()=>privacyGates({document:syntheticDocument,resolved,role:"client"}).filter(f=>["exclusion_cliente","id_interno"].includes(f.id));
  assert.deepEqual(ids(),[]);
  slide.title="folio q_000000000001.";
  assert.ok(ids().some(f=>f.id==="id_interno"));
});
test("reserve focus and client, with an independently citable counts-only remainder",()=>{
  const doc=structuredClone(syntheticDocument),refs=structuredClone(syntheticRefs);
  const block=doc.page.slides[8]!.blocks[0]!;
  assert.ok("chart" in block);
  block.chart.options={sort:"desc",limit:3,highlight:{key:"foco"}};
  const data=refs.q_000000000005;
  data.columns.push({name:"nps",role:"measure",type:"integer",unit:"count",format:"entero"},
    {name:"promedio",role:"measure",type:"number",unit:"stars",format:"entero"},
    {name:"cuota",role:"measure",type:"ratio",unit:"percent",format:"pct1"});
  data.rows=["primero","segundo","foco","cliente"].map((k,i)=>({
    red:{k,l:k},mentions:80-i,nps:15,promedio:4,cuota:0.2,
  }));
  data.total_rows=4;
  const out=resolve(refs,doc);
  const table=out.page.slides[8]!.blocks[0]!.chart!.table;
  assert.deepEqual(table.rows.map(r=>r.red && "k" in r.red && r.red.k),["foco","cliente","otros"]);
  assert.ok(table.flags?.includes("agrupado_otros"));
  assert.deepEqual(table.rows[2],{red:{k:"otros",l:"Otros"},mentions:{value:159,text:"159"},nps:null,promedio:null,cuota:null});
  const [derived]=Object.values(out.derivedRefs!);
  assert.match(derived!.ref,/^q_[a-f0-9]{12}$/);
  assert.notEqual(derived!.ref,data.ref);
  assert.equal(derived!.rows[0]?.mentions,159);
  assert.ok(!JSON.stringify(out.page).includes(derived!.ref));
  assert.ok(!resolveDocument(doc,refs,{...options,role:"client"}).derivedRefs);
});

test("a topic limit keeps visible categories instead of an empty non-additive Other",()=>{
  const doc=structuredClone(syntheticDocument);
  const block=doc.page.slides[2]!.blocks[0]!;
  assert.ok("chart" in block);
  block.chart.options={limit:3};
  const table=resolve(syntheticRefs,doc).page.slides[2]!.blocks[0]!.chart!.table;
  assert.equal(table.rows.length,3);
  assert.ok(table.rows.every(row=>row.mentions && !("k" in row.mentions)));
  assert.ok(!table.flags?.includes("agrupado_otros"));
});

test("a deliberately different data window is visible in that slide title",()=>{
  const refs=structuredClone(syntheticRefs);
  Object.assign(refs.q_000000000001.base,{period:{from:"2026-02-05",to:"2026-02-20"}});
  const {page}=resolve(refs);
  assert.match(page.slides[1]!.title,/5.*20.*febrero.*2026/);
  assert.equal(page.slides[2]!.title,syntheticResolvedPage.slides[2]!.title);
});

test("partial direction stays private and cannot support a comparison headline",()=>{
  const d=structuredClone(syntheticDocument), refs=structuredClone(syntheticRefs);
  d.page.slides[3]!.title="Los frenos suman más que los impulsos";
  Object.assign(refs.q_000000000002.rows[4]!,{up:129,down:1,saldo:128});
  const slide=resolve(refs,d).page.slides[3]!,chart=slide.blocks[0]!.chart!;
  assert.equal(chart.table.rows[4]!.saldo,null);
  assert.equal(chart.table.rows[4]!.up,null);
  assert.equal(chart.encoding.value,"mentions");
  assert.equal(chart.type,"bar");
  assert.doesNotMatch(slide.title,/frenos|suman más/);
  assert.match(slide.footnote,/dirección/i);
});
test("a single brand with usable observations becomes a labelled motive bar",()=>{
  const refs=structuredClone(syntheticRefs);
  for(const row of refs.q_000000000004.rows.slice(2))row.mentions=0;
  const s=resolve(refs).page.slides[6]!,chart=s.blocks[0]!.chart!;
  assert.equal(chart.type,"bar");
  assert.equal(chart.encoding.label,"motivo");
  assert.equal(chart.table.rows.length,2);
  assert.match(s.title,/Marca Sintética/);
  assert.match(s.footnote,/comparar marcas/);
});
test("answers use four source labels and comparable counts, not guessed headings",()=>{
  const d=structuredClone(syntheticDocument);
  const b={id:"b1",area:"main",component:"answers",data:{} as Record<string,string>,text:{} as Record<string,string>} as const;
  for(let i=1;i<=4;i++){
    b.data["figure_"+i]="q_000000000002.mentions[motivo=m0"+i+"]";
    b.text["label_"+i]="Competencia";
    b.text["body_"+i]="La experiencia influye.";
  }
  d.page.slides[2]!.blocks=[b];
  d.stories=undefined;
  const block=resolve(syntheticRefs,d).page.slides[2]!.blocks[0]!;
  assert.equal(block.text.label_2,"Precio");
  assert.equal(block.chart?.type,"bar");
  assert.equal(block.chart.table.rows.length,4);
  assert.match(block.chart.title,/menciones del motivo/i);
});
test("network labels use the edition language without changing selectors",()=>{
  const refs=structuredClone(syntheticRefs);
  refs.q_000000000005.rows[0]!.red={k:"audio_video",l:"audio_video"};
  for(const locale of ["es-MX","en-US"] as const){
    const {page}=resolveDocument({...syntheticDocument,stories:undefined},refs,{...options,locale});
    const row=page.slides[8]!.blocks[0]!.chart!.table.rows[0]!;
    assert.deepEqual(row.red,{k:"audio_video",l:locale==="es-MX"?"Audio y video":"Audio and video"});
  }
});

test("a monthly comparison excludes rows aligned beyond the collection window",()=>{
  const refs=structuredClone(syntheticRefs),months=refs.q_000000000003;
  months.columns.push({name:"anterior",type:"integer",role:"measure",format:"entero",unit:"mentions"});
  for(const r of months.rows)r.anterior=0;
  months.rows.push({mes:{k:"2026-04",l:"abril"},mentions:0,anterior:89});
  months.total_rows++;
  const line=resolve(refs,{...syntheticDocument,stories:undefined}).page.slides[5]!.blocks[0]!.chart!;
  assert.equal(line.table.rows.length,3);
  assert.deepEqual(line.table.rows[0]!.mentions,{value:350,text:"350"});
  assert.equal(line.table.rows[0]!.anterior,null);
});

for (const empty of [false,true]) test(empty ? "an empty collection keeps every calendar month" :
  "an observed zero at the end of collection is not an extra comparison month",()=>{
  const refs=structuredClone(syntheticRefs),months=refs.q_000000000003;
  months.columns.push({name:"anterior",type:"integer",role:"measure",format:"entero",unit:"mentions"});
  for (const row of months.rows) {
    row.anterior=23;
    if (empty) row.mentions=0;
  }
  months.rows[2]!.mentions=0;
  months.rows.push({mes:{k:"2026-04",l:"abril"},mentions:0,anterior:89});
  months.total_rows++;
  const line=resolve(refs,{...syntheticDocument,stories:undefined}).page.slides[5]!.blocks[0]!.chart!;
  assert.equal(line.table.rows.length,3);
  assert.deepEqual(line.table.rows[2]!.mentions,{value:0,text:"0"});
  assert.deepEqual(line.table.rows[2]!.anterior,{value:23,text:"23"});
  assert.equal(months.rows.length,4);
});
