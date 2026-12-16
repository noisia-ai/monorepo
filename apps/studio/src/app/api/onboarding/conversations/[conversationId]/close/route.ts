import { closeBrandOnboardingConversationV1 } from "@noisia/db";

import { pool } from "@/lib/db";
import { onboardingActor, onboardingBody, onboardingResponse } from "@/lib/onboarding/onboarding-api";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Closes a conversation: `completed` when the person is done and its brand exists (the database refuses it
 * otherwise), `discarded` when they leave it. Either way nothing is removed: a brand already created stays, and the
 * conversation is kept as it was.
 */
export async function POST(request: Request, context: { params: Promise<{ conversationId: string }> }) {
  const access = await onboardingActor(context.params);
  if ("response" in access) return access.response;
  const outcome = (await onboardingBody(request)).outcome === "completed" ? "completed" : "discarded";
  return onboardingResponse(async () => {
    const result = await closeBrandOnboardingConversationV1({ database: pool, ...access.actor, conversation_id: access.conversationId!, outcome });
    await (await import("@/lib/onboarding/managed-onboarding")).cleanupSessions();
    return result;
  });
}
