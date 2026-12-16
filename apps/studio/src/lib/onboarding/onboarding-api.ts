import { featureEnabled } from "@/lib/business-features";
import { appendBrandOnboardingEventsV1, BrandOnboardingError, existingOnboardingBrandSlugV1, readBrandOnboardingConversationV1 } from "@noisia/db";

import { forbidden, unauthorized } from "@/lib/api/responses";
import { getAuthenticatedAppUser } from "@/lib/auth/session";
import { pool } from "@/lib/db";
import { APP_NEW_BRAND_PATH, appSessionAudience } from "@/lib/navigation/app-navigation";
import { createBrandForActorV1, organizationSlug } from "@/lib/data-os/brand-creation-service";
import { createOnboardingBrand } from "@/lib/onboarding/brand-payload";
import { OnboardingActionError, type OnboardingDeps } from "@/lib/onboarding/conversation-service";

export async function agentEnabled(owner:string,conversation?:string) {
  if(process.env.NOISIA_AGENT_ENABLED!=="true" || process.env.NOISIA_AGENT_TOOLS_ENABLED!=="true")return false;
  const org=conversation ? (await (await import("@noisia/db")).onboardingAgentScope(pool,{owner,conversation})).org : null;
  return featureEnabled("onboarding",org);
}

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu;

/** The conversation is built behind a switch: off, its routes answer as if they were not there. */
export function isConversationalOnboardingEnabled(env: Record<string, string | undefined> = process.env) {
  return env.NOISIA_CONVERSATIONAL_ONBOARDING === "true";
}

const notFound = () => Response.json({ error: "not_found" }, { status: 404 });

/**
 * Who is calling a route of an onboarding conversation. A conversation starts before its brand exists, so there is no
 * brand to check here: only the Noisia team gets through, and the database decides whose conversation it is.
 */
export async function onboardingActor(params?: Promise<{ conversationId: string }>) {
  if (!isConversationalOnboardingEnabled()) return { response: notFound() } as const;
  const session = await getAuthenticatedAppUser();
  if (!session) return { response: unauthorized(APP_NEW_BRAND_PATH) } as const;
  if (appSessionAudience(session.appUser) !== "team") return { response: forbidden() } as const;
  const conversationId = params ? (await params).conversationId : undefined;
  if (conversationId !== undefined && !UUID.test(conversationId)) return { response: notFound() } as const;
  return { actor: { actor_user_id: session.appUser.id }, appUser: session.appUser, conversationId: conversationId?.toLowerCase() } as const;
}

class ExistingOnboardingBrand extends Error {
  constructor(readonly slug: string) { super("brand_already_exists"); }
}

type AppUser = Parameters<typeof createBrandForActorV1>[1];

/** The database and the creation of a brand, as the conversation's service asks for them. */
export const onboardingDeps = (appUser: AppUser,managed=false): OnboardingDeps => ({
  continueBudget: managed ? async (args,deps,step) =>
    (await import("./managed-onboarding")).respond(args,deps,"Continue the paused task.",false,step) : undefined,
  resume: managed ? async (args, deps, text) => (await import("./managed-onboarding")).respond(args, deps, text, true) : undefined,
  respond: managed ? async (args, deps, text) => (await import("./managed-onboarding")).respond(args, deps, text) : undefined,
  read: (args) => readBrandOnboardingConversationV1({ database: pool, ...args }),
  append: (args) => appendBrandOnboardingEventsV1({ database: pool, ...args }),
  // The one service that creates every brand, asked as the creation form asks it: it authorizes this person again,
  // checks every value with its own schema and ties the conversation to the brand in its transaction.
  createBrand: (args) => createOnboardingBrand(args.conversation_id, args.sheet, async (body) => {
    const response = await createBrandForActorV1(new Request("http://studio.internal/api/brands", { method: "POST",
      headers: { "content-type": "application/json", "Idempotency-Key": args.conversation_id }, body: JSON.stringify(body) }), appUser);
    const result = await response.json().catch(() => null);
    if (response.status === 409 && result?.error === "duplicate_brand" && typeof body.slug === "string") {
      // The failed transaction has rolled back, including any organization upsert.
      const existing = await existingOnboardingBrandSlugV1(pool, {
        actor_user_id: appUser.id, conversation_id: args.conversation_id, slug: body.slug,
        organization_id: typeof body.organization_id === "string" ? body.organization_id : null,
        organization_slug: typeof body.organization_name === "string" ? organizationSlug(body.organization_name) : null
      });
      if (existing) throw new ExistingOnboardingBrand(existing);
    }
    return { status: response.status, body: result };
  })
});

/** Runs the work and answers as JSON; a refusal of the conversation or of what a person sent comes back as its response. */
export async function onboardingResponse<T>(work: () => Promise<T>, status = 200) {
  try {
    return Response.json({ data: await work() }, { status, headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    if (error instanceof ExistingOnboardingBrand) return Response.json(
      { error: "brand_already_exists", existing_slug: error.slug }, { status: 409, headers: { "Cache-Control": "private, no-store" } });
    if (error instanceof OnboardingActionError) return Response.json({ error: error.code, ...(error.issues ? { details: { fields: error.issues } } : {}) }, { status: error.status });
    if (error instanceof BrandOnboardingError) return Response.json({ error: error.code }, { status: error.status });
    throw error;
  }
}

/** The key a request names itself with, so that sending it twice writes it once. */
export function onboardingIdempotencyKey(request: Request) {
  const key = request.headers.get("Idempotency-Key")?.trim() ?? "";
  return /^[A-Za-z0-9._:-]{8,160}$/u.test(key) ? key : null;
}

export async function onboardingBody(request: Request): Promise<Record<string, unknown>> {
  const body = await request.json().catch(() => null);
  return body && typeof body === "object" && !Array.isArray(body) ? body as Record<string, unknown> : {};
}
