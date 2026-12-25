import { previewRequested } from "@/lib/navigation/listening-preview";
import { clientFields } from "@/lib/data-os/client-reader";
import { SignalLabelingError, mapEditorialSettingsV1, getMassLabelingStudyPolicyV1, updateMassLabelingStudyPolicyV1 } from "@noisia/db";
import { labelingStudySettingsInputSchemaV1 } from "@/lib/data-os/signal-labeling-settings";
import { readsWholeListeningSetup } from "@/lib/data-os/signal-listening-api";
import { pool } from "@/lib/db";
import { loadSignalWorkspaceContextForTopics, topicError, topicResponse } from "../../topics/_lib";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const editorialSchema = labelingStudySettingsInputSchemaV1.pick({
  expected_revision: true, category: true, lexicon_terms: true
}).strict();

async function editorial(user: { id: string; userType: string; primaryRole: string }, workspaceId: string, request?: Request) {
  if (user.userType !== "client" || user.primaryRole !== "client_admin") return topicResponse({ error: "study_policy_forbidden" }, 403);
  const input = request && editorialSchema.safeParse(await request.json().catch(() => null));
  if (input && !input.success) return topicResponse({ error: "study_policy_request_invalid" }, 422);
  try {
    return topicResponse(clientFields(request ? "PUT labeling/settings" : "GET labeling/settings", await mapEditorialSettingsV1({ database: pool, workspace_id: workspaceId,
      actor_user_id: user.id }, input?.data)));
  } catch (error) {
    if (error instanceof SignalLabelingError) return topicResponse({ error: "map_edit_rejected" }, error.status);
    return topicResponse({ error: "map_edit_unavailable" }, 503);
  }
}

export async function GET(request: Request, context: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await context.params;
  const loaded = await loadSignalWorkspaceContextForTopics(workspaceId);
  if ("response" in loaded) return loaded.response;
  if (previewRequested(request, (await context.params).workspaceId)) return Response.json({ error: "forbidden" }, { status: 403 });
  if (new URL(request.url).searchParams.has("view")) return Response.json({ error: "invalid_view" }, { status: 422 });
  if (new URL(request.url).search) return topicResponse({ error: "study_policy_request_invalid" }, 422);
  if (!readsWholeListeningSetup(loaded.session.appUser)) return editorial(loaded.session.appUser, workspaceId);
  try {
    return topicResponse(await getMassLabelingStudyPolicyV1({ database: pool,
      workspace_id: workspaceId, actor_user_id: loaded.session.appUser.id }));
  } catch (error) { return topicError(error, "study_policy_unavailable"); }
}

export async function PUT(request: Request, context: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await context.params;
  const loaded = await loadSignalWorkspaceContextForTopics(workspaceId);
  if ("response" in loaded) return loaded.response;
  if (previewRequested(request, (await context.params).workspaceId)) return Response.json({ error: "forbidden" }, { status: 403 });
  if (new URL(request.url).searchParams.has("view")) return Response.json({ error: "invalid_view" }, { status: 422 });
  if (!readsWholeListeningSetup(loaded.session.appUser)) return editorial(loaded.session.appUser, workspaceId, request);
  try {
    const input = labelingStudySettingsInputSchemaV1.parse(await request.json());
    return topicResponse(await updateMassLabelingStudyPolicyV1({ database: pool,
      workspace_id: workspaceId, actor_user_id: loaded.session.appUser.id, ...input }));
  } catch (error) { return topicError(error, "study_policy_update_rejected"); }
}
