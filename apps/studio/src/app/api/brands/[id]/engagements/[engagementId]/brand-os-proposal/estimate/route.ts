import { sealLimit } from "@/lib/api/operation-quote";
import { operationView } from "@/lib/api/operation-view";
import { brandOsProposalDeps } from "@/lib/engagements/brand-os-proposal-deps";
import { estimateBrandOsProposal } from "@/lib/engagements/brand-os-proposal-service";
import { engagementActor, engagementResponse } from "@/lib/engagements/engagement-api";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** The most the agent's call can cost for this brief. Counting tokens is free: nothing is spent here. */
export async function POST(_request: Request, context: { params: Promise<{ id: string; engagementId: string }> }) {
  const access = await engagementActor(context.params);
  if ("response" in access) return access.response;
  return engagementResponse(async () => {
    const estimate = await estimateBrandOsProposal(
    { ...access.actor, engagement_id: access.engagementId! }, await brandOsProposalDeps());
    const revision = estimate.revision;
    return { ...operationView(estimate), reference: estimate.allowed ? sealLimit({
      actor: access.actor.actor_user_id, workspace: access.actor.brand_id, action: "proposal", basis: [access.engagementId, revision]
    }, estimate.cap_micro_usd) : null };
  });
}
