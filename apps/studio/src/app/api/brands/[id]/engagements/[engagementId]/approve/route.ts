import { briefActor } from "@/lib/engagements/brief-access";
import { after } from "next/server";
import { approveBrandEngagementBriefV1, retryApprovedSourcesV1 } from "@noisia/db";

import { prepareApprovedSources,proposeApprovedSources } from "@/lib/agent-tools/approved-sources";
import { pool } from "@/lib/db";
import { engagementResponse, jsonBody } from "@/lib/engagements/engagement-api";

export const dynamic = "force-dynamic";

/** A person marks the revision on screen as good. */
export async function POST(request: Request, context: { params: Promise<{ id: string; engagementId: string }> }) {
  const access = await briefActor(context.params, request);
  if ("response" in access) return access.response;
  const body = await jsonBody(request);
  if (!Number.isInteger(body.revision)) return Response.json({ error: "engagement_revision_required" }, { status: 422 });
  const scope = { database: pool, ...access.actor, engagement_id: access.engagementId!, revision: body.revision as number };
  return engagementResponse(async () => {
    const approved = await approveBrandEngagementBriefV1(scope);
    if(approved.newlyApproved)after(async () => {
      await retryApprovedSourcesV1({ ...scope, prepareSources: prepareApprovedSources,
        proposeSources: proposal => proposeApprovedSources(proposal) });
    });
    return approved;
  }, 200, access.team ? undefined : "POST brands/[id]/engagements/[engagementId]/approve");
}
