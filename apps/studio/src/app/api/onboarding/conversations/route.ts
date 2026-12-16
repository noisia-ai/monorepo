import { listOpenBrandOnboardingConversationsV1, openBrandOnboardingConversationV1 } from "@noisia/db";
import { after } from "next/server";
import { getLocale } from "next-intl/server";

import { pool } from "@/lib/db";
import { runOnboardingScript } from "@/lib/onboarding/conversation-service";
import { agentEnabled, onboardingActor, onboardingDeps, onboardingResponse } from "@/lib/onboarding/onboarding-api";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** The conversations this person left open, to go back to one. */
export async function GET() {
  const access = await onboardingActor();
  if ("response" in access) return access.response;
  after(async () => {
    await (await import("@/lib/onboarding/managed-onboarding")).cleanupSessions();
  });
  return onboardingResponse(() => listOpenBrandOnboardingConversationsV1({ database: pool, ...access.actor }));
}

/** Opens a conversation, in the language of the page, and lets the script ask for its first card. */
export async function POST() {
  const access = await onboardingActor();
  if ("response" in access) return access.response;
  return onboardingResponse(async () => {
    const opened = await openBrandOnboardingConversationV1({ database: pool, ...access.actor, locale: await getLocale() });
    if (await agentEnabled(access.appUser.id)) return { conversation: opened, events: [] };
    const scripted = await runOnboardingScript({ ...access.actor, conversation_id: opened.id, idempotency_key: `open:${opened.id}` }, onboardingDeps(access.appUser));
    return { conversation: scripted?.conversation ?? opened, events: scripted?.events ?? [] };
  }, 201);
}
