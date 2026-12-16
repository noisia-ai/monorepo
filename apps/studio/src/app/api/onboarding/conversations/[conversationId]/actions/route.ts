import { sendOnboardingPersonAction } from "@/lib/onboarding/conversation-service";
import { agentEnabled, onboardingActor, onboardingBody, onboardingDeps, onboardingIdempotencyKey, onboardingResponse } from "@/lib/onboarding/onboarding-api";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * What a person does in the conversation: a message, a form, or a correction on the sheet. The body is only ever the
 * person's own action; what the script or the agent answers is written by the server.
 */
export async function POST(request: Request, context: { params: Promise<{ conversationId: string }> }) {
  const access = await onboardingActor(context.params);
  if ("response" in access) return access.response;
  const idempotency_key = onboardingIdempotencyKey(request);
  if (!idempotency_key) return Response.json({ error: "onboarding_idempotency_key_invalid" }, { status: 422 });
  const action = await onboardingBody(request);
  return onboardingResponse(async () => sendOnboardingPersonAction({ ...access.actor, conversation_id: access.conversationId!, idempotency_key, action }, onboardingDeps(access.appUser,await agentEnabled(access.appUser.id,access.conversationId))));
}
