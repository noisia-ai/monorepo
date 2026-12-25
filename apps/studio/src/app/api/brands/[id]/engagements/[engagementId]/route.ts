import { briefActor,clientDocument,publicFields } from "@/lib/engagements/brief-access";
import { chatTemplate,publicBrief } from "@/lib/engagements/collection";
import {briefAnswerIssues,currentBriefTemplate} from "@/lib/engagements/brief";
import { loadBrandEngagementV1, saveBrandEngagementBriefV1 } from "@noisia/db";

import { pool } from "@/lib/db";
import { engagementResponse, engagementValue, jsonBody } from "@/lib/engagements/engagement-api";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string; engagementId: string }> };

export async function GET(request: Request, context: Context) {
  const access = await briefActor(context.params, request);
  if ("response" in access) return access.response;
  return engagementResponse(async() => {
    const value=await loadBrandEngagementV1({ database: pool, ...access.actor, engagement_id: access.engagementId! });
    return access.team?value:clientDocument(value);
  }, 200, access.team ? undefined : "GET brands/[id]/engagements/[engagementId]");
}

/** Saves the brief as a new revision. The body names the revision that was edited and the name the engagement had then. */
export async function PUT(request: Request, context: Context) {
  const access = await briefActor(context.params, request);
  if ("response" in access) return access.response;
  const body = await jsonBody(request);
  if (!Number.isInteger(body.expected_revision) || typeof body.expected_title !== "string") {
    return Response.json({ error: "engagement_revision_required" }, { status: 422 });
  }
  // The kind decides the template, and the kind is read from the stored engagement, never from the request.
  const stored = await engagementValue(() => loadBrandEngagementV1({ database: pool, ...access.actor, engagement_id: access.engagementId! }));
  if ("response" in stored) return stored.response;
  const template=chatTemplate(currentBriefTemplate(stored.value.engagement.kind)!);
  if(briefAnswerIssues(access.team?template:publicBrief(template),body.answers??{}).length)
    return Response.json({error:"engagement_brief_invalid"},{status:422});
  // A client can accept the displayed text verbatim. Never accept verification,
  // attribution, quotes or material references from a browser.
  const accepted = Object.fromEntries(publicFields(template.key).flatMap(key => {
    const source = (body.field_sources as Record<string, unknown> | undefined)?.[key];
    return source && typeof source === "object" && "by" in source && source.by === "human"
      ? [[key, { by: "human" }]] : [];
  }));
  return engagementResponse(() => saveBrandEngagementBriefV1({
    database: pool, ...access.actor, engagement_id: access.engagementId!, expected_revision: body.expected_revision as number,
    expected_title: body.expected_title,
    template_key: template.key, template_version: template.version,publicFields:publicFields(template.key),
    answers: body.answers ?? {}, field_sources: access.team ? body.field_sources : accepted, note: body.note, title: body.title, provenance: "human"
  }), 200, access.team ? undefined : "PUT brands/[id]/engagements/[engagementId]");
}
