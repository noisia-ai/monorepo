import { signalReaderResponse } from "@/lib/data-os/signal-reader-payload";
import { loadSignalWorkspaceContextForTopics, requireIdempotencyKey, topicError, topicResponse } from '../../_lib';
import { loadWorkspaceTopicConsolidationActivationV1, mutateWorkspaceTopicConsolidationActivationV1,
 prepareWorkspaceTopicConsolidationActivationV1 } from '@/lib/data-os/signal-topic-consolidation-activation-control';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(request:Request,context:{params:Promise<{workspaceId:string}>}){
 const {workspaceId}=await context.params,loaded=await loadSignalWorkspaceContextForTopics(workspaceId);
 if('response' in loaded)return loaded.response;
  if (new URL(request.url).searchParams.has("view")) return Response.json({ error: "invalid_view" }, { status: 422 });
 try{return signalReaderResponse(request, loaded, "GET topics/consolidation/activation", await loadWorkspaceTopicConsolidationActivationV1({workspaceId,actorUserId:loaded.session.appUser.id}));}
 catch(error){return topicError(error,'topic_consolidation_activation_unavailable');}
}
export async function POST(request:Request,context:{params:Promise<{workspaceId:string}>}){
 const {workspaceId}=await context.params,loaded=await loadSignalWorkspaceContextForTopics(workspaceId);
 if('response' in loaded)return loaded.response;
  if (new URL(request.url).searchParams.has("view")) return Response.json({ error: "invalid_view" }, { status: 422 });
 const idempotency_key=requireIdempotencyKey(request);
 if(!idempotency_key)return topicResponse({error:'idempotency_key_required'},400);
 try{
  const body:unknown=await request.json(),scope={workspaceId,actorUserId:loaded.session.appUser.id};
  if(body&&typeof body==='object'&&!Array.isArray(body)&&'action' in body&&body.action==='prepare'){
   if(Object.keys(body).sort().join(',')!=='action,revision_digest,revision_id'||!('revision_id' in body)||typeof body.revision_id!=='string'
    ||!('revision_digest' in body)||typeof body.revision_digest!=='string')return topicResponse({error:'topic_consolidation_activation_request_invalid'},422);
   return signalReaderResponse(request, loaded, "POST topics/consolidation/activation", await prepareWorkspaceTopicConsolidationActivationV1({...scope,revisionId:body.revision_id,revisionDigest:body.revision_digest}));
  }
  return signalReaderResponse(request, loaded, "POST topics/consolidation/activation", await mutateWorkspaceTopicConsolidationActivationV1({...scope,idempotencyKey:idempotency_key,command:body}));
 }catch(error){return topicError(error,'topic_consolidation_activation_rejected');}
}
