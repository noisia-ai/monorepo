import { brandOsProposalDeps } from "@/lib/engagements/brand-os-proposal-deps";
import { estimateBrandOsProposal } from "@/lib/engagements/brand-os-proposal-service";
import { engagementActor, engagementResponse } from "@/lib/engagements/engagement-api";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** The most the agent's call can cost for this brief. Counting tokens is free: nothing is spent here. */
export async function POST(_request: Request, context: { params: Promise<{ id: string; engagementId: string }> }) {
  const access = await engagementActor(context.params);
  if ("response" in access) return access.response;
  return engagementResponse(async () => estimateBrandOsProposal(
    { ...access.actor, engagement_id: access.engagementId! }, await brandOsProposalDeps()));
}
