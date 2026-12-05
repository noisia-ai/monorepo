import { inviteBrandClientV1 } from "@noisia/db";

import { pool } from "@/lib/db";
import { renderInvitationEmail, sendEmail } from "@/lib/email";
import { engagementActor, engagementValue, jsonBody } from "@/lib/engagements/engagement-api";
import { displayRole } from "@/lib/auth/roles";
import { absoluteAppUrl } from "@/lib/url/origin";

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
  if (result.value.outcome === "invited") {
    const appName = process.env.NEXT_PUBLIC_APP_NAME ?? "Noisia";
    const loginUrl = absoluteAppUrl(request, `/api/auth/login?post_login_redirect_url=${encodeURIComponent("/auth/continue")}`);
    const { html, text } = renderInvitationEmail({ appName, loginUrl, roleLabel: displayRole(result.value.role) });
    email_sent = (await sendEmail({ to: result.value.email, subject: `Te invitaron a ${appName}`, html, text })).ok;
  }
  return Response.json({ data: { ...result.value, email_sent } }, { status: 201, headers: { "Cache-Control": "private, no-store" } });
}
