import assert from "node:assert/strict";
import test from "node:test";
import {GET} from "../app/messages/[locale]/route";

for(const locale of ["en-US","es-MX"])test("shared catalog excludes team copy in "+locale,async()=>{
  const response=await GET(new Request("http://localhost/messages/"+locale),{params:Promise.resolve({locale})});
  const body=await response.json();
  assert.ok(body.TopicsV4 && body.Controls && body.App);
  assert.ok(body.SignalV2.dataScope.coverage && body.Listening.map.title && body.Listening.metrics.title);
  assert.ok(body.Briefs.fields.cost_of_error.label);
  assert.equal(body.Listening.run,undefined);
  assert.equal(body.AdminWorkspace.topics.analysis,undefined);
  assert.equal(body.StudyLabeling,undefined);
  assert.equal(body.AdminWorkspace.brandOs.semanticContext,undefined);
  assert.equal(body.AdminWorkspace.data.acquisition.generation,undefined);
  assert.equal(body.Studies.stopped,undefined);
  assert.equal(body.SignalV2.workspaceTopics.consumers.teamBase,undefined);
  assert.equal(body.SignalV2.topicsNarratives.insights.sampleMeta,undefined);
  assert.equal(body.Mfp.fullEstimate,undefined);
  assert.doesNotMatch(JSON.stringify(body),/claude-|micro_?usd|\b(?:USD|tokens?|budget|costs?|costos?|presupuesto|pricing|prompt)\b|κ|\{(?:processed|classified|analyzed|spent)\b|hard_?cap|provider_balance/iu);
});

test("opening a dictionary as a document never renders JSON",async()=>{
  const response=await GET(new Request("http://localhost/messages/en-US",{headers:{accept:"text/html"}}),
    {params:Promise.resolve({locale:"en-US"})});
  assert.equal(response.status,303);
  assert.equal(response.headers.get("location"),"/link-unavailable");
  assert.equal(await response.text(),"");
});
