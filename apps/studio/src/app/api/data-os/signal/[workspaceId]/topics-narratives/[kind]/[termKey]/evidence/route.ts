import { signalReaderResponse, validReaderView } from "@/lib/data-os/signal-reader-payload";
import { loadSignalWorkspaceModuleContext } from "@/app/api/data-os/_lib/load";
import { loadSignalWorkspaceContextForTopics, topicError, topicResponse } from "../../../../topics/_lib";
import { loadNativeSignalTopicEvidenceV1 } from "@/lib/data-os/signal-workspace-topics-native";
import {
  parseSignalApiFilterV1,
  signalBackendErrorResponse,
  signalJsonResponse
} from "@/lib/data-os/signal-workspace-serving";
import {
  loadSignalTaxonomyEvidenceV1,
  signalTaxonomyEvidenceServingTokensV1,
  signalTaxonomyKindV1
} from "@/lib/data-os/signal-topics-narratives-serving";
import {
  resolveSignalClientEvidenceServingScopeV1
} from "@/lib/data-os/signal-module-serving-scope";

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
    if (!validReaderView(request, "topics-narratives/[kind]/[termKey]/evidence")) return Response.json({ error: "invalid_view" }, { status: 422 });
    try { return signalReaderResponse(request, scoped, "GET topics-narratives/[kind]/[termKey]/evidence?view=all_conversations", await loadNativeSignalTopicEvidenceV1({ workspace_id: workspaceId, actor_user_id: scoped.session.appUser.id,
      timezone: scoped.workspace.timezone }, termKey, params, kind)); }
    catch (error) { return topicError(error, "workspace_topic_evidence_unavailable"); }
  }
  const loaded = await loadSignalWorkspaceModuleContext(workspaceId, "topics-narratives", request);
  if ("response" in loaded) return loaded.response;
  try {
    const searchParams = new URL(request.url).searchParams;
    const filter = parseSignalApiFilterV1(
      searchParams,
      loaded.workspace.timezone
    );
    const governed = loaded.servingScope.rollout_mode === "governed";
    const servingScope = governed
      ? await loaded.finalizeServingScope(filter)
      : null;
    const evidence = governed
      ? await resolveSignalClientEvidenceServingScopeV1({
          workspace: loaded.workspace,
          filter,
          viewKey: loaded.servingScope.view_key,
          allowOperationalBrandBridge:
            loaded.servingScope.visible_source === "operational-brand-bridge"
        })
      : null;
    const evidenceServingScope = evidence?.servingScope ?? null;
    const taxonomyKind = signalTaxonomyKindV1(kind);
    const payload = await loadSignalTaxonomyEvidenceV1({
      workspace: loaded.workspace,
      readScope: loaded.readScope,
      ...(governed
        ? {
            evidenceReadScope: evidence?.readScope ?? null,
            evidenceServingScope
          }
        : {}),
      ...(servingScope ? { servingScope } : {}),
      filter,
      kind: taxonomyKind,
      termKey,
      cursor: searchParams.get("cursor"),
      limit: Number(searchParams.get("limit") ?? "50"),
      isInternalUser: loaded.isInternalUser
    });
    const servingTokens = servingScope
      ? signalTaxonomyEvidenceServingTokensV1({
          servingScope,
          evidenceServingScope,
          filter,
          kind: taxonomyKind,
          termKey
        })
      : null;
    const response = signalJsonResponse(request, servingScope
      ? {
          ...payload,
          serving_scope: servingScope,
          evidence_serving_scope: evidenceServingScope
        }
      : payload, { contract: "GET topics-narratives/[kind]/[termKey]/evidence",
      team: loaded.isInternalUser,
      etagSeed: `${servingTokens?.etag_seed ?? "legacy"}:${JSON.stringify([
        payload.filters_hash,
        payload.page.next_cursor,
        payload.records.map((record) => record.mention_id),
        payload.evidence_access ?? null
      ])}`,
      state: "partial"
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
