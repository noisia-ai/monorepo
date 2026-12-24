import test,{after,before} from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import {readdirSync,readFileSync} from "node:fs";
import {dataTools,wireName,type DataToolName} from "../study-spec/tools";
import {studyDataTools} from "./catalog";
import {runStudyDataTool as run} from "./run";
import {safePacket} from "./project";
import type {StudyDataContext} from "./scope";
import {forbiddenKeys} from "@noisia/db/study-book/forbidden";
import {refresh,references} from "./refresh";
import {SIGNAL_STUDY_TB_TEMPLATE_V3_9,signalListeningBaseConfigurationV1} from "@noisia/query-engine";
import {syntheticDocument,syntheticResolvedPage} from "../study-spec/fixtures";

const enabled=process.env.NOISIA_STUDY_AGENT_ENABLED;
before(()=>{process.env.NOISIA_STUDY_AGENT_ENABLED="true";});
after(()=>{
  if (enabled===undefined) delete process.env.NOISIA_STUDY_AGENT_ENABLED;
  else process.env.NOISIA_STUDY_AGENT_ENABLED=enabled;
});
const scope={organizationId:"org",brandId:"brand",workspaceId:"workspace",actorId:"operator",studyId:"study"};
const actor={id:scope.actorId,userType:"noisia_internal",primaryRole:"analyst",status:"active",organizationId:null};
const study={estudio:"actual"};
const cases={
  "corpus.total":{agrupar_por:"nada"},"corpus.fuentes":{},"topicos.mapa":{orden:"peso",limite:1},
  "estudio.motivos":study,"estudio.motivo_por_capa":study,"estudio.motivo_por_mes":study,
  "estudio.motivo_por_red":study,"estudio.motivo_por_topico":{...study,motivo:"m01"},
  "citas.candidatas":{...study,motivo:"m01",n:1},"menciones.buscar":{orden:"fecha",limite:1},
  "estudio.motivo_por_marca":{...study,marcas:["cliente","s02"]},
  "topicos.direccion":{topico:"t01"},
  "estudio.cruce":{...study,dimensiones:["motivo","red"],medida:"mentions"},
  "menciones.muestra":{estrato:"red",n:4},
  "resenas.buscar":{tienda:"Reviews"},"sentimiento.resumen":{agrupar_por:"mes"},
  "engagement.resumen":{agrupar_por:"red"},"citas.captura":{cita:"c_000000000001"},
  "marca.ficha":{marca:"cliente"},"estudio.plan":study,
};
test("signal readers reject unsupported cuts, excessive review pages and non-quote references",()=>{
  for(const key of ["sentimiento.resumen","engagement.resumen"] as const)
    assert.equal(dataTools[key].input.safeParse({agrupar_por:"semana"}).success,false);
  for(const p of [{limite:21},{estrellas:0},{estrellas:6}])
    assert.equal(dataTools["resenas.buscar"].input.safeParse(p).success,false);
  assert.equal(dataTools["citas.captura"].input.safeParse({cita:"m_000000000001"}).success,false);
  assert.doesNotThrow(()=>safePacket({asset:"a_123456789abc"}));
  assert.throws(()=>safePacket({text:"a_123456789abc"}));
});

const names=Object.keys(cases) as (keyof typeof cases)[];
const text={name:"Tiempo",definition:"Tiempo de espera",notes:"privado"};
function fixture() {
  const writes:unknown[][]=[];
  const queries:string[]=[];
  const source={mapVersion:"a",allowed:true,undated:false,excerpt:"",pairs:[] as unknown[],countries:["MX"],market:undefined as string[]|undefined,country:"MX" as string|null,hasQuotes:true,duplicate:false,months:[{key:"2026-01",mentions:48}],mentions:48,trigger:28,industry:"Servicios",root:"original"};
  const client={release(){},async query(sql:string,p:unknown[]=[]) {
    queries.push(sql);
    const rows=(...values:unknown[])=>({rowCount:values.length,rows:values});
    if (sql.includes("workspace.status workspace_status")) return rows({workspace_status:"active",brand_status:"active",
      actor_status:p[1]==="blocked"?"suspended":"active",user_type:actor.userType,primary_role:actor.primaryRole});
    if (sql.includes("JOIN users u ON u.id")) return p[0]==="workspace" && p[1]==="brand" && p[2]==="org"?rows({}):rows();
    if (sql.includes("st.cut->>")) return p[3]==="study"?rows({name:"Marca sintética",today:"2026-03-31",countries:source.countries,market:source.market,currentMap:"map",map:"map",mapVersion:source.mapVersion,
      start:source.undated?null:"2026-01-01",end:source.undated?null:"2026-03-31",timezone:"UTC"}):rows();
    if (sql.includes("s.projection,s.interests")) return rows({interests:[]});
    if (sql.includes("q.snapshot->>'text' AS text") && source.excerpt)
      return rows({text:source.excerpt,source:source.excerpt,writer:null,network:"Web",date:"2026-01-10"});
    if (sql.includes("bool_and")) return rows({ok:source.allowed,first:"2025-03-01",last:"2026-02-28"});
    if (sql.includes("output FROM signal_studies")) return rows({output:{
      contract_version:"signal-study-output-v1",cut:{corpus_mentions:150,answered:120},spent_micro_usd:55,
      motives:[{motive_key:"private_key",wording:{original_language:"es",original:text,en:text,es:text},
        layer:"personal",permission:"movable",mentions:source.mentions,share_of_directed:0.4,mentions_with_trigger_signal:source.trigger,
        mentions_with_barrier_signal:20,mentions_with_tension:0,by_month:source.months,by_channel:[{key:"Foro",mentions:48}],
        listening_topics:[{key:"internal_topic",mentions:25}],layer_record:{},verbatims:[]}]}});
    if (sql.includes("st.methodology,st.subject")) return rows({methodology:SIGNAL_STUDY_TB_TEMPLATE_V3_9,
      cut:{voice:"individual",exclude_hashtag_only:true,require_category_lexicon:true,promotion_max:0.5,start_at:null,end_at:null},
      configuration:signalListeningBaseConfigurationV1({category:"water",lexicon_terms:["water"],candidate_language:"en",defined_topics:[]}),
      subject:{kind:"category",name:"water",category:"water",own_brand:"Demo",competitors:[],alternatives:[]}});
    if (sql.includes("question_digest=ANY")) return rows(...(p[1] as string[]).map((question_digest,i)=>({question_digest,id:i+1})));
    if (sql.includes("WITH pairs AS")) return rows(...source.pairs);
    if (sql.includes("WITH members AS")) return rows({key:"private_key",month:"2026-01",up:28,down:20,tension:0});
    if (sql.includes("i.quote AS text,original.platform")) {
      if (!source.hasQuotes) return rows();
      const match={text:"Texto sintético",source:"Texto sint&#233;tico",direction:"up",pos:0,network:"Foro",
        url:"https://example.invalid/demo",writer:"Persona privada",country:source.country,date:"2026-01-12",root:source.root};
      return source.duplicate ? rows(match,{...match,root:"second",country:"US",source:null}) : rows(match);
    }
    if (sql.includes("FROM signal_listening_cycles cycle")) return rows({id:"loop",base_map_id:"map"});
    if (sql.includes("closing_merges")) return rows({id:"round",catalog:[{topic_key:"internal_topic",localization:{en:text,es:text,original:text}}]});
    if (sql.includes("signal_listening_human_edits")) return rows();
    if (sql.includes("b.industry")) return rows({industry:source.industry,competitors:["Competidor ficticio"]});
    if (sql.includes("jsonb_each(b.answers)")) return rows({answers:{industry:"Servicios"},questions:["¿Qué importa?"]});
    if (sql.includes("q.label='voice'")) return rows({id:"1"});
    if (sql.includes("WITH collected AS")) return rows({key:"Foro",mentions:source.undated?(p[3]==="2025-03-01" && p[4]==="2026-02-28"?1200:53):source.mentions,anterior:15});
    if (sql.includes("INTO study_refs")) {writes.push(p);return rows({});}
    if (sql.includes("FROM study_refs")) return rows(...writes.map(v=>({ref_id:v[4],kind:v[5],tool:v[6],
      tool_version:v[7],params:JSON.parse(String(v[8])),snapshot:v[9],internal:v[10]})));
    if (/^(?:BEGIN|COMMIT|ROLLBACK|SET LOCAL)/.test(sql) || sql.includes("FOR SHARE")) return rows();
    throw Error("privado");
  }};
  const database={connect:async()=>client} as unknown as StudyDataContext["database"];
  const ctx:StudyDataContext={scope,actor,database,locale:"es-MX"};
  return {ctx,writes,source,queries};
}
test("catalog is closed by default, never lists client tools or pending readers",()=>{
  const tools=studyDataTools(actor,scope);
  assert.deepEqual(tools.map(t=>t.name).sort(),names.map(wireName).sort());
  assert.deepEqual(studyDataTools({...actor,userType:"client"},scope),[]);
  for (const name of Object.keys(dataTools) as DataToolName[]) {
    if (!Object.hasOwn(cases,name)) assert.ok(!dataTools[name].available && dataTools[name].reason);
  }
  process.env.NOISIA_STUDY_AGENT_ENABLED="false";
  try { assert.deepEqual(studyDataTools(actor,scope),[]); } finally {process.env.NOISIA_STUDY_AGENT_ENABLED="true";}
});
for (const name of names) test(name+" rejects extra fields, forged access, incompatible filters and unpublished work",async()=>{
  const {ctx,writes}=fixture(),p=cases[name];
  await assert.rejects(run(name,{...p,role:"team"},ctx),{code:"entrada_invalida"});
  for (const change of [{brandId:"other"},{organizationId:"other"},{workspaceId:"other"},{studyId:"unpublished"},{actorId:"other"}])
    await assert.rejects(run(name,p,{...ctx,scope:{...scope,...change}}),{code:"acceso_denegado"});
  await assert.rejects(run(name,p,{...ctx,actor:{...actor,id:"blocked"},scope:{...scope,actorId:"blocked"}}),{code:"acceso_denegado"});
  await assert.rejects(run(name,p,{...ctx,actor:{...actor,userType:"client"},scope:{...scope,studyId:"unpublished"}}),{code:"acceso_denegado"});
  await assert.rejects(run(name,{...p,marca:"ajena"},ctx),{code:"filtro_no_disponible"});
  assert.equal(writes.length,0);
});
test("capture accepts only the active study and rejects missing scope before querying",async()=>{
  const {ctx,queries}=fixture();
  const p=cases["citas.captura"];
  await assert.rejects(run("citas.captura",p,{...ctx,scope:{...scope,studyId:undefined}}),{code:"acceso_denegado"});
  await assert.rejects(run("citas.captura",{...p,estudio:"otro"},ctx),{code:"acceso_denegado"});
  assert.equal(queries.length,0);
  assert.ok(dataTools["citas.captura"].input.safeParse({...p,estudio:"actual"}).success);
});
test("unsafe capture text gives the agent a safe, actionable validation error",async()=>{
  const {cardDocument}=await import("./capture");
  const {toolFailure}=await import("../study-agent/compose");
  const {publicError}=await import("./run");
  assert.throws(()=>cardDocument({text:"private q_0123456789ab",network:"Foro",date:"2026-09-02"},"es-MX"),error=>{
    const result=toolFailure(publicError(error));
    assert.deepEqual(result,{error:true,data:{estado:"validacion",codigo:"cita_no_capturable",accion:"Elige otra cita."}});
    return true;
  });
});
test("stars accept only whole numbers from one through five before reading",async()=>{
  const {ctx,queries}=fixture();
  for(const estrellas of [1,2,3,4,5]) assert.ok(dataTools["resenas.buscar"].input.safeParse({estrellas}).success);
  for(const estrellas of [1.5,4.99,"3","1.5",true,NaN,Infinity]) {
    await assert.rejects(run("resenas.buscar",{estrellas},ctx),{code:"entrada_invalida"});
  }
  assert.equal(queries.length,0);
});
test("real runner saves only projected fields, local bindings stay on the server",async()=>{
  const {ctx,writes}=fixture();
  for (const name of ["estudio.motivos","estudio.motivo_por_mes","estudio.motivo_por_topico","estudio.motivo_por_red","estudio.motivo_por_capa","estudio.plan","marca.ficha","corpus.total","corpus.fuentes"] as const) {
    const output=await run(wireName(name),cases[name],ctx);
    safePacket(output);
    assert.ok(!/privado|private_key|spent_micro_usd/.test(JSON.stringify(output)));
    assert.deepEqual(writes.at(-1)![9],output);
  }
  assert.equal(writes.length,9);
  assert.deepEqual(writes[0]![10],{m01:"private_key"});
  for (const key of forbiddenKeys) assert.throws(()=>safePacket({rows:[{[key]:true}]}));
});
test("bounded requests and unsupported filters never fall back to an unfiltered dataset",async()=>{
  const {ctx,writes}=fixture();
  for (const p of [{pais:"US"},{red:"Web"},{voz:"media"},{periodo:{from:"2025-01-01",to:"2026-01-01"}}])
    await assert.rejects(run("estudio.motivos",{...study,...p},ctx),{code:"filtro_no_disponible"});
  for (const [name,change] of [["topicos.mapa",{limite:41}],["menciones.buscar",{limite:51}],
    ["citas.candidatas",{n:13}],["menciones.buscar",{cursor:2}]] as const)
    await assert.rejects(run(name,{...cases[name],...change},ctx),{code:"entrada_invalida"});
  await assert.rejects(run("corpus.total",{agrupar_por:"marca"},ctx),{code:"filtro_no_disponible"});
  assert.equal(writes.length,0);
});
test("refresh repeats the authorized query and leaves the stored value unchanged",async()=>{
  const {ctx,writes,source}=fixture();
  const data=await run("corpus.total",{agrupar_por:"nada"},ctx);
  const doc=structuredClone(syntheticDocument);
  doc.page.slides=[doc.page.slides[1]!];
  Object.assign(doc.page.slides[0]!.blocks[0]!,{data:{total:data.ref+".mentions"}});
  doc.findings.claims=[];doc.plan.chapters=[];delete doc.stories;delete doc.story_list;
  const options={role:"team",locale:"es-MX",theme:syntheticResolvedPage.theme} as const;
  assert.deepEqual(await refresh(doc,ctx,options),[]);
  source.mentions=55;
  assert.deepEqual(await refresh(doc,ctx,options),[{ref:data.ref,slides:["s02"],stories:[]}]);
  assert.equal(writes.length,1);
  assert.equal(data.rows[0]!.mentions,48);
});
for (const tool of ["corpus.total","menciones.muestra"]) test("client refresh refuses private "+tool+" before replay",async()=>{
  const {ctx,writes,queries}=fixture();
  const doc=structuredClone(syntheticDocument);
  const ref="q_000000000001";
  doc.page.slides=[doc.page.slides[1]!];
  Object.assign(doc.page.slides[0]!.blocks[0]!,{data:{total:ref+".mentions"}});
  doc.findings.claims=[];doc.plan.chapters=[];delete doc.stories;delete doc.story_list;
  const input=tool==="corpus.total"?{agrupar_por:"consulta"}:{estrato:"red",n:1};
  writes.push([null,null,null,null,ref,"dato",tool,1,JSON.stringify({input,locale:"es-MX"}),{items:[]},{}]);
  await assert.rejects(refresh(doc,ctx,{role:"client",locale:"es-MX",theme:syntheticResolvedPage.theme}),
    {code:"referencia_privada"});
  assert.equal(queries.filter(sql=>sql.includes("workspace.status workspace_status")).length,1);
  assert.equal(writes.length,1);
});
// Test fixtures can describe forbidden syntax. Check property references in the
// program itself, including a method assigned to a variable before it is called.
function referencesQuery(source:string) {
  const file=ts.createSourceFile("module.ts",source,ts.ScriptTarget.Latest,true);
  function contains(node:ts.Node):boolean {
    if(ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)){
      const method=ts.isPropertyAccessExpression(node)?node.name:node.argumentExpression;
      if((ts.isIdentifier(method) || ts.isStringLiteralLike(method)) && method.text==="query"
        && /\bpool$/.test(node.expression.getText(file)))return true;
    }
    return ts.forEachChild(node,child=>contains(child) || undefined)===true;
  }
  return contains(file);
}

test("the study data boundary sees actual pool access, including indirect and optional access",()=>{
  for(const expression of ["pool.query()", "const query = pool /* note */ .query", 'pool["query"]()', "db.pool?.query()"])
    assert.ok(referencesQuery(expression),expression);
  assert.equal(referencesQuery('const example = "pool.query()"; // pool.query()'),false);
});

test("database statements stay outside Studio",()=>{
  const dir=new URL(".",import.meta.url);
  for (const name of readdirSync(dir).filter(n=>n.endsWith(".ts"))){
    const source=readFileSync(new URL(name,dir),"utf8");
    assert.doesNotMatch(source,/\b(?:SELECT|INSERT|UPDATE)\s/u,name);
    assert.equal(referencesQuery(source),false,name);
  }
});
test("quotes bind their verified original and keep private attribution in the team resolver",async()=>{
  const {ctx,writes}=fixture();
  const packet=await run("citas.candidatas",{...study,motivo:"m01",pais:"MX",n:1},ctx);
  const q=packet.items[0]!;
  assert.ok(q.why && q.verified && q.country==="MX");
  assert.equal(writes.length,2);
  assert.ok(!JSON.stringify(packet).includes("Persona privada"));
  const rows=[{kind:"cita" as const,ref_id:q.id,tool:"citas.candidatas",tool_version:1,params:{},base:packet.base,
    digest:String(writes[1]![12]),snapshot:q,internal:writes[1]![10] as Record<string,unknown>}];
  assert.match(JSON.stringify(references(rows,"team")),/Persona privada/);
  assert.doesNotMatch(JSON.stringify(references(rows,"client")),/Persona privada/);
});
test("monthly series retains a collected zero and stops at the last collected month",async()=>{
  const {ctx,source}=fixture();
  source.months.push({key:"2026-02",mentions:0});
  const result=await run("estudio.motivo_por_mes",study,ctx);
  assert.deepEqual(result.rows.map(({mes,mentions,up,down,tension,saldo})=>[mes,mentions,up,down,tension,saldo]),[
    [{k:"2026-01",l:"2026-01"},48,28,20,0,8],
    [{k:"2026-02",l:"2026-02"},0,0,0,0,0],
  ]);
  source.months[1]!.mentions=1;
  await assert.rejects(run("estudio.motivo_por_mes",study,ctx),{code:"filtro_no_disponible"});
});
test("a monthly direction tally that disagrees with the stored study is never presented",async()=>{
  const {ctx,source,writes}=fixture();
  source.trigger++;
  await assert.rejects(run("estudio.motivo_por_mes",study,ctx),{code:"filtro_no_disponible"});
  assert.equal(writes.length,0);
});

test("inclusive periods respect the configurable calendar bound",async()=>{
  const {periodSchema}=await import("../study-spec/base");
  const valid=(to:string)=>periodSchema.safeParse({from:"2024-02-29",to}).success;
  assert.ok(valid("2027-02-28"));
  assert.ok(!valid("2027-03-01"));
  const previous=process.env.NOISIA_STUDY_MAX_PERIOD_YEARS;
  try {
    process.env.NOISIA_STUDY_MAX_PERIOD_YEARS="1";
    assert.ok(!valid("2025-03-01"));
    process.env.NOISIA_STUDY_MAX_PERIOD_YEARS="invalid";
    assert.ok(!valid("2027-03-01"));
  } finally {
    if(previous===undefined) delete process.env.NOISIA_STUDY_MAX_PERIOD_YEARS;
    else process.env.NOISIA_STUDY_MAX_PERIOD_YEARS=previous;
  }
});
test("a changed snapshot gets a new stable key without replacing prior data",async()=>{
  const {ctx,source}=fixture();
  const read=()=>run("corpus.total",{agrupar_por:"nada"},ctx);
  const old=await read();
  source.mentions++;
  const latest=await read();
  assert.notEqual(old.ref,latest.ref);
  assert.equal((await read()).ref,latest.ref);
  assert.equal(old.rows[0]?.mentions,48);
});
test("only HTTP link values can include the article UUID",()=>{
  const id="12345678-abcd-abcd-abcd-123456789abc";
  for (const key of ["url","src","href","link"]) {
    safePacket({[key]:"https://example.invalid/"+id});
    assert.throws(()=>safePacket({[key]:id}));
  }
  assert.throws(()=>safePacket({text:"https://example.invalid/"+id}));
});
test("collisions and long labels keep distinct local keys",async()=>{
  const {slugger}=await import("./project");
  const slug=slugger();
  assert.deepEqual(["A","Á","a_2","Á"].map(slug),["a","a_2","a_2_2","a_2"]);
  assert.equal(slug("x".repeat(90)).length,80);
  assert.ok(slug("x".repeat(91)).endsWith("_2"));
});
test("a full page of escaped, multilingual mentions fits with jsonb headroom",async()=>{
  const {fitMention}=await import("./mentions");
  const items=Array.from({length:50},()=>fitMention({
    id:"m_000000000001",text:"🌊\n\u0001".repeat(700),network:"Red",date:"2026-04-01",
    focus:"trata",url:"https://example.invalid/"+"a".repeat(2200),tags:{topics:[]},
  }));
  assert.ok(Buffer.byteLength(JSON.stringify(items))<220000);
  assert.ok(items.every(i=>i.text.length>0 && !Buffer.from(i.text).toString().includes("�")));
});
test("a large snapshot is rejected before the database with an accurate error",async()=>{
  const {ctx,source,writes}=fixture();
  source.industry="a".repeat(224000);
  await assert.rejects(run("marca.ficha",{marca:"cliente"},ctx),{code:"instantanea_demasiado_grande"});
  assert.equal(writes.length,0);
});
test("the real plan reader orders aggregate inputs by revision",async()=>{
  const {ctx,queries}=fixture();
  await run("estudio.plan",study,ctx);
  assert.ok(queries.some(sql=>/jsonb_object_agg\(k,v ORDER BY l\.brief_revision/.test(sql)));
});
test("a changed internal quote binding versions both the quote and packet",async()=>{
  const {ctx,source}=fixture();
  const read=()=>run("citas.candidatas",{...study,motivo:"m01",n:1},ctx);
  const old=await read();
  source.root="replacement";
  const changed=await read();
  assert.notEqual(old.items[0]!.id,changed.items[0]!.id);
  assert.notEqual(old.ref,changed.ref);
  assert.deepEqual(changed,await read());
});

test("new readers reject unsupported axes, measures, strata and oversized samples",async()=>{
  const {ctx,writes}=fixture();
  for (const change of [{dimensiones:["motivo","motivo"]},{dimensiones:["motivo","red;"]},{medida:"sample"}])
    await assert.rejects(run("estudio.cruce",{...cases["estudio.cruce"],...change},ctx),{code:"entrada_invalida"});
  for (const change of [{n:61},{estrato:"author"}])
    await assert.rejects(run("menciones.muestra",{...cases["menciones.muestra"],...change},ctx),{code:"entrada_invalida"});
  assert.equal(writes.length,0);
});
test("old study outputs cannot stand in for named brands or topic direction",async()=>{
  const {ctx,writes}=fixture();
  for (const name of ["estudio.motivo_por_marca","topicos.direccion"] as const)
    await assert.rejects(run(name,cases[name],ctx),{code:"filtro_no_disponible"});
  assert.equal(writes.length,0);
});

test("the agent receives the bounded cross error and guidance at 201 rows",async()=>{
  const {toolFailure}=await import("../study-agent/compose");
  const {ctx,source,writes}=fixture();
  source.pairs=Array.from({length:201},()=>({x:"internal_topic",y:"2026-01",mentions:9,up:9,down:0,tension:0}));
  await assert.rejects(run("estudio.cruce",{...study,dimensiones:["topico","mes"],medida:"mentions"},ctx),
    (error:Error & {code:string})=>{
      assert.equal(error.code,"demasiadas_filas");
      assert.match(error.message,/periodo.*motivo/);
      const expected={error:true,data:{estado:"validacion",codigo:error.code,mensaje:error.message}};
      assert.deepEqual(toolFailure(error),expected);
      assert.deepEqual(toolFailure({code:error.code,message:"private"}),expected);
      return true;
    });
  assert.equal(writes.length,0);
});
test("fixed study tools accept only the single market alongside the exact study period",async()=>{
  const periodo={from:"2026-01-01",to:"2026-03-31"};
  for (const name of ["estudio.motivos","estudio.motivo_por_topico","estudio.motivo_por_red","estudio.motivo_por_mes"] as const) {
    const {ctx,source}=fixture();
    const input={...cases[name],periodo};
    const plain=await run(name,input,ctx);
    const result=await run(name,{...input,pais:"MX"},ctx);
    assert.deepEqual(result.rows,plain.rows);
    assert.deepEqual(result.base,plain.base);
    await assert.rejects(run(name,{...input,pais:"US"},ctx),{code:"filtro_no_disponible"});
    source.countries.push("US");
    await assert.rejects(run(name,{...input,pais:"MX"},ctx),{code:"filtro_no_disponible"});
  }
});
test("the study's own market, not the brand's country list, decides whether pais is a filter",async()=>{
  const name="estudio.motivos";
  const input={...cases[name],periodo:{from:"2026-01-01",to:"2026-03-31"}};
  const {ctx,source}=fixture();
  source.countries=["MX","US"];
  source.market=["MX"];
  const plain=await run(name,input,ctx);
  assert.deepEqual((await run(name,{...input,pais:"MX"},ctx)).rows,plain.rows);
  source.countries=["MX"];
  source.market=["MX","US"];
  await assert.rejects(run(name,{...input,pais:"MX"},ctx),{code:"filtro_no_disponible"});
});
test("quotes without a country survive the study market and flag only filter-induced emptiness",async()=>{
  const {ctx,source}=fixture();
  const input={...cases["citas.candidatas"],pais:"MX"};
  source.country=null;
  const result=await run("citas.candidatas",input,ctx);
  assert.equal(result.items.length,1);
  assert.equal(result.base.filters?.country,undefined);
  assert.ok(!("vacio_por_filtro" in result));
  source.countries.push("US");
  for (const query of [input,{...cases["citas.candidatas"],direccion:"down"}]) {
    const empty=await run("citas.candidatas",query,ctx);
    assert.deepEqual(empty.items,[]);
    assert.ok("vacio_por_filtro" in empty && empty.vacio_por_filtro===true);
    assert.doesNotMatch(JSON.stringify(empty),/Texto sintético|Persona privada/);
  }
  source.hasQuotes=false;
  assert.ok(!("vacio_por_filtro" in await run("citas.candidatas",input,ctx)));
});
test("a country filter cannot disambiguate two entity-equivalent originals",async()=>{
  const {ctx,source}=fixture();
  source.duplicate=true;
  source.countries.push("US");
  const result=await run("citas.candidatas",{...cases["citas.candidatas"],pais:"MX"},ctx);
  assert.deepEqual(result.items,[]);
  assert.ok(!("vacio_por_filtro" in result));
});
test("an invalid input names the field the agent must correct",async()=>{
  const {toolFailure}=await import("../study-agent/compose");
  const {z}=await import("zod");
  const parsed=z.object({motivo:z.string(),periodo:z.object({from:z.string()})}).safeParse({motivo:"m01",periodo:{from:1}});
  assert.ok(!parsed.success);
  const data=toolFailure(parsed.error).data as {codigo:string;campo:string;mensaje:string};
  assert.equal(data.codigo,"entrada_invalida");
  assert.equal(data.campo,"periodo.from");
  assert.match(data.mensaje,/periodo\.from/);
});
test("filter errors name the field and remedy on the agent wire without echoing user or database text",async()=>{
  const {toolFailure}=await import("../study-agent/compose");
  const {ctx}=fixture();
  for (const [name,field,value,help] of [
    ["estudio.motivos","pais","US",/mercado/i],
    ["estudio.motivo_por_red","red","valor privado",/periodo/i],
    ["corpus.total","agrupar_por","marca",/mes/i],
    ["citas.candidatas","idioma","valor privado",/pais/i],
  ] as const) {
    await assert.rejects(run(name,{...cases[name],[field]:value},ctx),error=>{
      const {codigo,mensaje}=toolFailure(error).data as {codigo:string;mensaje:string};
      assert.equal(codigo,"filtro_no_disponible");
      assert.ok(mensaje?.includes(field) && mensaje.includes(name),String(mensaje));
      assert.match(mensaje,help);
      assert.doesNotMatch(mensaje,/privado|private_key/);
      return true;
    });
  }
  assert.doesNotMatch(JSON.stringify(toolFailure({code:"filtro_no_disponible",message:"SQL privado"})),/privado/);
});

test("the brand hint appears once on the readers that support the brand filter",()=>{
  const names=studyDataTools(actor,scope).filter(tool=>tool.description.includes("marca «cliente»"));
  assert.deepEqual(names.map(t=>t.name).sort(),["marca__ficha","menciones__buscar","menciones__muestra"]);
  for(const tool of names) assert.equal(tool.description.match(/marca «cliente»/gu)?.length,1);
});
test("URL-only or handle-only quotes tell the agent to choose a different quote",async()=>{
  const {toolFailure}=await import("../study-agent/compose");
  const {ctx,source,writes}=fixture();
  for(const excerpt of ["https://example.invalid/private","@private_user"]) {
    source.excerpt=excerpt;
    await assert.rejects(run("citas.captura",cases["citas.captura"],ctx),error=>{
      assert.deepEqual(toolFailure(error),{error:true,data:{estado:"validacion",codigo:"cita_no_capturable",accion:"Elige otra cita."}});
      return true;
    });
  }
  assert.equal(writes.length,0);
});
test("oversized snapshots give the agent a safe action",async()=>{
  const {toolFailure}=await import("../study-agent/compose");
  const {ctx,source,writes}=fixture();
  source.industry="a".repeat(224000);
  await assert.rejects(run("marca.ficha",{marca:"cliente"},ctx),error=>{
    const {codigo,accion}=toolFailure(error).data as {codigo:string;accion:string};
    assert.equal(codigo,"instantanea_demasiado_grande");
    assert.match(accion,/periodo|menos/i);
    assert.doesNotMatch(JSON.stringify(toolFailure({code:codigo,message:"private"})),/private/);
    return true;
  });
  assert.equal(writes.length,0);
});

test("undated study uses all twelve local months for the total, cover and reading footnote",async t=>{
  for(const key of ["NOISIA_AGENT_ENABLED","NOISIA_AGENT_STUDIES_ENABLED"]){
    const old=process.env[key];process.env[key]="true";
    t.after(()=>{if(old===undefined)delete process.env[key];else process.env[key]=old;});
  }
  const {ctx,source}=fixture();
  source.undated=true;
  const total=await run("corpus.total",{agrupar_por:"nada"},ctx);
  assert.equal(total.rows[0]!.mentions,1200);
  const expected={from:"2025-03-01",to:"2026-02-28"};
  assert.deepEqual(total.base.period,expected);
  const {runtime}=await import("../study-agent/compose");
  const {resolveDocument}=await import("./resolve");
  const doc=structuredClone(syntheticDocument);
  doc.edition=(await runtime(ctx)).edition;
  assert.deepEqual(doc.edition.period,expected);
  doc.page.slides=doc.page.slides.slice(0,2);
  Object.assign(doc.page.slides[1]!.blocks[0]!,{data:{total:total.ref+".mentions"}});
  delete doc.stories;delete doc.story_list;doc.findings.claims=[];
  const {page}=resolveDocument(doc,{[total.ref]:total},{role:"team",locale:"es-MX",theme:syntheticResolvedPage.theme});
  assert.match(page.slides[0]!.editionLabel!,/marzo.*2025.*febrero.*2026/);
  assert.match(page.slides[1]!.footnote,/marzo.*2025.*febrero.*2026/);
});

test("one period scan per study session, with live access and projection invalidation",async()=>{
  const {ctx,source,queries}=fixture();
  source.undated=true;
  const scans=()=>queries.filter(q=>q.includes("bool_and")).length;
  const [first,again]=await Promise.all([run("estudio.motivos",study,ctx),
    run("estudio.motivos",study,{...ctx,turn:"new-tool-call"})]);
  assert.deepEqual(again,first);
  assert.equal(scans(),1);
  assert.ok(queries.filter(q=>q.includes("s.projection,s.interests")).length>=4);
  await assert.rejects(run("estudio.motivos",study,{...ctx,scope:{...scope,brandId:"other"}}),{code:"acceso_denegado"});
  await run("estudio.motivos",study,{...ctx,scope:{...scope}});
  assert.equal(scans(),2);
  source.mapVersion="b";
  source.allowed=false;
  await assert.rejects(run("estudio.motivos",study,ctx),{code:"acceso_denegado"});
  source.allowed=true;
  await run("estudio.motivos",study,ctx);
  assert.equal(scans(),4);
});
