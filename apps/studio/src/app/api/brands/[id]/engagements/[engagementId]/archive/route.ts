import { archiveBrandEngagementV1 } from "@noisia/db";

import { pool } from "@/lib/db";
import { engagementActor, engagementResponse } from "@/lib/engagements/engagement-api";

export const dynamic = "force-dynamic";

/** Takes the engagement off the working list. Nothing is deleted. */
export async function POST(_request: Request, context: { params: Promise<{ id: string; engagementId: string }> }) {
  const access = await engagementActor(context.params);
  if ("response" in access) return access.response;
  return engagementResponse(() => archiveBrandEngagementV1({ database: pool, ...access.actor, engagement_id: access.engagementId! }));
}
