import { briefActor } from "@/lib/engagements/brief-access";
import { publicBrief } from "@/lib/engagements/collection";
import {briefAnswerIssues} from "@/lib/engagements/brief";
import { createBrandEngagementV1, listBrandEngagementsV1 } from "@noisia/db";

import { briefEnabled } from "@/lib/agent-tools/brief-session";
import { pool } from "@/lib/db";
import { checkedBrief, engagementResponse, jsonBody } from "@/lib/engagements/engagement-api";
import { briefDraftFromOnboardingSheet } from "@/lib/engagements/onboarding-draft";

export const dynamic = "force-dynamic";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const access = await briefActor(context.params, request);
  if ("response" in access) return access.response;
  return engagementResponse(() => listBrandEngagementsV1({ database: pool, ...access.actor }), 200, access.team ? undefined : "GET brands/[id]/engagements");
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const access = await briefActor(context.params, request);
  if ("response" in access) return access.response;
  const body = await jsonBody(request);
  const brief = checkedBrief(body.kind, body.answers,2);
  if ("response" in brief) return brief.response;
  const template=brief.template;
  if(!access.team && briefAnswerIssues(publicBrief(template),body.answers??{}).length)return Response.json({error:"engagement_brief_invalid"},{status:422});
  return engagementResponse(() => createBrandEngagementV1({
    database: pool, ...access.actor, linkManagedOnboarding: briefEnabled(), kind: body.kind, title: body.title,
    // The first brief of a brand created with the agent starts from what the agent drafted for it.
    draftFromOnboarding: sheet => briefDraftFromOnboardingSheet(brief.template, sheet),
    template_key: brief.template.key, template_version: template.version,locale:body.locale==="es-MX"?"es-MX":"en-US",
    answers: body.answers ?? {}, field_sources: access.team?body.field_sources:undefined, provenance: "human"
  }), 201, access.team ? undefined : "POST brands/[id]/engagements");
}
