import { teamReader } from "@/lib/data-os/client-reader";
import { signalReaderResponse } from "@/lib/data-os/signal-reader-payload";
import {
  loadSignalWorkspaceContextForTopics,
  requireIdempotencyKey,
  topicError,
  topicResponse
} from "./_lib";
import {
  adoptSignalTopicProductV1,
  createSignalTopicProductV1,
  loadSignalTopicsManagementProductV1
} from "@/lib/data-os/signal-topics-management";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request, context: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await context.params;
  const loaded = await loadSignalWorkspaceContextForTopics(workspaceId);
  if ("response" in loaded) return loaded.response;
  if (new URL(request.url).searchParams.has("view")) return Response.json({ error: "invalid_view" }, { status: 422 });
  try {
    return signalReaderResponse(request, loaded, "GET topics", await loadSignalTopicsManagementProductV1({
      workspace: loaded.workspace, actor: loaded.session.appUser, preview: !teamReader(request, loaded.session.appUser, workspaceId)
    }));
  } catch (error) {
    return topicError(error, "topic_catalog_unavailable");
  }
}

export async function POST(request: Request, context: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await context.params;
  const loaded = await loadSignalWorkspaceContextForTopics(workspaceId);
  if ("response" in loaded) return loaded.response;
  if (new URL(request.url).searchParams.has("view")) return Response.json({ error: "invalid_view" }, { status: 422 });
  const idempotencyKey = requireIdempotencyKey(request);
  if (!idempotencyKey) return topicResponse({ error: "idempotency_key_required",
    message: "Idempotency-Key is required." }, 400);
  let body: { action?: unknown; input?: unknown };
  try { body = await request.json() as typeof body; }
  catch { return topicResponse({ error: "topic_request_invalid", message: "The topic request is invalid." }, 422); }
  try {
    if (body.action === "create") return signalReaderResponse(request, loaded, "POST topics", await createSignalTopicProductV1({
      workspace: loaded.workspace, actor: loaded.session.appUser, idempotencyKey, input: body.input
    }), 201);
    if (body.action === "adopt") return signalReaderResponse(request, loaded, "POST topics", await adoptSignalTopicProductV1({
      workspace: loaded.workspace, actor: loaded.session.appUser, idempotencyKey, input: body.input
    }), 201);
    return topicResponse({ error: "topic_action_invalid", message: "The topic action is invalid." }, 422);
  } catch (error) {
    return topicError(error, "topic_mutation_rejected");
  }
}
