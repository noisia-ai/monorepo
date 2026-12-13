import type { BrandOnboardingSheetV1 } from "@noisia/db";

import { OnboardingActionError } from "@/lib/onboarding/conversation-service";
import { slugify } from "@/lib/slug";

/**
 * The request that creates the brand of a conversation, from its sheet.
 *
 * It is the request the creation form sends today, to the same service, which stays the one authority: it checks
 * every value again with its own schema, creates the organization, the brand and its workspace, and ties the
 * conversation to the brand in that same transaction.
 *
 * The conversation's id is the request's idempotency key, and so the id of the brand it creates: a conversation
 * creates one brand, and sending the request again creates nothing.
 */
export function onboardingBrandCreationRequest(conversation_id: string, sheet: BrandOnboardingSheetV1): Record<string, unknown> {
  const value = (key: string) => sheet[key]?.value ?? null;
  const text = (key: string) => { const found = value(key); return typeof found === "string" && found.trim() ? found.trim() : undefined; };
  const list = (key: string) => { const found = value(key); return Array.isArray(found) && found.length ? found : undefined; };
  const name = text("name");
  return {
    name,
    display_name: text("display_name") ?? name,
    // An organization that already exists is named by its id; otherwise it is created, or found, by its name.
    ...(text("organization_id") ? { organization_id: text("organization_id") } : { organization_name: text("organization_name") }),
    // A slug nobody wrote is the name's, as the form does it.
    slug: text("slug") ?? (name ? slugify(name) : undefined),
    countries: list("countries") ?? [],
    industry: text("industry"),
    // The brand keeps its subindustries as one text.
    industry_sub: list("industry_sub")?.join(", "),
    timezone: text("timezone"),
    description: text("description"),
    brand_seed_handles: list("brand_seed_handles") ?? [],
    competitors: list("competitors") ?? [],
    knowledge_notes: text("knowledge_notes"),
    status: text("status") ?? "active",
    ...(value("mfp_opt_in") === true ? { mfp_opt_in: true } : {}),
    ...(text("primary_brand_manager_user_id") ? { primary_brand_manager_user_id: text("primary_brand_manager_user_id") } : {}),
    preparation: { idempotency_key: conversation_id },
    onboarding_conversation_id: conversation_id
  };
}

/** How many slugs are tried for a brand whose slug nobody wrote: the name's, then the name's with -2, -3… */
export const ONBOARDING_SLUG_ATTEMPTS = 6;
const SLUG_MAX = 80;

/**
 * Asks for the brand of a conversation. Nobody is asked for a slug: it is made from the name, and when another brand
 * already has it the next one is tried (name-2, name-3…). The brand this conversation already made under a later slug
 * is found again the same way, so asking twice still creates one brand. A slug a person wrote is theirs: it is asked
 * for as written, and a clash is told to them. It can be changed afterwards in the brand's context.
 */
export async function createOnboardingBrand(conversation_id: string, sheet: BrandOnboardingSheetV1,
  send: (body: Record<string, unknown>) => Promise<{ status: number; body: unknown }>): Promise<{ brand_id: string; slug: string; name: string }> {
  const request = onboardingBrandCreationRequest(conversation_id, sheet);
  const written = typeof sheet.slug?.value === "string" && sheet.slug.value.trim() !== "";
  const base = typeof request.slug === "string" ? request.slug : "";
  for (let attempt = 1; ; attempt += 1) {
    const suffix = attempt === 1 ? "" : `-${attempt}`;
    const answer = await send(suffix ? { ...request, slug: `${base.slice(0, SLUG_MAX - suffix.length).replace(/-+$/u, "")}${suffix}` } : request);
    const code = answer.body && typeof answer.body === "object" ? (answer.body as { error?: unknown }).error : null;
    const taken = answer.status === 409 && (code === "duplicate_brand" || code === "idempotency_conflict");
    if (!taken || written || !base || attempt >= ONBOARDING_SLUG_ATTEMPTS) return onboardingBrandCreationOutcome(answer.status, answer.body);
  }
}

/**
 * What creating a brand answered, as the conversation takes it: the brand, or the refusal with the fields it is about.
 * The creation service answers a validation problem by the path of each field; those are the sheet's own keys.
 */
export function onboardingBrandCreationOutcome(status: number, body: unknown): { brand_id: string; slug: string; name: string } {
  const answer = body && typeof body === "object" ? body as { data?: Record<string, unknown>; error?: unknown; details?: { fields?: unknown } } : {};
  const brand = answer.data;
  if (status === 201 && brand && typeof brand.id === "string" && typeof brand.slug === "string" && typeof brand.name === "string")
    return { brand_id: brand.id, slug: brand.slug, name: brand.name };
  const fields = Array.isArray(answer.details?.fields) ? answer.details.fields.flatMap(field =>
    field && typeof field === "object" && typeof (field as { path?: unknown }).path === "string" ? [{ key: (field as { path: string }).path, issue: "invalid" as const }] : []) : [];
  throw new OnboardingActionError(typeof answer.error === "string" && status !== 201 ? `brand_${answer.error}` : "brand_creation_failed",
    status >= 400 && status < 500 ? status : 502, fields.length ? fields : undefined);
}
