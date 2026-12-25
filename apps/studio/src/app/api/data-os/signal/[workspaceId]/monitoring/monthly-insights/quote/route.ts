import { previewRequested } from "@/lib/navigation/listening-preview";
import { operationView } from "@/lib/api/operation-view";
import {quoteWorkspaceMonitoringInsightsV1} from '@noisia/db';
import {pool} from '@/lib/db';
import {loadSignalWorkspaceContextForTopics} from '../../../topics/_lib';
import {requireMonitoringInsightManagerV1,monitoringInsightContextV1,monitoringInsightHeadersV1,monitoringInsightErrorV1} from '@/lib/data-os/workspace-monitoring-insights';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(request:Request,context:{params:Promise<{workspaceId:string}>}){
 const loaded=await loadSignalWorkspaceContextForTopics((await context.params).workspaceId);
 if('response' in loaded)return loaded.response;
  if (previewRequested(request, (await context.params).workspaceId)) return Response.json({ error: "forbidden" }, { status: 403 });
  if (new URL(request.url).searchParams.has("view")) return Response.json({ error: "invalid_view" }, { status: 422 });
 try{
  requireMonitoringInsightManagerV1(loaded.session.appUser.primaryRole);
  return Response.json(operationView(await quoteWorkspaceMonitoringInsightsV1({database:pool,workspace_id:loaded.workspace.id,
   actor_user_id:loaded.session.appUser.id,budget_cap_micro_usd:2000000,...monitoringInsightContextV1(request)})),{headers:monitoringInsightHeadersV1});
 }catch(error){return monitoringInsightErrorV1(error);}
}
