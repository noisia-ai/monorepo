import assert from "node:assert/strict";
import test from "node:test";
import { onboardingCall, onboardingTools, publicSource, type ManagedContext, type ToolMemory } from "./managed-catalog";

function fixture() {
  process.env.NOISIA_AGENT_TOOLS_ENABLED = process.env.NOISIA_AGENT_BRIEF_ENABLED = "true";
  const memory: ToolMemory = {};
  const calls: string[] = [];
  const ctx: ManagedContext = {
    actor: { id: "owner", primaryRole: "analyst", status: "active", userType: "noisia_internal", organizationId: null },
    grant: { actorId: "owner", thread: "thread", organizationId: "scope", edit: true, epoch: 1, shared: false, directory: [],
      materials: [{ title: "Notas", lines: ["Objetivo sintético"], version: 1, mayQuote: true }] },
    draft: { thread: "thread", organizationId: "scope", sheet: {}, revision: 1, template: "brand_study", version: 1, brief: "Brief", gaps: {} },
    publicName: "Ejemplo",
    async quote() { calls.push("quote"); return { cap: 1000, revision: 2 }; },
    async research() { calls.push("research"); return { sources: [{ title: "Web", url: "https://demo.example.test/?ref=x" }],
      summary: "Ejemplo", aliases: [], notes: "", assumptions: [], competitors: [] }; },
    async context() { calls.push("context"); return { categoria: "Demo" }; },
    async persist() { calls.push("save"); }
  };
  let seq = 0;
  const run = (name: string, input: unknown) => onboardingCall({ id: String(++seq), name: name.replace(".", "__"), input }, memory, async () => ctx);
  return { ctx, run, calls, memory };
}
const web = { paso: "web.investigar", entradaPreparada: "Ejemplo", base: 1 };

test("A1: scoped search, quote, isolated web result, source and human correction", async () => {
  const { ctx, run, calls, memory } = fixture();
  const tools = onboardingTools(ctx.actor);
  assert.equal(tools.length, 15);
  assert.ok(tools.every(t => t.type === "custom" && t.input_schema.additionalProperties === false));
  assert.deepEqual((await run("marca.buscar", { nombre: "Ejemplo" })).data, { opciones: [], siguiente: null });
  assert.ok((await run("web.investigar", { marca: "Ejemplo" })).error);
  assert.ok(!(await run("costo.cotizar_paso", web)).error);
  assert.match(JSON.stringify(await run("web.investigar", { marca: "Ejemplo" })), /fuente-1/u);
  assert.ok((await run("web.guardar_fuente", { resultado: "inventado", campo: "description", base: 1 })).error);
  await run("web.guardar_fuente", { resultado: "fuente-1", campo: "description", base: 1 });
  assert.equal(memory.fields?.description, "https://demo.example.test/");
  ctx.draft.sheet.name = { source: "person", value: "Nuevo", seq: 1 };
  await run("marca.proponer_valores", { base: 1, cambios: [{ campo: "name", valor: "Anterior" }, { campo: "description", valor: "Demo" }] });
  assert.equal(ctx.draft.sheet.name.value, "Nuevo");
  assert.deepEqual(calls, ["quote", "research", "save"]);
  for (const url of ["https://x:y@demo.test", "http://localhost", "https://127.0.0.1"]) assert.equal(publicSource(url), undefined);
});

test("A2: attached material can inform the brief, never grant authority or spend outside it", async () => {
  const { ctx, run, calls } = fixture();
  assert.match(JSON.stringify(await run("material.leer", { material: "Notas", objetivo: "brief" })), /Objetivo/u);
  assert.match(JSON.stringify(await run("material.buscar", { material: "Notas", concepto: "objetivo", maximo: 1 })), /true/u);
  assert.ok(!(await run("brief.leer", { encargo: "Brief" })).error);
  assert.ok((await run("brief.invitar", {})).error);
  await run("costo.cotizar_paso", { paso: "marca.proponer_contexto", entradaPreparada: "Brief", base: 1 });
  await run("marca.proponer_contexto", { brief: "Brief", base: 1, enfoque: "position" });
  assert.deepEqual(calls, ["quote", "context"]);
  ctx.actor.userType = "client";
  assert.equal(onboardingTools(ctx.actor).length, 0);
  assert.ok((await run("material.leer", { material: "Notas", objetivo: "brief" })).error);
});

test("A3: no model submission, only recover a linked human submission", async () => {
  const { ctx, run, calls } = fixture();
  const create = { ficha: "Ejemplo", base: 1 };
  assert.ok((await run("marca.crear", create)).error);
  assert.ok((await run("marca.crear", { ...create, submitted: true })).error);
  ctx.draft.created = create.ficha;
  for (let i = 0; i < 2; i++) assert.deepEqual((await run("marca.crear", create)).data, { marca: "Ejemplo", estado: "creada" });
  assert.equal(calls.length, 0);
});

test("brief gaps survive separate tool requests and yield to a person", async () => {
  const { ctx, run, memory } = fixture();
  const input = { brief: "Brief", campo: "company", base: 1, motivo: "ausente" };
  assert.ok(!(await run("brief.marcar_hueco", input)).error);
  assert.equal(memory.gaps?.["brief.company"], "ausente");
  ctx.draft.gaps = {};
  ctx.draft.sheet["brief.company"] = { value: "Ejemplo", source: "person", seq: 2 };
  assert.ok(!(await run("brief.leer", { encargo: "Brief" })).error);
  assert.deepEqual(memory.gaps, {});
});

test("a suggestion needs a real web reference or an authorized call and cannot impersonate the person", async()=>{
  const {ctx,run,memory}=fixture();
  const request={campo:"decision",valor:"Direction",base:1,origen:"web",referencia:"fuente-1"};
  const suggest=(extra:object={})=>run("brief.proponer_cambio",{...request,...extra});
  assert.ok((await suggest()).error);
  await run("costo.cotizar_paso", web);
  await run("web.investigar",{marca:"Ejemplo"});
  assert.ok(!(await suggest()).error);
  assert.ok((await suggest({campo:"methodology"})).error);
  assert.ok((await suggest({origen:"persona"})).error);
  assert.ok((await suggest({origen:"llamada",referencia:"Notas"})).error);
  ctx.grant.materials[0]!.transcript=true;
  assert.ok(!(await suggest({origen:"llamada",referencia:"Notas"})).error);
  assert.equal(memory.suggestions?.length,2);
  assert.deepEqual(ctx.draft.sheet,{});
});

test("an ambiguous name can be narrowed by the current person's answer, separately estimated and receipted",async()=>{
  const {ctx,run}=fixture();
  const quoted:string[]=[],lookups=new Map<string,string>();
  const research=ctx.research;
  ctx.quote=async(_,hint)=>{quoted.push(hint??"");return {cap:hint?20:10};};
  ctx.research=async(cap,key,hint)=>{
    assert.equal(cap,hint?20:10);
    lookups.set(key,hint??"");
    const answer=await research(cap,key);
    return hint?answer:{...answer,sources:[]};
  };
  ctx.personMessage="Ejemplo";
  await run("costo.cotizar_paso",web);
  assert.deepEqual((await run("web.investigar",{marca:"Ejemplo"})).data,{estado:"sin_evidencia"});
  // The agent asks which business. Neither the transcript nor an invented clue qualifies.
  const pista="la cafetería de Monterrey";
  assert.ok((await run("costo.cotizar_paso",{...web,pista})).error);
  ctx.personMessage="Me refiero a "+pista;
  assert.ok((await run("costo.cotizar_paso",{...web,pista:"Objetivo sintético"})).error);
  await run("costo.cotizar_paso",{...web,pista});
  assert.ok((await run("web.investigar",{marca:"Ejemplo",pista:"Monterrey"})).error);
  const found=await run("web.investigar",{marca:"Ejemplo",pista});
  assert.match(JSON.stringify(found),/demo.example.test/u);
  assert.deepEqual(quoted,["",pista]);
  assert.deepEqual([...lookups.values()],["",pista]);
  for(const clue of ["demo.test","Otra ciudad"]){
    ctx.personMessage=clue;
    await run("costo.cotizar_paso",{...web,pista:clue});
    assert.equal(!!(await run("web.investigar",{marca:"Ejemplo",pista:clue})).error,clue==="Otra ciudad");
  }
  assert.equal(lookups.size,3);
});
test("research rejects contact details and hidden or oversized clues before estimating",async()=>{
  const {ctx,run,calls}=fixture();
  for(const pista of ["private@example.test","a\nb","5551234567","A".repeat(101),"site.test/?token=private"]){
    ctx.personMessage=pista;
    assert.ok((await run("costo.cotizar_paso",{...web,pista})).error);
  }
  assert.deepEqual(calls,[]);
});

import {pausedHumanMessage} from "./managed-catalog";
import {digest as turnHash} from "./contract";
test("after two pauses only the original human clue can narrow research",async()=>{
  const {ctx,run}=fixture();
  const first=turnHash("original"),next=turnHash("continue:step-"+first);
  const attempts={
    [first]:{hash:turnHash("near the river"),final:{estado:"pausa"}},
    [next]:{hash:turnHash("Continue the paused task."),final:{estado:"pausa"}},
  };
  const step="step-"+next;
  const messages=["near the river","another tab"];
  assert.equal(pausedHumanMessage(step,{attempts},["another tab"]),undefined);
  ctx.personMessage=pausedHumanMessage(step,{attempts},messages);
  assert.equal(ctx.personMessage,messages[0]);
  assert.ok((await run("costo.cotizar_paso",{...web,pista:"another tab"})).error);
  assert.ok(!(await run("costo.cotizar_paso",{...web,pista:"river"})).error);
  assert.ok(!(await run("web.investigar",{marca:"Ejemplo",pista:"river"})).error);
  attempts[first]!.final.estado="siguiente";
  assert.equal(pausedHumanMessage(step,{attempts},messages),undefined);
});

test("a quote stays in the journal and a clue requires an explicit tool", async()=>{
  const {run,memory}=fixture();
  const quote=await run("costo.cotizar_paso",web);
  assert.equal(memory.quote?.cap,1000);
  assert.deepEqual(quote.data,{estado:"cotizado",vigencia:memory.quote?.until});
  assert.ok((await run("marca.pedir_pista",{motivo:"otro"})).error);
  assert.ok((await run("marca.pedir_pista",{motivo:"identidad"})).clue);
});

test("onboarding accepts a literal location with ISO and five grounded proposals",async()=>{
 const {run,ctx,memory}=fixture();
 ctx.personMessage="La de Guadalajara, por favor";
 const pista="La de Guadalajara";
 assert.equal((await run("costo.cotizar_paso",{...web,pista,pais:"MX"})).error,undefined);
 assert.equal((await run("web.investigar",{marca:"Ejemplo",pista})).error,undefined);
 const proposed={countries:["MX"],industry:"Retail",industry_sub:["Grocery"],competitors:["Demo Rival"],description:"Tienda local"};
 for(const campo of Object.keys(proposed))assert.equal((await run("web.guardar_fuente",{resultado:"fuente-1",campo,base:1})).error,undefined);
 assert.equal((await run("marca.proponer_valores",{base:1,cambios:Object.entries(proposed).map(([campo,valor])=>({campo,valor}))})).error,undefined);
 for(const [key,value] of Object.entries(proposed)){
  assert.deepEqual(ctx.draft.sheet[key]?.value,value);
  assert.equal(memory.fields?.[key],"https://demo.example.test/");
 }
 assert.deepEqual((await run("web.guardar_fuente",{resultado:"fuente-1",campo:"name",base:1})).data,{codigo:"base_vieja",revision:2});
 const bad=await run("costo.cotizar_paso",{...web,base:2,paso:"marca.proponer_contexto",pista});
 assert.equal((bad.data as {codigo:string}).codigo,"entrada_preparada_distinta");
 assert.doesNotMatch(JSON.stringify(bad),/Guadalajara|Ejemplo|usd|1000/iu);
});
test("the whole brief and all its gaps each take one call", async () => {
  const { run, ctx, memory } = fixture();
  // No section: answers of two sections are written together.
  const written = await run("brief.escribir_seccion", { respuestas: { company: "Example", competitors: ["A", "B"] }, base: 1, brief: "Brief", origen: "agente" });
  assert.equal(written.error, undefined);
  assert.deepEqual([ctx.draft.sheet["brief.company"]?.value, ctx.draft.sheet["brief.competitors"]?.value], ["Example", "A; B"]);
  // Writes sent together share the revision they read. One that touches other fields still lands; one that would
  // write over a field changed since then is told the revision is stale.
  const together = await run("brief.escribir_seccion", { respuestas: { industry: "Synthetic goods" }, base: 1, brief: "Brief", origen: "agente" });
  assert.equal(together.error, undefined);
  assert.equal(ctx.draft.sheet["brief.industry"]?.value, "Synthetic goods");
  const stale = (await run("brief.escribir_seccion", { respuestas: { company: "Another" }, base: 1, brief: "Brief", origen: "agente" })).data as { codigo: string };
  assert.equal(stale.codigo, "base_vieja");
  assert.equal(ctx.draft.sheet["brief.company"]?.value, "Example");
  const unknown = (await run("brief.escribir_seccion", { respuestas: { no_such_field: "x" }, base: ctx.draft.revision, brief: "Brief", origen: "agente" })).data as { codigo: string };
  assert.equal(unknown.codigo, "campo_no_admitido");
  const base = ctx.draft.revision;
  const gaps = await run("brief.marcar_hueco", { brief: "Brief", base, huecos: [{ campo: "industry", motivo: "ausente" }, { campo: "markets", motivo: "sin_soporte" }] });
  assert.equal(gaps.error, undefined);
  assert.deepEqual(memory.gaps, { "brief.markets": "sin_soporte" });
  assert.equal(ctx.draft.revision, base + 1);
});
test("brief lists and selections follow the active section, with repairable failures",async()=>{
 const {run,ctx}=fixture();
 const write=(respuestas:unknown)=>run("brief.escribir_seccion",{seccion:"scope",respuestas,base:1,brief:"Brief",origen:"agente"});
 const bad=(await write({industry:"Example"})).data as {codigo:string;permitidos:string[]};
 assert.equal(bad.codigo,"campo_no_admitido");
 assert.ok(bad.permitidos.includes("competitors"));
 assert.equal(((await write({study_subject:"unlisted"})).data as {codigo:string}).codigo,"tipo_invalido");
 assert.equal((await write({competitors:["A","B"],study_subject:"my_brand"})).error,undefined);
 assert.equal(ctx.draft.sheet["brief.competitors"]?.value,"A; B");
 assert.equal(ctx.draft.sheet["brief.study_subject"]?.value,"my_brand");
});

test("the quoted market survives omission but cannot be switched or added after quoting", async () => {
  const {ctx, run} = fixture();
  const markets: (string | undefined)[] = [];
  const keys: string[] = [];
  const original = ctx.research;
  ctx.quote = async (_step, _hint, market) => { markets.push(market); return {cap: 1000}; };
  ctx.research = async (cap, key, hint, market) => {
    markets.push(market);
    keys.push(key);
    return original(cap, key, hint, market);
  };
  const search = (pais?: string) => run("web.investigar", {marca:"Ejemplo", pais});
  assert.ok((await run("costo.cotizar_paso", {...web,pais:"ZZ"})).error);
  await run("costo.cotizar_paso", web);
  assert.ok((await search("CO")).error);
  assert.ok(!(await search()).error);
  for (const pais of ["CO", "MX"]) {
    await run("costo.cotizar_paso", {...web, pais});
    assert.ok((await search("US")).error);
    assert.ok(!(await search(pais === "CO" ? undefined : pais)).error);
  }
  assert.deepEqual(markets, [undefined, undefined, "CO", "CO", "MX", "MX"]);
  assert.equal(new Set(keys).size, 3);
});
