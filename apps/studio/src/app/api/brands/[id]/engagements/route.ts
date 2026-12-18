import { createBrandEngagementV1, listBrandEngagementsV1 } from "@noisia/db";

import { briefEnabled } from "@/lib/agent-tools/brief-session";
import { pool } from "@/lib/db";
import { checkedBrief, engagementActor, engagementResponse, jsonBody } from "@/lib/engagements/engagement-api";
import { briefDraftFromOnboardingSheet } from "@/lib/engagements/onboarding-draft";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const access = await engagementActor(context.params);
  if ("response" in access) return access.response;
  return engagementResponse(() => listBrandEngagementsV1({ database: pool, ...access.actor }));
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const access = await engagementActor(context.params);
  if ("response" in access) return access.response;
  const body = await jsonBody(request);
  const brief = checkedBrief(body.kind, body.answers);
  if ("response" in brief) return brief.response;
  return engagementResponse(() => createBrandEngagementV1({
    database: pool, ...access.actor, linkManagedOnboarding: briefEnabled(), kind: body.kind, title: body.title,
    // The first brief of a brand created with the agent starts from what the agent drafted for it.
    draftFromOnboarding: sheet => briefDraftFromOnboardingSheet(brief.template, sheet),
    template_key: brief.template.key, template_version: brief.template.version,
    answers: body.answers ?? {}, field_sources: body.field_sources, provenance: "human"
  }), 201);
}
