import { teamReader, clientFields } from "@/lib/data-os/client-reader";
import { analysisRequest, analysisView } from "@/lib/data-os/workspace-analysis-view";
import { loadSignalWorkspaceCapabilitiesStoreV1 } from "@noisia/db";
import { pool } from "@/lib/db";
import { loadSignalWorkspaceContextForTopics, requireIdempotencyKey, topicError, topicResponse } from "../_lib";
import { loadWorkspaceAnalysisForActorV1, requestWorkspaceAnalysisForActorV1 } from "@/lib/data-os/signal-workspace-analysis";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request, context: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await context.params;
  const loaded = await loadSignalWorkspaceContextForTopics(workspaceId);
  if ("response" in loaded) return loaded.response;
  if (new URL(request.url).searchParams.has("view")) return Response.json({ error: "invalid_view" }, { status: 422 });
  const query = new URL(request.url).searchParams;
  if ([...query.keys()].some((key) => key !== "idempotency_key" || query.getAll(key).length !== 1)) return topicResponse({ error: "workspace_analysis_request_invalid" }, 422);
  const key = query.get("idempotency_key");
  if (!teamReader(request, loaded.session.appUser, workspaceId)) {
    // A request key identifies internal work. Do not even load the operational
    // status, provider estimates or run receipts on the client path.
    const denied = () => topicResponse({ error: "topic_catalog_forbidden" }, 403);
    if (key !== null) return denied();
    try {
      const access = await loadSignalWorkspaceCapabilitiesStoreV1({
        queryable: pool, workspace_id: loaded.workspace.id, actor_user_id: loaded.session.appUser.id
      });
      return access.can_view ? topicResponse(clientFields("GET topics/analysis", { can_view: true, can_execute: false })) : denied();
    } catch {
      return topicResponse({ error: "workspace_analysis_status_unavailable" }, 503);
    }
  }
  if (key !== null && !/^[A-Za-z0-9._:-]{8,200}$/u.test(key)) return topicResponse({ error: "workspace_analysis_request_invalid" }, 422);
  const actor = loaded.session.appUser.id;
  const saved = request.headers.get("X-Noisia-Pending-Action");
  let pending;
  if (key && saved) {
    try { pending = { key, body: analysisRequest(JSON.parse(saved), workspaceId, actor) }; }
    catch { return topicResponse({ error: "workspace_analysis_request_invalid" }, 422); }
  }
  try { return topicResponse(analysisView(await loadWorkspaceAnalysisForActorV1({ workspaceId,
    actorUserId: loaded.session.appUser.id, idempotencyKey: key ?? undefined }), actor, pending)); }
  catch (error) { return topicError(error, "workspace_analysis_status_unavailable"); }
}

export async function POST(request: Request, context: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await context.params;
  const loaded = await loadSignalWorkspaceContextForTopics(workspaceId, "team");
  if ("response" in loaded) return loaded.response;
  const key = requireIdempotencyKey(request);
  if (!key || !/^[A-Za-z0-9._:-]{8,200}$/u.test(key)) return topicResponse({ error: "idempotency_key_required" }, 400);
  let body: unknown;
  try { body = analysisRequest(await request.json(), workspaceId, loaded.session.appUser.id); }
  catch { return topicResponse({ error: "workspace_analysis_request_invalid" }, 422); }
  try { const status = await requestWorkspaceAnalysisForActorV1({ workspaceId,
    actorUserId: loaded.session.appUser.id, idempotencyKey: key, body }, true);
    return topicResponse(status === null ? { accepted: true } : analysisView(status, loaded.session.appUser.id, { key, body }), 202); }
  catch (error) { return topicError(error, "workspace_analysis_request_rejected"); }
}
