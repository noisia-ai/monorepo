import assert from "node:assert/strict";
import test from "node:test";
import {readerMessages} from "./reader-messages";
import keys from "./reader-keys.json";
import {layoutMessages} from "./layout-messages";
import {gunzipSync} from "node:zlib";
import {GET} from "../app/messages/[locale]/route";

const forbidden=/κ|micro_?usd|hard_?cap|provider_balance|\b(?:claude|anthropic|voyage|typesafe|jev|senti\s?one|rapidapi|openai|kappa|haiku|sonnet|opus|USD|tokens?|prompts?|providers?|proveedor(?:es)?|procesad[oa]s?|procesamiento|procesar|process(?:ed|ing)?|analizad[oa]s?|analy[sz]ed|colas?|queu(?:e[ds]?|ing)|costs?|cost[oe]s?|budget|presupuestos?|prices?|precios?|pricing|spending|paid|pagad[oa]s?|topes?|caps?(?!\p{L})|ceilings?|estimad[oa]s?|estimaci[oó]n|estimat\w*|muestras?|sampl\w*|coberturas?|coverage|corridas?|ejecuci[oó]n|runs?|funnel|embudo|reservations?|cotizaci[oó]n|quotes?|saldos?)\b|\{(?:eligible|classified|spent|reserved|sample|price|analyzed|processed)\b/iu;
test("new leaves and subtrees under an allowed name stay private",()=>{
  assert.deepEqual(readerMessages({TopicsV4:{newKey:"secret"},Listening:{map:{title:{secret:"leak"}}}}),{});
});

for(const locale of ["en-US","es-MX"])test("shared catalog excludes team copy in "+locale,async()=>{
  const response=await GET(new Request("http://localhost/messages/"+locale),{params:Promise.resolve({locale})});
  const body=await response.json();
  assert.ok(body.BrandQuestions.examples && body.SignalV2.cards.volume.help.body && body.SignalV2.cards.attention.help.reading);
  assert.ok(body.TopicsV4 && body.Controls && body.App);
  assert.ok(body.App.nav.resultMentions);
  const unclear = locale === "es-MX" ? "Sin señal clara" : "No clear signal";
  assert.equal(body.SignalV2.sentiment.unclear, unclear);
  assert.equal(body.SignalV2.monthlyInsights.chart.sentiment.unclear, unclear);
  const { definedInterestDecision: decision, definedInterestSelection: selection } = body.AdminWorkspace.topics;
  assert.ok(selection.readyPublic && decision.title && decision.refresh && decision.errors.load);
  for (const phase of ["not_started", "open", "ready", "blocked", "materializing", "complete", "materializationFailed", "technicalFailed"]) {
    assert.ok(decision.states[phase], phase);
    assert.doesNotMatch(decision.states[phase], /[{}]/);
  }
  assert.equal(selection.ready, undefined);
  assert.equal(decision.materialization, undefined);
  for (const key of ["allTopics", "fewer", "unspecified"]) assert.ok(body.Listening.metrics[key], key);
  for (const key of ["index","list","report","founders"]) assert.ok(body.StudyPage[key], "StudyPage."+key);
  assert.equal(body.StudyPage.tokens,undefined);
  assert.equal(body.SignalV2.mentions.native.withheld,undefined);
  assert.ok(body.SignalV2.dataScope.coverage && body.Listening.map.title && body.Listening.metrics.title);
  assert.ok(body.Briefs.fields.cost_of_error.label);
  assert.equal(body.Listening.run,undefined);
  assert.equal(body.AdminWorkspace.topics.analysis,undefined);
  assert.equal(body.StudyLabeling,undefined);
  assert.equal(body.ContinuousIngestion,undefined);
  assert.equal(body.AdminWorkspace.brandOs.semanticContext,undefined);
  assert.ok(body.BrandAccess.invite.emailHint);
  assert.equal(body.AdminWorkspace.data?.acquisition,undefined);
  assert.equal(body.AdminWorkspace.data?.import?.fileHelp,undefined);
  const seen:string[]=[];
  function check(value:unknown,path:string) {
    if(typeof value==="string"){
      seen.push(path);
      assert.doesNotMatch(value,forbidden,path);
    }else for(const [key,child] of Object.entries(value as Record<string,unknown>))check(child,path?path+"."+key:key);
  }
  check(body,"");
  assert.deepEqual(seen.sort(),keys);
  assert.equal(body.Studies.stopped,undefined);
  assert.ok(body.StudyPages.previousVersions);
  assert.equal(body.SignalV2.workspaceTopics.consumers.teamBase,undefined);
  assert.equal(body.SignalV2.topicsNarratives.insights.sampleMeta,undefined);
  assert.equal(body.Mfp?.fullEstimate,undefined);
  assert.doesNotMatch(JSON.stringify(body),/claude-|micro_?usd|\b(?:USD|tokens?|budget|costs?|costos?|presupuesto|pricing|prompt)\b|κ|\{(?:processed|classified|analyzed|spent)\b|hard_?cap|provider_balance/iu);
});

test("opening a dictionary as a document never renders JSON",async()=>{
  const response=await GET(new Request("http://localhost/messages/en-US",{headers:{accept:"text/html"}}),
    {params:Promise.resolve({locale:"en-US"})});
  assert.equal(response.status,303);
  assert.equal(response.headers.get("location"),"/link-unavailable");
  assert.equal(await response.text(),"");
});

test("team layouts fail back to reader leaves and a client cannot request the team dictionary",async()=>{
  const messages={Listening:{map:{title:"Map"},run:"private"}};
  const reader=async()=>messages;
  const team={userType:"noisia_internal",primaryRole:"analyst"};
  const decode=(data:string)=>JSON.parse(gunzipSync(Buffer.from(data,"base64")).toString());
  assert.deepEqual(decode(await layoutMessages("workspace",team,reader,reader)),messages);
  const projected=readerMessages(messages);
  assert.deepEqual(decode(await layoutMessages("workspace",team,async()=>{throw Error("unavailable");},reader)),projected);
  for(const user of [{...team,userType:"client"},{...team,primaryRole:"client_admin"},undefined]){
    let calls=0;
    assert.deepEqual(decode(await layoutMessages("workspace",user,async()=>{calls++;return messages;},reader)),projected);
    assert.equal(calls,0);
  }
});

test("the Sources dictionary includes discovery for the team and excludes it for clients",async()=>{
  for(const locale of ["en-US","es-MX"] as const){
    const messages=locale==="en-US"?(await import("../../messages/en-US.json")).default:(await import("../../messages/es-MX.json")).default;
    const dictionary=async()=>messages;
    const load=async(userType:string,primaryRole:string)=>{
      const body=await layoutMessages("sources",{userType,primaryRole},dictionary,dictionary,locale);
      return JSON.parse(gunzipSync(Buffer.from(body,"base64")).toString());
    };
    assert.equal((await load("client","client_admin")).SourceDiscovery,undefined);
    assert.deepEqual((await load("noisia_internal","noisia_admin")).SourceDiscovery,messages.SourceDiscovery);
  }
});

test("the agent notice is available in each brand section",async()=>{
  const dictionary=async()=>({BrandQuestions:{title:"Questions"}});
  for(const scope of ["brand","workspace","sources","settings","studies"] as const){
    const payload=await layoutMessages(scope,{userType:"noisia_internal",primaryRole:"analyst"},dictionary,dictionary);
    assert.equal(JSON.parse(gunzipSync(Buffer.from(payload,"base64")).toString()).BrandQuestions.title,"Questions");
  }
});

test("study editing and recovery messages are only sent to team members",async()=>{
 for(const locale of ["en-US","es-MX"] as const){
   const messages=locale==="en-US"?(await import("../../messages/en-US.json")).default:(await import("../../messages/es-MX.json")).default;
   const dictionary=async()=>messages;
   const load=async(userType:string,primaryRole:string)=>JSON.parse(gunzipSync(Buffer.from(await layoutMessages("studies",{userType,primaryRole},dictionary,dictionary,locale),"base64")).toString());
   const reader=await load("client","client_viewer");
   assert.deepEqual(Object.keys(reader.StudyAgent).sort(),["close","empty","mentions"]);
   const team=await load("noisia_internal","noisia_admin");
   assert.ok(team.StudyAgent.proveedor_no_disponible && team.StudyAgent.approve);
 }
});

test("a client can open and edit a private brief without the team dictionary",async()=>{
  for(const locale of ["en-US","es-MX"] as const){
    const messages=locale==="en-US"?(await import("../../messages/en-US.json")).default:(await import("../../messages/es-MX.json")).default;
    const dictionary=async()=>messages;
    const payload=await layoutMessages("brand",{userType:"client",primaryRole:"client_admin"},dictionary,dictionary,locale);
    const visible=JSON.parse(gunzipSync(Buffer.from(payload,"base64")).toString());
    assert.equal(visible.Engagements?.create?.title,messages.Engagements.create.title);
    assert.deepEqual(visible.Engagements.chat,messages.Engagements.chat);
    assert.equal(visible.Engagements.editor.name,messages.Engagements.editor.name);
    assert.equal(visible.Briefs.fields.keywords.label,messages.Briefs.fields.keywords.label);
    assert.deepEqual(visible.Briefs.options.networks,messages.Briefs.options.networks);
    assert.equal(visible.Engagements.editor.archive,undefined);
    assert.equal(visible.Engagements.history,undefined);
    assert.equal(visible.Engagements.proposal,undefined);
    assert.equal(visible.Briefs.sections.internal,undefined);
  }
});

test("the reader gets the two catalog labels directly, without fallbacks", async () => {
  const {readFile} = await import("node:fs/promises");
  for (const key of ["original","date"]) assert.ok(keys.includes("AdminWorkspace.topics.list."+key));
  const manager = await readFile(new URL("../components/brands/TopicsManager.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(manager,/t\.has\("(list\.)?(original|date)"\)/);
});
