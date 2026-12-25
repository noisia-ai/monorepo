import { previewRequested } from "@/lib/navigation/listening-preview";
import { clientFields } from "@/lib/data-os/client-reader";
import { publishedStudyRows } from "@noisia/db/study-revisions";
import { teamStudyRead } from "@/lib/data-os/study-visibility";
import { featureEnabled } from "@/lib/business-features";
import { updateStudyBook, cancelSignalStudyV1, continueSignalStudyV1, discardSignalStudyV1, readSignalStudiesV1 } from "@noisia/db";
import { isSignalListeningEnabled, readsWholeListeningSetup } from "@/lib/data-os/signal-listening-api";
import { teamStudies,finishedStudiesForClient, studyActionInputSchemaV1 } from "@/lib/data-os/signal-study-api";
import { pool } from "@/lib/db";
import { loadSignalWorkspaceContextForTopics, topicError, topicResponse } from "../../topics/_lib";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** One study with its directional result. */
export async function GET(request: Request, context: { params: Promise<{ workspaceId: string; studyId: string }> }) {
  const { workspaceId, studyId } = await context.params;
  if (!isSignalListeningEnabled()) return topicResponse({ error: "listening_not_enabled" }, 404);
  const loaded = await loadSignalWorkspaceContextForTopics(workspaceId);
  if ("response" in loaded) return loaded.response;
  if (new URL(request.url).searchParams.has("view")) return Response.json({ error: "invalid_view" }, { status: 422 });
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu.test(studyId)) return topicResponse({ error: "study_request_invalid" }, 422);
  try {
    const result = await readSignalStudiesV1({ database: pool, workspace_id: workspaceId, actor_user_id: loaded.session.appUser.id, study_id: studyId });
    const team = teamStudyRead(request, workspaceId, readsWholeListeningSetup(loaded.session.appUser));
    const { organizationId, subject } = loaded.workspace;
    if (!team) result.studies = await publishedStudyRows(pool, {
      workspace: workspaceId, organization: organizationId, brand: subject.type === "brand" ? subject.id : null,
    }, result.studies);
    const visible = team ? teamStudies(result) : finishedStudiesForClient(result.studies);
    return visible.studies.length ? topicResponse(clientFields("GET studies/[studyId]", visible, team)) : topicResponse(clientFields("GET studies/[studyId]", { error: "study_unavailable" }, team), 404);
  } catch (error) { return topicError(error, "study_unavailable"); }
}

/** Goes on with a study that reached its ceiling: it keeps what it paid for and returns to the queue under a new ceiling. */
export async function POST(request: Request, context: { params: Promise<{ workspaceId: string; studyId: string }> }) {
  const { workspaceId, studyId } = await context.params;
  if (!isSignalListeningEnabled()) return topicResponse({ error: "listening_not_enabled" }, 404);
  const loaded = await loadSignalWorkspaceContextForTopics(workspaceId);
  if ("response" in loaded) return loaded.response;
  if (previewRequested(request, (await context.params).workspaceId)) return Response.json({ error: "forbidden" }, { status: 403 });
  if (new URL(request.url).searchParams.has("view")) return Response.json({ error: "invalid_view" }, { status: 422 });
  if (!readsWholeListeningSetup(loaded.session.appUser)) return topicResponse({ error: "studies_forbidden" }, 403);
  try {
    const input = studyActionInputSchemaV1.parse(await request.json());
    if(input.action==="save_plan" || input.action==="measure_plan"){
      if(!await featureEnabled("studies",loaded.workspace.organizationId))return topicResponse({error:"study_unavailable"},404);
      return topicResponse(await updateStudyBook({...input,database:pool,workspace_id:workspaceId,
        actor_user_id:loaded.session.appUser.id,study_id:studyId}),200);
    }
    // The server checks that who asks may run studies of this brand, for both actions.
    if (input.action === "cancel") {
      return topicResponse({ contract_version: "signal-study-canceled-v1",
        ...await cancelSignalStudyV1({ database: pool, workspace_id: workspaceId, actor_user_id: loaded.session.appUser.id, study_id: studyId }) }, 200);
    }
    if (input.action === "discard") {
      return topicResponse({ contract_version: "signal-study-discarded-v1",
        ...await discardSignalStudyV1({ database: pool, workspace_id: workspaceId, actor_user_id: loaded.session.appUser.id, study_id: studyId }) }, 200);
    }
    return topicResponse({ contract_version: "signal-study-continued-v1",
      ...await continueSignalStudyV1({ database: pool, workspace_id: workspaceId, actor_user_id: loaded.session.appUser.id, study_id: studyId }) }, 202);
  } catch (error) { return topicError(error, "study_rejected"); }
}
