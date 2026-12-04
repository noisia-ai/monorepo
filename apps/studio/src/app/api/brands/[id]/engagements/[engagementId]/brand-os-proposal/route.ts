import { brandOsProposalDeps } from "@/lib/engagements/brand-os-proposal-deps";
import { runBrandOsProposal } from "@/lib/engagements/brand-os-proposal-service";
import { engagementActor, engagementResponse, jsonBody } from "@/lib/engagements/engagement-api";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 180;

/**
 * Asks the agent, once, for the revision and at most the cost of the estimate
 * the person saw, both sent in the body. The key of the request is the key of
 * its receipt: sending the same key again returns the stored answer and pays nothing.
 */
export async function POST(request: Request, context: { params: Promise<{ id: string; engagementId: string }> }) {
  const access = await engagementActor(context.params);
  if ("response" in access) return access.response;
  const idempotency_key = request.headers.get("Idempotency-Key")?.trim() ?? "";
  if (idempotency_key.length < 8 || idempotency_key.length > 200) return Response.json({ error: "idempotency_key_required" }, { status: 400 });
  const body = await jsonBody(request);
  if (!Number.isInteger(body.revision) || !Number.isInteger(body.cap_micro_usd)) return Response.json({ error: "agent_estimate_required" }, { status: 422 });
  return engagementResponse(async () => runBrandOsProposal({
    ...access.actor, engagement_id: access.engagementId!, idempotency_key,
    estimated_revision: body.revision as number, accepted_cap_micro_usd: body.cap_micro_usd as number
  }, await brandOsProposalDeps()));
}
