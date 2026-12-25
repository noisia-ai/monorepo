import { validReaderView, teamReader, clientFields } from "@/lib/data-os/client-reader";
import { nativeTopicsQueryV1 } from "@/lib/data-os/signal-workspace-topics-native";
import { previewRequested } from "@/lib/navigation/listening-preview";
import { listeningMetricsForReaderV1 } from "@/lib/data-os/signal-listening-metrics-reader";
import { readSignalListeningQuestionMetricsV1 } from "@noisia/db";
import { isSignalListeningEnabled, readsWholeListeningSetup } from "@/lib/data-os/signal-listening-api";
import { pool } from "@/lib/db";
import { loadSignalWorkspaceContextForTopics, topicError, topicResponse } from "../../topics/_lib";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Distribution, cross with topics and monthly trend of one question with options. */
export async function GET(request: Request, context: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await context.params;
  if (!isSignalListeningEnabled()) return topicResponse({ error: "listening_not_enabled" }, 404);
  const loaded = await loadSignalWorkspaceContextForTopics(workspaceId);
  if ("response" in loaded) return loaded.response;
  if (!validReaderView(request, "listening/metrics")) return Response.json({ error: "invalid_view" }, { status: 422 });
  const params = new URL(request.url).searchParams;
  const question = params.get("question") ?? "";
  params.delete("question");
  if (!/^[a-z][a-z0-9_]{0,63}$/u.test(question)) return topicResponse({ error: "listening_question_invalid" }, 422);
  try {
    const metrics = await readSignalListeningQuestionMetricsV1({ database: pool,
      workspace_id: workspaceId, actor_user_id: loaded.session.appUser.id, question_key: question,
      lens: { ...nativeTopicsQueryV1(params, true), timezone: loaded.workspace.timezone ?? "UTC" } });
    return topicResponse(clientFields("GET listening/metrics", { contract_version: "signal-listening-metrics-v1",
      ...listeningMetricsForReaderV1(metrics, readsWholeListeningSetup(loaded.session.appUser) && !previewRequested(request, workspaceId)) }, teamReader(request, loaded.session.appUser, loaded.workspace.id)));
  } catch (error) { return topicError(error, "listening_metrics_unavailable"); }
}
