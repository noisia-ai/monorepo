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
  const query = new URL(request.url).searchParams;
  const segment = segmentOf(query.get("segment")), attributes = signalListeningAttributesV1(query);
  if (!segment || !attributes || [...query.keys()].some(name => !["detail", "start", "end", "tz", "segment", "country", "focus"].includes(name))) return topicResponse({ error: "listening_request_invalid" }, 422);
  try {
    const detail = query.get("detail");
    if (detail !== null) {
      if (!/^(?:[tg][a-f0-9]{32}|loop|person|ungrouped)$/u.test(detail)) return topicResponse({ error: "listening_request_invalid" }, 422);
      return topicResponse(await readSignalTopicDetailStatsV1({ database: pool, workspace_id: workspaceId, actor_user_id: loaded.session.appUser.id, detail,
        period: { date_from: query.get("start"), date_to: query.get("end"), timezone: query.get("tz") ?? "UTC" }, segment, attributes }));
    }
    // Only the team reads the map's own quality marks; the reader's cut is made here, where who asks is known.
    return topicResponse(listeningMapForReaderV1(await readSignalDisplayMapV1({ team: readsConsumerSignalV1(loaded.session.appUser), database: pool, workspace_id: workspaceId, actor_user_id: loaded.session.appUser.id,
      period: { date_from: query.get("start"), date_to: query.get("end"), timezone: query.get("tz") ?? "UTC" }, segment, attributes }), readsConsumerSignalV1(loaded.session.appUser)));
  } catch (error) { return topicError(error, "listening_map_unavailable"); }
}
