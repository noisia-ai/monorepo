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
  assert.equal(resolve(refs).page.slides[8]!.blocks[0]!.chart!.table.rows.at(-1)!.mentions,null);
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
