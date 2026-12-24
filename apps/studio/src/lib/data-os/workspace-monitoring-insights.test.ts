import assert from 'node:assert/strict';
import test from 'node:test';
import {requireMonitoringInsightManagerV1,monitoringInsightBodyV1,monitoringInsightContextV1,monitoringInsightErrorV1} from './workspace-monitoring-insights';
import {MonitoringInsightsError} from '@noisia/db';
test('native insights accept only the bound segment/locale and fixed explicit budget',()=>{
 assert.doesNotThrow(()=>requireMonitoringInsightManagerV1('noisia_admin'));
 assert.throws(()=>requireMonitoringInsightManagerV1('client_admin'));
 assert.deepEqual(monitoringInsightContextV1(new Request('https://studio.invalid/insights')),{conversation_segment:'conversation',locale:'es-MX'});
 assert.deepEqual(monitoringInsightContextV1(new Request('https://studio.invalid/insights?conversation_segment=all&locale=en-US')),{conversation_segment:'all',locale:'en-US'});
 for(const query of ['date_from=2026-01-01','conversation_segment=conversation&conversation_segment=all','locale=pt-BR'])
  assert.throws(()=>monitoringInsightContextV1(new Request('https://studio.invalid/insights?'+query)));
 const body={quote_digest:'sha256:'+'a'.repeat(64)};
 assert.equal(monitoringInsightBodyV1(body),true);
 for(const invalid of [{...body,budget_cap_micro_usd:2000001},{...body,packet:{}},{...body,scope:'other'}])assert.equal(monitoringInsightBodyV1(invalid),false);
});
test('only definitive domain rejections return 4xx; unknown commits stay opaque 503',async()=>{
 const rejected=monitoringInsightErrorV1(new MonitoringInsightsError('monitoring_insights_quote_changed'));
 assert.equal(rejected.status,409);assert.equal(rejected.headers.get('Cache-Control'),'private, no-store');
 const uncertain=monitoringInsightErrorV1(new Error('COMMIT lost: private database detail'));
 assert.equal(uncertain.status,503);
 assert.deepEqual(await uncertain.json(),{error:'monitoring_insights_temporarily_unavailable'});
});

test("monthly insights expose the published reading without run, billing or request metadata", async () => {
  const { monthlyInsightsForReader } = await import("./workspace-monitoring-insights");
  const view = {
    contract_version: "signal-workspace-monitoring-insights-view-v1", workspace_id: "workspace",
    request_scope: "private", observed_at: "private", authorization: { can_request: true, max_budget_micro_usd: 15 },
    run: { id: "private", settled_micro_usd: 10, error_code: "private" },
    monthly_insights: { candidate_hash: "private", items: [], scope_segment: "conversation" }
  } as unknown as Parameters<typeof monthlyInsightsForReader>[0];
  const team = monthlyInsightsForReader(view, true);
  assert.doesNotMatch(JSON.stringify(team), /micro_usd/);
  assert.equal(team.authorization.can_request, true);
  const visible = monthlyInsightsForReader(view, false);
  const { readsConsumerSignalV1 } = await import("./signal-consumer-signal-reader");
  const internal = {primaryRole:"analyst",userType:"noisia_internal"};
  const request = new Request("https://studio.invalid/",{headers:{cookie:"noisia-listening-preview-one=1"}});
  assert.deepEqual(monthlyInsightsForReader(view, readsConsumerSignalV1(internal,request,"one")),visible);
  assert.deepEqual(monthlyInsightsForReader(view, readsConsumerSignalV1(internal,request,"two")),team);
  assert.equal(visible.monthly_insights.scope_segment, "conversation");
  assert.equal(visible.authorization.can_request, false);
  assert.doesNotMatch(JSON.stringify(visible), /private|micro_usd|request_scope|error_code/);
  assert.equal(view.authorization.can_request, true);
});

test("monthly sentiment uses the collected volume for the same window and hides the old editorial calculation",async()=>{
  const {monthlyInsightsForReader}=await import("./workspace-monitoring-insights");
  const items=[{kind:"volume_momentum",metric:{current:3849,previous:3200}},
    {kind:"sentiment_balance",metric:{current:340/1710,previous:0.1},evidence:{evidence_count:1710,mention_ids:[]},
      chart:{type:"donut",items:[{key:"positive",value:615},{key:"negative",value:275},{key:"neutral",value:820}],
        previous_items:[{key:"positive",value:100},{key:"negative",value:20},{key:"neutral",value:680}]},
      editorial:{state:"claude",explanation:"1,710 classified"}}];
  const view={monthly_insights:{items}} as unknown as Parameters<typeof monthlyInsightsForReader>[0];
  const result=monthlyInsightsForReader(view,false).monthly_insights.items[1]!;
  assert.doesNotMatch(JSON.stringify(result),/1,?710/);
  assert.equal(result.evidence.evidence_count,3849);
  assert.equal(result.metric.current,340/3849);
  assert.equal(result.metric.previous,80/3200);
  assert.equal(items[1]!.evidence!.evidence_count,1710);
  items.shift();
  const unavailable=monthlyInsightsForReader(view,false).monthly_insights;
  assert.deepEqual(unavailable.items,[]);
  assert.ok("sentiment_unavailable" in unavailable && unavailable.sentiment_unavailable);
  assert.doesNotMatch(JSON.stringify(unavailable),/1,?710|classified/);
});
