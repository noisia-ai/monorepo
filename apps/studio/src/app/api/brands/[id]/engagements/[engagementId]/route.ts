import { loadBrandEngagementV1, saveBrandEngagementBriefV1 } from "@noisia/db";

import { pool } from "@/lib/db";
import { checkedBrief, engagementActor, engagementResponse, engagementValue, jsonBody } from "@/lib/engagements/engagement-api";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string; engagementId: string }> };

export async function GET(_request: Request, context: Context) {
  const access = await engagementActor(context.params);
  if ("response" in access) return access.response;
  return engagementResponse(() => loadBrandEngagementV1({ database: pool, ...access.actor, engagement_id: access.engagementId! }));
}

/** Saves the brief as a new revision. The body names the revision that was edited and the name the engagement had then. */
export async function PUT(request: Request, context: Context) {
  const access = await engagementActor(context.params);
  if ("response" in access) return access.response;
  const body = await jsonBody(request);
  if (!Number.isInteger(body.expected_revision) || typeof body.expected_title !== "string") {
    return Response.json({ error: "engagement_revision_required" }, { status: 422 });
  }
  // The kind decides the template, and the kind is read from the stored engagement, never from the request.
  const stored = await engagementValue(() => loadBrandEngagementV1({ database: pool, ...access.actor, engagement_id: access.engagementId! }));
  if ("response" in stored) return stored.response;
  const brief = checkedBrief(stored.value.engagement.kind, body.answers);
  if ("response" in brief) return brief.response;
  return engagementResponse(() => saveBrandEngagementBriefV1({
    database: pool, ...access.actor, engagement_id: access.engagementId!, expected_revision: body.expected_revision as number,
    expected_title: body.expected_title,
    template_key: brief.template.key, template_version: brief.template.version,
    answers: body.answers ?? {}, field_sources: body.field_sources, note: body.note, title: body.title, provenance: "human"
  }));
}
