import { previewRequested } from "@/lib/navigation/listening-preview";
import { operationResponse as topicResponse } from "@/lib/api/operation-view";
import { readsWholeListeningSetup } from "@/lib/data-os/signal-listening-api";
import { continueMassLabelingV1, enableMassLabelingProductV2, loadMassLabelingProductStatusV2, requestMassLabelingProductV2,
  retryMassLabelingProductV2, signalAutomaticCeilingMicroUsdV1, signalContinuedCeilingMicroUsdV1, signalWorkspaceFeatureEnabledV1,
  SIGNAL_UNESTIMATED_CEILING_MICRO_USD_V1, enqueueMassLabelingExtensionV2 } from "@noisia/db";
import { pool } from "@/lib/db";
import { studyLabelingProviderAvailableV2, studyLabelingRequestSchemaV2 } from "@/lib/data-os/signal-study-labeling-request";
import { loadSignalWorkspaceContextForTopics, topicError } from "../topics/_lib";

function labelingView(status: Awaited<ReturnType<typeof loadMassLabelingProductStatusV2>>) {
  return { ...status, estimate_available: status.estimated_micro_usd != null,
    new_data: status.new_data && { ...status.new_data, estimate_available: status.new_data.estimated_micro_usd != null } };
}

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request, context: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await context.params;
  const loaded = await loadSignalWorkspaceContextForTopics(workspaceId);
  if ("response" in loaded) return loaded.response;
  if (previewRequested(request, (await context.params).workspaceId)) return Response.json({ error: "forbidden" }, { status: 403 });
  if (new URL(request.url).searchParams.has("view")) return Response.json({ error: "invalid_view" }, { status: 422 });
  if (!readsWholeListeningSetup(loaded.session.appUser)) return topicResponse({ error: "mass_labeling_forbidden" }, 403);
  if (new URL(request.url).search) return topicResponse({ error: "mass_labeling_request_invalid" }, 422);
  try {
    const [status, enabled] = await Promise.all([
      loadMassLabelingProductStatusV2({ database: pool, workspace_id: workspaceId, actor_user_id: loaded.session.appUser.id }),
      signalWorkspaceFeatureEnabledV1({ queryable: pool, workspace_id: workspaceId, feature: "mass_labeling" })
    ]);
    return topicResponse({ ...labelingView(status), enabled, provider_available: studyLabelingProviderAvailableV2() });
  } catch (error) { return topicError(error, "mass_labeling_status_unavailable"); }
}

export async function POST(request: Request, context: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await context.params;
  const loaded = await loadSignalWorkspaceContextForTopics(workspaceId);
  if ("response" in loaded) return loaded.response;
  if (previewRequested(request, (await context.params).workspaceId)) return Response.json({ error: "forbidden" }, { status: 403 });
  if (new URL(request.url).searchParams.has("view")) return Response.json({ error: "invalid_view" }, { status: 422 });
  if (!readsWholeListeningSetup(loaded.session.appUser)) return topicResponse({ error: "mass_labeling_forbidden" }, 403);
  try {
    const body = studyLabelingRequestSchemaV2.parse(await request.json());
    const access = { database: pool, workspace_id: workspaceId, actor_user_id: loaded.session.appUser.id };
    if (!await signalWorkspaceFeatureEnabledV1({ queryable: pool, workspace_id: workspaceId, feature: "mass_labeling" }))
      return topicResponse({ error: "mass_labeling_not_enabled" }, 409);
    if (body.action === "start") {
      if (!studyLabelingProviderAvailableV2()) return topicResponse({ error: "mass_labeling_provider_unavailable" }, 409);
      // The person saw the estimate and started it. The ceiling is the server's: three times the estimate. A start that
      // has no estimate to go by runs under a fixed ceiling with room, never under the least.
      const estimated = body.cap_micro_usd === undefined ? (await loadMassLabelingProductStatusV2(access)).estimated_micro_usd : null;
      const cap_micro_usd = body.cap_micro_usd ?? (estimated === null || estimated <= 0 ? SIGNAL_UNESTIMATED_CEILING_MICRO_USD_V1 : signalAutomaticCeilingMicroUsdV1(estimated));
      await enableMassLabelingProductV2({ ...access, cap_micro_usd });
      await requestMassLabelingProductV2({ ...access, map_id: body.map_id, idempotency_key: body.idempotency_key,
        cap_micro_usd, provider_available: studyLabelingProviderAvailableV2() });
    } else if (body.action === "add_load") {
      if (!studyLabelingProviderAvailableV2()) return topicResponse({ error: "mass_labeling_provider_unavailable" }, 409);
      // One step for the person: the map is extended with the load and what is new is sent to classify, under the
      // server's ceiling. The brand keeps being served from the map it had until that classification ends.
      // Extending the map of a real brand outlasts any web request, so this only leaves the request: a worker does it,
      // and the status says how it goes (`load_request`).
      await enqueueMassLabelingExtensionV2({ ...access, idempotency_key: body.idempotency_key });
    } else if (body.action === "continue") await continueMassLabelingV1({ ...access, run_id: body.run_id });
    else {
      // A run that reached its ceiling goes on under a new one: what it spent, plus the larger of three times what is
      // estimated to be left and the whole ceiling it started with.
      const run = (await loadMassLabelingProductStatusV2(access)).run;
      // A run paused by the budget of the day goes on as it is: only its own ceiling is raised.
      const cap_micro_usd = run?.id === body.run_id && run.paused_by === "ceiling" && run.spent_micro_usd !== null
        ? signalContinuedCeilingMicroUsdV1({ spent_micro_usd: run.spent_micro_usd, estimated_micro_usd: Number(run.estimated_micro_usd),
          remaining_micro_usd: run.remaining_micro_usd ?? 0 }) : undefined;
      if (cap_micro_usd !== undefined) await enableMassLabelingProductV2({ ...access, cap_micro_usd });
      await retryMassLabelingProductV2({ ...access, run_id: body.run_id, ...(cap_micro_usd === undefined ? {} : { cap_micro_usd }) });
    }
    return topicResponse(labelingView(await loadMassLabelingProductStatusV2(access)), 202);
  } catch (error) { return topicError(error, "mass_labeling_request_rejected"); }
}
