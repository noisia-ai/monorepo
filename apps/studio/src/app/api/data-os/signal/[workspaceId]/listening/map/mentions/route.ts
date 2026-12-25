import { signalReaderResponse } from "@/lib/data-os/signal-reader-payload";
import { readSignalDisplayMentionsV1 } from "@noisia/db/signal-listening-display";
import { isSignalListeningEnabled, signalListeningAttributesV1 } from "@/lib/data-os/signal-listening-api";
import { readsConsumerSignalV1 } from "@/lib/data-os/signal-consumer-signal-reader";
import { pool } from "@/lib/db";
import { loadSignalWorkspaceContextForTopics, topicError, topicResponse } from "../../../topics/_lib";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const SEGMENTS = ["all", "conversation", "advertising", "hashtags"] as const;
const segmentOf = (value: string | null) => SEGMENTS.find(item => item === (value ?? "all"));

/** Some mentions of one topic of the reviewed map, so a person can read and correct them. */
export async function GET(request: Request, context: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await context.params;
  if (!isSignalListeningEnabled()) return topicResponse({ error: "listening_not_enabled" }, 404);
  const loaded = await loadSignalWorkspaceContextForTopics(workspaceId);
  if ("response" in loaded) return loaded.response;
  if (new URL(request.url).searchParams.has("view")) return Response.json({ error: "invalid_view" }, { status: 422 });
  const query = new URL(request.url).searchParams, topic = query.get("topic"), level = query.get("level") ?? "confirmed", segment = segmentOf(query.get("segment"));
  const attributes = signalListeningAttributesV1(query);
  // The mentions a topic does not confirm are the team's working notes.
  if (level === "probable" && !readsConsumerSignalV1(loaded.session.appUser, request, workspaceId)) return topicResponse({ error: "listening_mentions_unavailable" }, 404);
  if (!topic || !/^t[a-f0-9]{32}$/u.test(topic) || !segment || !attributes || (level !== "confirmed" && level !== "probable") || [...query.keys()].some(name => !["offset", "topic", "level", "start", "end", "tz", "segment", "country", "focus"].includes(name))) {
    return topicResponse({ error: "listening_request_invalid" }, 422);
  }
  try {
    const { mentions, total, name } = await readSignalDisplayMentionsV1({ offset: Number(query.get("offset") ?? 0), database: pool, workspace_id: workspaceId, actor_user_id: loaded.session.appUser.id, topic_key: topic, level,
      period: { date_from: query.get("start"), date_to: query.get("end"), timezone: query.get("tz") ?? "UTC" }, segment, attributes });
    return signalReaderResponse(request, loaded, "GET listening/map/mentions", { mentions, total, name });
  } catch (error) { return topicError(error, "listening_mentions_unavailable"); }
}
