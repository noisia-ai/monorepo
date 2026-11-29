import { createBrandEngagementV1, listBrandEngagementsV1 } from "@noisia/db";

import { pool } from "@/lib/db";
import { checkedBrief, engagementActor, engagementResponse, jsonBody } from "@/lib/engagements/engagement-api";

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
    database: pool, ...access.actor, kind: body.kind, title: body.title,
    template_key: brief.template.key, template_version: brief.template.version,
    answers: body.answers ?? {}, field_sources: body.field_sources, provenance: "human"
  }), 201);
}
