import { previewRequested } from "@/lib/navigation/listening-preview";
import { getSignalStudyStanceV1, setSignalStudyStanceV1 } from "@noisia/db";
import { readsWholeListeningSetup } from "@/lib/data-os/signal-listening-api";
import { studyStanceInputSchemaV1 } from "@/lib/data-os/signal-study-stance-api";
import { pool } from "@/lib/db";
import { loadSignalWorkspaceContextForTopics, topicError, topicResponse } from "../topics/_lib";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CONTRACT = "signal-study-stance-v1";
/** Who set it is the team's to know as "an agent" or "a person": the id of the user does not leave the server. */
const shown = (stance: { workspace_id: string; stance_kind: string; provenance: "agent" | "human" | null; updated_at: string | null }) =>
  ({ contract_version: CONTRACT, workspace_id: stance.workspace_id, stance_kind: stance.stance_kind, provenance: stance.provenance, updated_at: stance.updated_at });

export async function GET(request: Request, context: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await context.params;
  const loaded = await loadSignalWorkspaceContextForTopics(workspaceId);
  if ("response" in loaded) return loaded.response;
  if (previewRequested(request, (await context.params).workspaceId)) return Response.json({ error: "forbidden" }, { status: 403 });
  if (new URL(request.url).searchParams.has("view")) return Response.json({ error: "invalid_view" }, { status: 422 });
  if (new URL(request.url).search) return topicResponse({ error: "study_stance_request_invalid" }, 422);
  // It is part of the setup the team works with, beside the category. No screen of a client paints it.
  if (!readsWholeListeningSetup(loaded.session.appUser)) return topicResponse({ error: "study_stance_forbidden" }, 403);
  try {
    return topicResponse(shown(await getSignalStudyStanceV1({ database: pool, workspace_id: workspaceId, actor_user_id: loaded.session.appUser.id })));
  } catch (error) { return topicError(error, "study_stance_unavailable"); }
}

/** A person says how the brand's subject is talked about. The database checks that they may edit the brand's setup. */
export async function PUT(request: Request, context: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await context.params;
  const loaded = await loadSignalWorkspaceContextForTopics(workspaceId);
  if ("response" in loaded) return loaded.response;
  if (previewRequested(request, (await context.params).workspaceId)) return Response.json({ error: "forbidden" }, { status: 403 });
  if (new URL(request.url).searchParams.has("view")) return Response.json({ error: "invalid_view" }, { status: 422 });
  if (!readsWholeListeningSetup(loaded.session.appUser)) return topicResponse({ error: "study_stance_forbidden" }, 403);
  try {
    const input = studyStanceInputSchemaV1.parse(await request.json());
    return topicResponse(shown(await setSignalStudyStanceV1({ database: pool, workspace_id: workspaceId,
      actor_user_id: loaded.session.appUser.id, stance_kind: input.stance_kind, provenance: "human" })));
  } catch (error) { return topicError(error, "study_stance_update_rejected"); }
}
