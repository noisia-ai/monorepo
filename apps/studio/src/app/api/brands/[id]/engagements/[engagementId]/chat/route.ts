import { briefChat } from "@noisia/db/brief-chat";
import { pool } from "@/lib/db";
import { briefActor } from "@/lib/engagements/brief-access";
import { engagementResponse } from "@/lib/engagements/engagement-api";
export const dynamic = "force-dynamic";
type Context = { params: Promise<{ id: string; engagementId: string }> };
export async function GET(request: Request, context: Context) {
  const access = await briefActor(context.params, request);
  if ("response" in access) return access.response;
  return engagementResponse(async () => {
    const store = briefChat(pool, { ...access.actor, engagement_id: access.engagementId! });
    const { messages } = await store.read();
    return { messages };
  }, 200, access.team ? undefined : "GET brands/[id]/engagements/[engagementId]/chat");
}

import { runBriefChat } from "@/lib/engagements/brief-chat";
import { jsonBody } from "@/lib/engagements/engagement-api";
import { BrandEngagementError } from "@noisia/db";
export async function POST(request: Request, context: Context) {
  const access = await briefActor(context.params, request);
  if ("response" in access) return access.response;
  if (
    !request.headers.get("content-type")?.startsWith("application/json") ||
    request.headers.get("sec-fetch-site") === "cross-site"
  )
    return Response.json({ error: "forbidden" }, { status: 403 });
  const body = await jsonBody(request);
  return engagementResponse(async () => {
    try {
      return await runBriefChat(pool, { ...access.actor, engagement_id: access.engagementId! }, body);
    } catch (error) {
      if (error instanceof BrandEngagementError) throw error;
      throw new BrandEngagementError("brief_unavailable", 503);
    }
  }, 200, access.team ? undefined : "POST brands/[id]/engagements/[engagementId]/chat");
}
