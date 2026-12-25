import { clientFields } from "@/lib/data-os/client-reader";
import { signalReaderResponse } from "@/lib/data-os/signal-reader-payload";
import { offerExport } from "@noisia/db/conversation-exports";
import { previewRequested } from "@/lib/navigation/listening-preview";
import { readTopicsDashboard } from "@noisia/db/signal-topics-dashboard";
import { readSignalDisplayMapV1, readSignalTopicDetailStatsV1, listeningMapForReaderV1 } from "@noisia/db/signal-listening-display";
import { isSignalListeningEnabled, signalListeningAttributesV1 } from "@/lib/data-os/signal-listening-api";
import { readsConsumerSignalV1 } from "@/lib/data-os/signal-consumer-signal-reader";
import { pool } from "@/lib/db";
import { loadSignalWorkspaceContextForTopics, topicError, topicResponse } from "../../topics/_lib";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const SEGMENTS = ["all", "conversation", "advertising", "hashtags"] as const;
const segmentOf = (value: string | null) => SEGMENTS.find(item => item === (value ?? "all"));

/** The topic map of the last finished discovery cycle: themes, topics and volumes. */
export async function GET(request: Request, context: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await context.params;
  if (!isSignalListeningEnabled()) return topicResponse({ error: "listening_not_enabled" }, 404);
  const loaded = await loadSignalWorkspaceContextForTopics(workspaceId);
  if ("response" in loaded) return loaded.response;
  if (new URL(request.url).searchParams.has("view")) return Response.json({ error: "invalid_view" }, { status: 422 });
  const query = new URL(request.url).searchParams;
  if (query.get("dashboard") === "1") {
    const allowed = ["dashboard","auto","preview","desde","hasta","comparar","inicioRef","finRef","red","pais","idioma","autor","paso","detail","offset","sort"];
    const detail = query.get("detail"), preview=query.get("preview"), sort = query.get("sort") ?? "recent";
    if ([...query.keys()].some(k=>!allowed.includes(k)) || detail !== null && !/^t[a-f0-9]{32}$/u.test(detail)
        || query.has("auto") && (query.get("auto")!=="1" || detail !== null)
        || preview !== null && (detail !== null || !/^(?:first|[tg][a-f0-9]{32}|loop|person|ungrouped)$/u.test(preview))
        || sort !== "engagement" && sort !== "recent") return topicResponse({error:"listening_request_invalid"},422);
    try {
      const dashboard = await readTopicsDashboard({
        readOnly:previewRequested(request, workspaceId),
        database:pool,workspace_id:workspaceId,actor_user_id:loaded.session.appUser.id,timezone:loaded.workspace.timezone,
        endAtLast: !query.has("auto") ? undefined : query.get("comparar")==="year" ? "year"
          : query.get("comparar")==="custom" || query.get("comparar")==="none" ? "fixed" : "previous",
        range:{from:query.get("desde")??"",to:query.get("hasta")??""},
        compare:query.get("comparar")==="none"?null:{from:query.get("inicioRef")??"",to:query.get("finRef")??""},
        networks:query.getAll("red"),countries:query.getAll("pais"),language:query.get("idioma")??"",author:query.get("autor")??"",
        passing:query.get("paso")==="1",sort,preview:preview??undefined,detail:detail??undefined,offset:Number(query.get("offset")??0)
      });
      return signalReaderResponse(request, loaded, "GET listening/map?dashboard=1", {...dashboard, can_export:!previewRequested(request, workspaceId) &&
        await offerExport(pool,{workspace_id:workspaceId,actor_id:loaded.session.appUser.id})});
    } catch (error) {
      const status=error instanceof Error && "status" in error ? Number(error.status) : 500;
      return topicResponse({error:"listening_map_unavailable"},[403,404,422,503].includes(status)?status:500);
    }
  }
  const segment = segmentOf(query.get("segment")), attributes = signalListeningAttributesV1(query);
  if (!segment || !attributes || [...query.keys()].some(name => !["detail", "start", "end", "tz", "segment", "country", "focus"].includes(name))) return topicResponse({ error: "listening_request_invalid" }, 422);
  try {
    const detail = query.get("detail");
    if (detail !== null) {
      if (!/^(?:[tg][a-f0-9]{32}|loop|person|ungrouped)$/u.test(detail)) return topicResponse({ error: "listening_request_invalid" }, 422);
      const stats = await readSignalTopicDetailStatsV1({ database: pool, workspace_id: workspaceId, actor_user_id: loaded.session.appUser.id, detail,
        period: { date_from: query.get("start"), date_to: query.get("end"), timezone: query.get("tz") ?? "UTC" }, segment, attributes });
      // This share uses assigned roots, not the collected conversation of the cut.
      return topicResponse(clientFields("GET listening/map?detail", readsConsumerSignalV1(loaded.session.appUser, request, workspaceId)
        ? stats : { total: stats.total, daily: stats.daily, platforms: stats.platforms, shareOfMap: null }, readsConsumerSignalV1(loaded.session.appUser, request, workspaceId)));
    }
    // Only the team reads the map's own quality marks; the reader's cut is made here, where who asks is known.
    return topicResponse(clientFields("GET listening/map", listeningMapForReaderV1(await readSignalDisplayMapV1({ team: readsConsumerSignalV1(loaded.session.appUser, request, workspaceId), database: pool, workspace_id: workspaceId, actor_user_id: loaded.session.appUser.id,
      period: { date_from: query.get("start"), date_to: query.get("end"), timezone: query.get("tz") ?? "UTC" }, segment, attributes }), readsConsumerSignalV1(loaded.session.appUser, request, workspaceId)), readsConsumerSignalV1(loaded.session.appUser, request, workspaceId)));
  } catch (error) { return topicError(error, "listening_map_unavailable"); }
}
