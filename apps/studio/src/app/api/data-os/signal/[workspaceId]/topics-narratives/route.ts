import { signalReaderResponse, validReaderView } from "@/lib/data-os/signal-reader-payload";
import { clientTaxonomy } from "@/lib/data-os/legacy-listening-reader";
import { allowImportedSignalFallbackV1 } from "@/lib/data-os/signal-imported-serving";
import { loadSignalWorkspaceModuleContext } from "@/app/api/data-os/_lib/load";
import { loadSignalWorkspaceContextForTopics, topicError } from "../topics/_lib";
import { loadNativeSignalTopicsV1, nativeTopicsViewV1 } from "@/lib/data-os/signal-workspace-topics-native";
import { overviewForReaderV1, readsConsumerSignalV1 } from "@/lib/data-os/signal-consumer-signal-reader";
import {
  signalServingScopeIdentityHashV1,
  signalTopicsNarrativesOverviewContentHashV1
} from "@noisia/query-engine";
import { after } from "next/server";
import {
  parseSignalApiFilterV1,
  signalBackendErrorResponse,
  signalJsonResponse
} from "@/lib/data-os/signal-workspace-serving";
import {
  loadSignalTopicsNarrativesOverviewV1,
  signalTaxonomyComparisonRangeV1
} from "@/lib/data-os/signal-topics-narratives-serving";
import { scheduleSignalTopicsNarrativesShadowV1 } from "@/lib/data-os/signal-operational-module-shadow";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ workspaceId: string }> }
) {
  const routeStarted = performance.now();
  const { workspaceId } = await context.params;
  const params = new URL(request.url).searchParams;
  if (nativeTopicsViewV1(params)) {
    const scoped = await loadSignalWorkspaceContextForTopics(workspaceId);
    if ("response" in scoped) return scoped.response;
    if (!validReaderView(request, "topics-narratives")) return Response.json({ error: "invalid_view" }, { status: 422 });
    try {
      const native = await loadNativeSignalTopicsV1({ workspace_id: workspaceId, actor_user_id: scoped.session.appUser.id,
        timezone: scoped.workspace.timezone, imported_fallback: allowImportedSignalFallbackV1(scoped.workspace) }, params);
      if (native) return signalReaderResponse(request, scoped, "GET topics-narratives?view=all_conversations", overviewForReaderV1(native, readsConsumerSignalV1(scoped.session.appUser, request, workspaceId)));
    } catch (error) { return topicError(error, "workspace_topics_unavailable"); }
  }
  const loaded = await loadSignalWorkspaceModuleContext(workspaceId, "topics-narratives", request);
  if ("response" in loaded) return loaded.response;
  try {
    const searchParams = new URL(request.url).searchParams;
    const filter = parseSignalApiFilterV1(
      searchParams,
      loaded.workspace.timezone
    );
    const servingScope = loaded.servingScope.rollout_mode === "governed"
      ? await loaded.finalizeServingScope(filter)
      : null;
    const comparisonRange = signalTaxonomyComparisonRangeV1(searchParams);
    const team = loaded.isInternalUser && readsConsumerSignalV1(loaded.session.appUser, request, workspaceId);
    const raw = await loadSignalTopicsNarrativesOverviewV1({
      workspace: loaded.workspace,
      readScope: loaded.readScope,
      filter,
      comparisonRange,
      isInternalUser: team
    });
    const payload = team ? raw : clientTaxonomy(raw);
    const shadow = await scheduleSignalTopicsNarrativesShadowV1({
      workspace: loaded.workspace,
      readScope: loaded.readScope,
      servingScope: loaded.servingScope,
      filter,
      requester: loaded.session.appUser,
      comparisonRange
    }, after);
    const response = signalJsonResponse(request, servingScope
      ? { ...payload, serving_scope: servingScope }
      : payload, { contract: "GET topics-narratives",
      team,
      etagSeed: `${servingScope ? signalServingScopeIdentityHashV1(servingScope) : "legacy"}:${signalTopicsNarrativesOverviewContentHashV1(payload)}`,
      state: payload.state
    });
    response.headers.set(
      "Server-Timing",
      `signal-visible;dur=${Math.round(performance.now() - routeStarted)}, `
        + `signal-shadow-outbox;dur=${shadow.outbox_duration_ms}`
        + (shadow.persistence_state === "failed" ? ';desc="persistence_failed"' : "")
    );
    return response;
  } catch (error) {
    return signalBackendErrorResponse(error);
  }
}
