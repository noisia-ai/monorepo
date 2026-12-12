import { readBrandOnboardingConversationV1 } from "@noisia/db";

import { pool } from "@/lib/db";
import { onboardingActor, onboardingResponse } from "@/lib/onboarding/onboarding-api";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * The conversation and its events after `?after=`. A page that was just opened reads from the start; a page that is
 * open asks for what is new. It reads; it writes nothing and spends nothing.
 */
export async function GET(request: Request, context: { params: Promise<{ conversationId: string }> }) {
  const access = await onboardingActor(context.params);
  if ("response" in access) return access.response;
  const after = new URL(request.url).searchParams.get("after");
  return onboardingResponse(() => readBrandOnboardingConversationV1({ database: pool, ...access.actor, conversation_id: access.conversationId!,
    after_seq: after === null ? 0 : /^\d{1,9}$/u.test(after) ? Number(after) : -1 }));
}
