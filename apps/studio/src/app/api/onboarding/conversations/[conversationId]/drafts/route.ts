import { saveBrandOnboardingFormDraftV1 } from "@noisia/db";

import { pool } from "@/lib/db";
import { onboardingActor, onboardingBody, onboardingResponse } from "@/lib/onboarding/onboarding-api";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Keeps what a person has typed into a form that was not sent yet, so that closing the page loses nothing. It is kept
 * as typed, unchecked: it is checked when the form is sent. `values: null` forgets it.
 */
export async function PUT(request: Request, context: { params: Promise<{ conversationId: string }> }) {
  const access = await onboardingActor(context.params);
  if ("response" in access) return access.response;
  const body = await onboardingBody(request);
  const values = body.values === null ? null : typeof body.values === "object" && !Array.isArray(body.values) ? body.values as Record<string, unknown> : undefined;
  if (typeof body.form_id !== "string" || values === undefined) return Response.json({ error: "onboarding_form_draft_invalid" }, { status: 422 });
  return onboardingResponse(async () => {
    const saved = await saveBrandOnboardingFormDraftV1({ database: pool, ...access.actor, conversation_id: access.conversationId!, form_id: body.form_id as string, values });
    return { form_drafts: saved.form_drafts, updated_at: saved.updated_at };
  });
}
