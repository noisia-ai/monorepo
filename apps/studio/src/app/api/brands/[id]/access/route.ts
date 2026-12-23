import { inviteBrandClientV1 } from "@noisia/db";

import { pool } from "@/lib/db";
import { renderInvitationEmail, sendEmail } from "@/lib/email";
import { engagementActor, engagementValue, jsonBody } from "@/lib/engagements/engagement-api";
import { displayRole } from "@/lib/auth/roles";
import { brandEntryPath } from "@/lib/access/brand-entry";
import { canonicalAppUrl } from "@/lib/auth/redirects";
import { loadAppBrandSlugById } from "@/lib/data/app-brand";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Gives a client email access to the brand. The database decides who may ask
 * and what happens: an invitation for someone without an account, the brand at
 * once for someone who has one. An email goes out only for an invitation, and
 * the answer says whether it was sent, so the screen never claims a delivery
 * that did not happen.
 */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const access = await engagementActor(context.params);
  if ("response" in access) return access.response;
  const body = await jsonBody(request);
  const result = await engagementValue(() => inviteBrandClientV1({ database: pool, ...access.actor, email: body.email, role: body.role }));
  if ("response" in result) return result.response;

  let email_sent = false;
  const email_configured = Boolean(process.env.RESEND_API_KEY?.trim());
  if (result.value.outcome === "invited") {
    // Keep the saved invitation usable even if delivery is unavailable. Never
    // build an emailed authentication link from request or forwarded headers.
    const slug = email_configured && await loadAppBrandSlugById(access.actor.brand_id, access.actor.actor_user_id).catch(() => null);
    const loginUrl = slug && canonicalAppUrl(brandEntryPath(slug, "invited"));
    if (loginUrl && loginUrl.startsWith("https://")) {
      const appName = process.env.NEXT_PUBLIC_APP_NAME ?? "Noisia";
      const { html, text } = renderInvitationEmail({ appName, loginUrl, roleLabel: displayRole(result.value.role) });
      email_sent = (await sendEmail({ to: result.value.email, subject: `Te invitaron a ${appName}`, html, text })).ok;
    }
  }
  return Response.json({ data: { ...result.value, email_sent, email_configured } }, { status: 201, headers: { "Cache-Control": "private, no-store" } });
}
