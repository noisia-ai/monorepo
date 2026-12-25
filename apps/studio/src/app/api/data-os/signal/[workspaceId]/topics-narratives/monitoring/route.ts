import { signalReaderResponse, validReaderView } from "@/lib/data-os/signal-reader-payload";
import { allowImportedSignalFallbackV1 } from "@/lib/data-os/signal-imported-serving";
import { loadSignalWorkspaceContextForTopics, topicError, topicResponse } from "../../topics/_lib";
import { loadNativeSignalTopicsPageV1 } from "@/lib/data-os/signal-workspace-topics-native";
import { monitoringOverviewForReaderV1, readsConsumerSignalV1 } from "@/lib/data-os/signal-consumer-signal-reader";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request, context: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await context.params;
  const params = new URL(request.url).searchParams;
  if (params.get("view") !== "all_conversations") return topicResponse({ error: "workspace_topic_not_found" }, 404);
  const scoped = await loadSignalWorkspaceContextForTopics(workspaceId);
  if ("response" in scoped) return scoped.response;
  if (!validReaderView(request, "topics-narratives/monitoring")) return Response.json({ error: "invalid_view" }, { status: 422 });
  try {
    if (!params.has("conversation_segment")) params.set("conversation_segment", "conversation");
    const bundle = await loadNativeSignalTopicsPageV1({
      workspace_id: scoped.workspace.id, actor_user_id: scoped.session.appUser.id,
      timezone: scoped.workspace.timezone, imported_fallback: allowImportedSignalFallbackV1(scoped.workspace)
    }, params, { surface: "monitoring" });
    return bundle ? signalReaderResponse(request, scoped, "GET topics-narratives/monitoring", monitoringOverviewForReaderV1(bundle.overview, readsConsumerSignalV1(scoped.session.appUser, request, workspaceId))) : topicResponse({ error: "workspace_topic_not_found" }, 404);
  } catch (error) { return topicError(error, "workspace_monitoring_unavailable"); }
}
