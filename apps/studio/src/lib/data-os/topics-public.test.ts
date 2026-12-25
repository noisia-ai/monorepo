import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { z } from "zod";
import * as topics from "./signal-topics-management";

const privateData = {run_key:"private", id:"private", budget_cap_usd:3, estimated_cost_usd:1, actual_cost_usd:2,
  input_tokens:3, output_tokens:4, error_message:"private", analyzed_mentions:200};
const text = { en_us: "Delivery", es_mx:"Entrega", ...privateData };
const payload = { contract_version:"insights", state:"ready", run:{status:"completed", ...privateData},
  enrichment:privateData, result:{ sample:privateData, packet_hash:"private", calculated_through:"2026-12-01",
    window:{start:"2026-11-01",end:"2026-12-01",days:30,...privateData},
    items:[{insight_id:"finding",priority:1,kind:"experience_pattern",tone:"positive",confidence:"medium",
      title:text,headline:text,explanation:text,why_it_matters:text,limitations:[text],internal_context_refs:[privateData],
      supporting_mention_ids:["evidence"],chart:{type:"bar",items:[{key:"Delivery",value:5,...privateData}]},...privateData}]}};
const clean = (body:unknown) => assert.doesNotMatch(JSON.stringify(body), /private|budget|_usd|tokens|run_key|search_execution_id|error_message|analyzed_mentions|internal_context_refs|packet_hash|sample|persisted_mentions/u);
function getInsights(team:boolean, governed:boolean, fail=false) {
  const source = readFileSync(new URL("../../app/api/data-os/signal/[workspaceId]/topics-narratives/insights/route.ts",import.meta.url),"utf8");
  const api:Record<string,unknown> = {};
  const deps = {z, loadSignalWorkspaceModuleContext:async()=>({workspace:{id:"one",timezone:"UTC"},isInternalUser:team,
    servingScope:{rollout_mode:governed?"governed":"legacy"},finalizeServingScope:async()=>({run_key:"private"})}),
    loadSignalTaxonomyInsightsV1:async()=>{if(fail)throw Error("private");return payload;},
    signalJsonResponse:(_:Request,b:unknown)=>Response.json(b),signalModuleServingEtagSeedV1:()=>"etag",
    signalBackendErrorResponse:(e:Error)=>Response.json({error:e.message},{status:503})};
  new Function("require","exports",ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(
    ()=>deps,api);
  return (api.GET as (r:Request,c:unknown)=>Promise<Response>)(new Request("https://example.invalid/"),{params:Promise.resolve({workspaceId:"one"})});
}
for(const governed of [false,true]) test("insight GET sends published findings only to clients, governed="+governed, async()=>{
  const res=await getInsights(false,governed);
  assert.equal(res.status,200);
  const body=await res.json();
  clean(body);
  assert.equal(body.result.items[0].title.es_mx,"Entrega");
  assert.equal(body.result.items[0].chart.items[0].value,5);
  assert.deepEqual(body.result.items[0].supporting_mention_ids,["evidence"]);
  const internal=await (await getInsights(true,governed)).json();
  assert.equal(internal.run.status,"completed");
  assert.doesNotMatch(JSON.stringify(internal),/budget|_usd|tokens/u);
  const failure=await getInsights(false,governed,true);
  assert.equal(failure.status,503);
  clean(await failure.json());
});

test("the catalogue used by GET and hydration keeps client edit rights without operational counts or lineage", () => {
  const catalog = {workspace:{slug:"demo"}, capabilities:{can_view:true,can_edit:true,can_execute:true,can_adopt:true},
    search_execution_id:"private", execution:privateData, discovered:{...privateData,items:[privateData]},
    readiness:{state:"ready", ...privateData}, topics:[{label:"Delivery",localization:{es:{name:"Entrega",...privateData}},source:privateData,counts:{relevant:7,doubt:1,excluded:0,...privateData}}]};
  const input = catalog as unknown as Parameters<typeof topics.catalogForReader>[0];
  for(const role of ["client","unknown"]) {
    const view=topics.catalogForReader(input,role);
    clean(view);
    assert.equal(view.capabilities.can_edit,true);
    assert.equal(view.capabilities.can_execute,false);
    assert.ok(!("counts" in view.topics[0]!));
    assert.deepEqual(view.topics[0]!.localization, {es:{name:"Entrega"}});
  }
  assert.equal(topics.catalogForReader(input,"noisia_internal").search_execution_id,"private");
});
