import { closeBrandOnboardingConversationV1 } from "@noisia/db";

import { pool } from "@/lib/db";
import { onboardingActor, onboardingResponse } from "@/lib/onboarding/onboarding-api";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Leaves a conversation. It removes nothing: a brand already created stays, and the conversation is kept as it was.
 * A conversation that ends with its brand is closed by the journey itself, not from here.
 */
export async function POST(_request: Request, context: { params: Promise<{ conversationId: string }> }) {
  const access = await onboardingActor(context.params);
  if ("response" in access) return access.response;
  return onboardingResponse(() => closeBrandOnboardingConversationV1({ database: pool, ...access.actor, conversation_id: access.conversationId!, outcome: "discarded" }));
}
