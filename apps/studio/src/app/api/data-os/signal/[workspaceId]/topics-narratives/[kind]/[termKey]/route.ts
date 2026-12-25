import { signalReaderResponse, validReaderView } from "@/lib/data-os/signal-reader-payload";
import { clientTerm } from "@/lib/data-os/legacy-listening-reader";
import { loadSignalWorkspaceContextForTopics, topicError, topicResponse } from "../../../topics/_lib";
import { readsConsumerSignalV1, topicDetailForReaderV1 } from "@/lib/data-os/signal-consumer-signal-reader";
import { loadNativeSignalTopicDetailV1 } from "@/lib/data-os/signal-workspace-topics-native";
import { loadSignalWorkspaceModuleContext } from "@/app/api/data-os/_lib/load";
import { signalModuleServingEtagSeedV1 } from "@/lib/data-os/signal-module-serving-scope";
import {
  parseSignalApiFilterV1,
  signalBackendErrorResponse,
  signalJsonResponse
} from "@/lib/data-os/signal-workspace-serving";
import {
  loadSignalTaxonomyTermDetailV1,
  signalTaxonomyComparisonRangeV1,
  signalTaxonomyKindV1
} from "@/lib/data-os/signal-topics-narratives-serving";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: {
    params: Promise<{
      workspaceId: string;
      kind: string;
      termKey: string;
    }>;
  }
) {
  const routeStarted = performance.now();
  const { workspaceId, kind, termKey } = await context.params;
  const params = new URL(request.url).searchParams;
  if (params.get("view") === "all_conversations") {
    if (kind !== "topic" && kind !== "narrative") return topicResponse({ error: "workspace_topic_not_found" }, 404);
    const scoped = await loadSignalWorkspaceContextForTopics(workspaceId);
    if ("response" in scoped) return scoped.response;
    if (!validReaderView(request, "topics-narratives/[kind]/[termKey]")) return Response.json({ error: "invalid_view" }, { status: 422 });
    try {
      const detail = await loadNativeSignalTopicDetailV1({ workspace_id: workspaceId,
      actor_user_id: scoped.session.appUser.id, timezone: scoped.workspace.timezone }, termKey, params, kind);
      return signalReaderResponse(request, scoped, "GET topics-narratives/[kind]/[termKey]?view=all_conversations", topicDetailForReaderV1(detail, readsConsumerSignalV1(scoped.session.appUser, request, workspaceId)));
    }
    catch (error) { return topicError(error, "workspace_topic_detail_unavailable"); }
  }
  const loaded = await loadSignalWorkspaceModuleContext(workspaceId, "topics-narratives", request);
  if ("response" in loaded) return loaded.response;
  try {
    const searchParams = new URL(request.url).searchParams;
    const filter = parseSignalApiFilterV1(
      searchParams,
      loaded.workspace.timezone
    );
    const team = loaded.isInternalUser && readsConsumerSignalV1(loaded.session.appUser, request, workspaceId);
    const raw = await loadSignalTaxonomyTermDetailV1({
      workspace: loaded.workspace,
      readScope: loaded.readScope,
      filter,
      comparisonRange: signalTaxonomyComparisonRangeV1(searchParams),
      kind: signalTaxonomyKindV1(kind),
      termKey,
      isInternalUser: team
    });
    const payload = team ? raw : clientTerm(raw);
    const servingScope = loaded.servingScope.rollout_mode === "governed"
      ? await loaded.finalizeServingScope(filter)
      : null;
    const etagSeed = JSON.stringify([
        payload.filters_hash,
        payload.term.mention_count,
        payload.term.comparison_mention_count,
        payload.series
      ]);
    const response = signalJsonResponse(request, servingScope
      ? { ...payload, serving_scope: servingScope }
      : payload, { contract: "GET topics-narratives/[kind]/[termKey]",
      team,
      etagSeed: signalModuleServingEtagSeedV1(etagSeed, servingScope),
      state: payload.state
    });
    response.headers.set(
      "Server-Timing",
      `signal-visible;dur=${Math.round(performance.now() - routeStarted)}`
    );
    return response;
  } catch (error) {
    return signalBackendErrorResponse(error);
  }
}
