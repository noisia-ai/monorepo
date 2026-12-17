import { openLimit } from "@/lib/api/operation-quote";
import { operationView } from "@/lib/api/operation-view";
import { brandOsProposalDeps } from "@/lib/engagements/brand-os-proposal-deps";
import { runBrandOsProposal } from "@/lib/engagements/brand-os-proposal-service";
import { engagementActor, engagementResponse, jsonBody } from "@/lib/engagements/engagement-api";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 180;

/** Reuse the bound preview. The service checks the current price and reserves once per key. */
export async function POST(request: Request, context: { params: Promise<{ id: string; engagementId: string }> }) {
  const access = await engagementActor(context.params);
  if ("response" in access) return access.response;
  const idempotency_key = request.headers.get("Idempotency-Key")?.trim() ?? "";
  if (idempotency_key.length < 8 || idempotency_key.length > 200) return Response.json({ error: "idempotency_key_required" }, { status: 400 });
  const body = await jsonBody(request);
  let limit;
  try {
    limit = openLimit({
      actor: access.actor.actor_user_id, workspace: access.actor.brand_id, action: "proposal", basis: [access.engagementId, body.revision]
    }, body.reference);
  } catch { limit = null; }
  if (!Number.isInteger(body.revision) || !limit || "cap_micro_usd" in body) return Response.json({ error: "agent_estimate_required" }, { status: 422 });
  return engagementResponse(async () => operationView(await runBrandOsProposal({
    ...access.actor, engagement_id: access.engagementId!, idempotency_key,
    estimated_revision: body.revision as number, accepted_cap_micro_usd: limit
  }, await brandOsProposalDeps())));
}
