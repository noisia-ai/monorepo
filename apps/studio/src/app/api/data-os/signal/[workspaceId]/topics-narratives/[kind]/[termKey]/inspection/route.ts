import { signalReaderResponse, validReaderView } from "@/lib/data-os/signal-reader-payload";
import { loadSignalWorkspaceContextForTopics, topicError, topicResponse } from "../../../../topics/_lib";
import { loadNativeSignalTopicReadBundleV1 } from "@/lib/data-os/signal-workspace-topics-native";
import { bundleForReaderV1, readsConsumerSignalV1 } from "@/lib/data-os/signal-consumer-signal-reader";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request, context: { params: Promise<{ workspaceId: string; kind: string; termKey: string }> }) {
  const { workspaceId, kind, termKey } = await context.params;
  const params = new URL(request.url).searchParams;
  if (params.get("view") !== "all_conversations" || kind !== "topic" && kind !== "narrative")
    return topicResponse({ error: "workspace_topic_not_found" }, 404);
  const scoped = await loadSignalWorkspaceContextForTopics(workspaceId);
  if ("response" in scoped) return scoped.response;
  if (!validReaderView(request, "topics-narratives/[kind]/[termKey]/inspection")) return Response.json({ error: "invalid_view" }, { status: 422 });
  try {
    return signalReaderResponse(request, scoped, "GET topics-narratives/[kind]/[termKey]/inspection", bundleForReaderV1(await loadNativeSignalTopicReadBundleV1({ workspace_id: workspaceId,
      actor_user_id: scoped.session.appUser.id, timezone: scoped.workspace.timezone }, termKey, params, kind), readsConsumerSignalV1(scoped.session.appUser, request, workspaceId)));
  } catch (error) { return topicError(error, "workspace_topic_inspection_unavailable"); }
}
