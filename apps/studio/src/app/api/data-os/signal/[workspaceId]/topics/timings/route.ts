import { loadSignalWorkspaceCapabilitiesStoreV1 } from "@noisia/db";
import { readBuildPause, resumeFirstBuild } from "@noisia/db/signal-first-build";
import { readPipelineSteps } from "@noisia/db/signal-pipeline-stage-timings";
import { pool } from "@/lib/db";
import { loadSignalWorkspaceContextForTopics, topicResponse } from "../_lib";

export async function GET(_request:Request,context:{params:Promise<{workspaceId:string}>}){
  const {workspaceId}=await context.params;
  const loaded=await loadSignalWorkspaceContextForTopics(workspaceId,"team");
  if("response" in loaded)return loaded.response;
  try{
    const access=await loadSignalWorkspaceCapabilitiesStoreV1({queryable:pool,workspace_id:loaded.workspace.id,
      actor_user_id:loaded.session.appUser.id});
    if(!access.can_view||!access.can_request_processing)return topicResponse({error:"forbidden"},403);
    return topicResponse({steps:await readPipelineSteps(pool,loaded.workspace.id),
      pause:await readBuildPause(pool,loaded.workspace.id)});
  }catch{return topicResponse({error:"unavailable"},503);}
}

export async function POST(request:Request,context:{params:Promise<{workspaceId:string}>}){
  const {workspaceId}=await context.params;
  const loaded=await loadSignalWorkspaceContextForTopics(workspaceId,"team");
  if("response" in loaded)return loaded.response;
  if(request.headers.get("X-Noisia-Action")!=="resume" ||
      !["same-origin",null].includes(request.headers.get("sec-fetch-site")))return topicResponse({error:"forbidden"},403);
  try {
    return await resumeFirstBuild(pool,loaded.workspace.id,loaded.session.appUser.id)
      ? topicResponse({resumed:true}) : topicResponse({error:"not_resumable"},409);
  } catch { return topicResponse({error:"unavailable"},503); }
}
