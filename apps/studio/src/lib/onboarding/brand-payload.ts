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
    countries: list("countries"),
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
