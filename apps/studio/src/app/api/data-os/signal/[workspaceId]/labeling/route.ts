import { continueMassLabelingV1, enableMassLabelingProductV2, loadMassLabelingProductStatusV2, requestMassLabelingProductV2,
  retryMassLabelingProductV2, signalAutomaticCeilingMicroUsdV1, signalWorkspaceFeatureEnabledV1 } from "@noisia/db";
import { pool } from "@/lib/db";
import { studyLabelingProviderAvailableV2, studyLabelingRequestSchemaV2 } from "@/lib/data-os/signal-study-labeling-request";
import { loadSignalWorkspaceContextForTopics, topicError, topicResponse } from "../topics/_lib";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request, context: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await context.params;
  const loaded = await loadSignalWorkspaceContextForTopics(workspaceId);
  if ("response" in loaded) return loaded.response;
  if (new URL(request.url).search) return topicResponse({ error: "mass_labeling_request_invalid" }, 422);
  try {
    const [status, enabled] = await Promise.all([
      loadMassLabelingProductStatusV2({ database: pool, workspace_id: workspaceId, actor_user_id: loaded.session.appUser.id }),
      signalWorkspaceFeatureEnabledV1({ queryable: pool, workspace_id: workspaceId, feature: "mass_labeling" })
    ]);
    return topicResponse({ ...status, enabled, provider_available: studyLabelingProviderAvailableV2() });
  } catch (error) { return topicError(error, "mass_labeling_status_unavailable"); }
}

export async function POST(request: Request, context: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await context.params;
  const loaded = await loadSignalWorkspaceContextForTopics(workspaceId);
  if ("response" in loaded) return loaded.response;
  try {
    const body = studyLabelingRequestSchemaV2.parse(await request.json());
    const access = { database: pool, workspace_id: workspaceId, actor_user_id: loaded.session.appUser.id };
    if (!await signalWorkspaceFeatureEnabledV1({ queryable: pool, workspace_id: workspaceId, feature: "mass_labeling" }))
      return topicResponse({ error: "mass_labeling_not_enabled" }, 409);
    if (body.action === "start") {
      if (!studyLabelingProviderAvailableV2()) return topicResponse({ error: "mass_labeling_provider_unavailable" }, 409);
      // The person saw the estimate and started it. The ceiling is the server's: twice the estimate.
      const cap_micro_usd = body.cap_micro_usd ?? signalAutomaticCeilingMicroUsdV1((await loadMassLabelingProductStatusV2(access)).estimated_micro_usd ?? 0);
      await enableMassLabelingProductV2({ ...access, cap_micro_usd });
      await requestMassLabelingProductV2({ ...access, map_id: body.map_id, idempotency_key: body.idempotency_key,
        cap_micro_usd, provider_available: studyLabelingProviderAvailableV2() });
    } else if (body.action === "continue") await continueMassLabelingV1({ ...access, run_id: body.run_id });
    else {
      // A run that reached its ceiling goes on under a new one: what it spent, plus twice what is estimated to be left.
      const run = (await loadMassLabelingProductStatusV2(access)).run;
      const cap_micro_usd = run?.id === body.run_id && run.paused && run.spent_micro_usd !== null
        ? run.spent_micro_usd + signalAutomaticCeilingMicroUsdV1(run.remaining_micro_usd ?? 0) : undefined;
      if (cap_micro_usd !== undefined) await enableMassLabelingProductV2({ ...access, cap_micro_usd });
      await retryMassLabelingProductV2({ ...access, run_id: body.run_id, ...(cap_micro_usd === undefined ? {} : { cap_micro_usd }) });
    }
    return topicResponse(await loadMassLabelingProductStatusV2(access), 202);
  } catch (error) { return topicError(error, "mass_labeling_request_rejected"); }
}
