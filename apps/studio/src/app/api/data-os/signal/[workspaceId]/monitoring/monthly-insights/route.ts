import { previewRequested } from "@/lib/navigation/listening-preview";
import { signalReaderResponse } from "@/lib/data-os/signal-reader-payload";
import {readsConsumerSignalV1} from "@/lib/data-os/signal-consumer-signal-reader";
import {loadWorkspaceMonitoringInsightsV1,requestWorkspaceMonitoringInsightsV1,MonitoringInsightsError} from '@noisia/db';
import {pool} from '@/lib/db';
import {loadSignalWorkspaceContextForTopics,requireIdempotencyKey} from '../../topics/_lib';
import {monthlyInsightsForReader,requireMonitoringInsightManagerV1,monitoringInsightContextV1,monitoringInsightBodyV1,monitoringInsightHeadersV1,monitoringInsightErrorV1} from '@/lib/data-os/workspace-monitoring-insights';
export const runtime='nodejs';
export const dynamic='force-dynamic';
type Context={params:Promise<{workspaceId:string}>};
export async function GET(request:Request,context:Context){
 const loaded=await loadSignalWorkspaceContextForTopics((await context.params).workspaceId);
 if('response' in loaded)return loaded.response;
  if (new URL(request.url).searchParams.has("view")) return Response.json({ error: "invalid_view" }, { status: 422 });
 try{const view=await loadWorkspaceMonitoringInsightsV1({database:pool,workspace_id:loaded.workspace.id,
  actor_user_id:loaded.session.appUser.id,...monitoringInsightContextV1(request)});
  return signalReaderResponse(request, loaded, "GET monitoring/monthly-insights", monthlyInsightsForReader(view,readsConsumerSignalV1(loaded.session.appUser,request,loaded.workspace.id)));}
 catch(error){return monitoringInsightErrorV1(error);}
}
export async function POST(request:Request,context:Context){
 const loaded=await loadSignalWorkspaceContextForTopics((await context.params).workspaceId);
 if('response' in loaded)return loaded.response;
  if (previewRequested(request, (await context.params).workspaceId)) return Response.json({ error: "forbidden" }, { status: 403 });
  if (new URL(request.url).searchParams.has("view")) return Response.json({ error: "invalid_view" }, { status: 422 });
 try{
  if(!readsConsumerSignalV1(loaded.session.appUser,request,loaded.workspace.id))
    return Response.json({error:"monitoring_insights_forbidden"},{status:403,headers:monitoringInsightHeadersV1});
  requireMonitoringInsightManagerV1(loaded.session.appUser.primaryRole);
  const key=requireIdempotencyKey(request);
  if(!key)throw new MonitoringInsightsError('monitoring_insights_idempotency_key_required',422);
  if(Number(request.headers.get('content-length')??0)>4096)throw new MonitoringInsightsError('monitoring_insights_request_invalid',422);
  let body:unknown;try{const raw=await request.text();if(raw.length>4096)throw Error();body=JSON.parse(raw);}catch{throw new MonitoringInsightsError('monitoring_insights_request_invalid',422);}
  if(!monitoringInsightBodyV1(body))throw new MonitoringInsightsError('monitoring_insights_request_invalid',422);
  const access={database:pool,workspace_id:loaded.workspace.id,actor_user_id:loaded.session.appUser.id,...monitoringInsightContextV1(request)};
  await requestWorkspaceMonitoringInsightsV1({...access,...body,idempotency_key:key,budget_cap_micro_usd:2000000});
  // The owner itself is the durable dispatch source. A failed/lost queue write
  // cannot leave an admitted run unreachable by the native worker drainer.
  return Response.json(monthlyInsightsForReader(await loadWorkspaceMonitoringInsightsV1(access),true),{status:202,headers:monitoringInsightHeadersV1});
 }catch(error){return monitoringInsightErrorV1(error);}
}
