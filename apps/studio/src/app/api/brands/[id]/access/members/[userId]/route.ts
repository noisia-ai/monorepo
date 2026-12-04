import { revokeBrandClientAccessV1 } from "@noisia/db";

import { pool } from "@/lib/db";
import { engagementActor, engagementResponse } from "@/lib/engagements/engagement-api";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Takes the brand back from a client person. Their next request no longer finds it. */
export async function DELETE(_request: Request, context: { params: Promise<{ id: string; userId: string }> }) {
  const access = await engagementActor(context.params);
  if ("response" in access) return access.response;
  const { userId } = await context.params;
  return engagementResponse(() => revokeBrandClientAccessV1({ database: pool, ...access.actor, user_id: userId }));
}
