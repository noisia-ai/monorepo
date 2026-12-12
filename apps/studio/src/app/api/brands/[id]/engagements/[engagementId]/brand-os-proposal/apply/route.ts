import { brandOsProposalDeps } from "@/lib/engagements/brand-os-proposal-deps";
import { applyBrandOsProposal } from "@/lib/engagements/brand-os-proposal-service";
import { engagementActor, engagementResponse, jsonBody } from "@/lib/engagements/engagement-api";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const strings = (value: unknown) => (Array.isArray(value) ? value.filter((item): item is string => typeof item === "string").slice(0, 100) : []);

/** Writes what the person accepted. The proposal is read from its receipt; the body only says which parts. */
export async function POST(request: Request, context: { params: Promise<{ id: string; engagementId: string }> }) {
  const access = await engagementActor(context.params);
  if ("response" in access) return access.response;
  const body = await jsonBody(request);
  if (typeof body.run_id !== "string") return Response.json({ error: "agent_run_required" }, { status: 422 });
  const selection = body.selection && typeof body.selection === "object" ? body.selection as Record<string, unknown> : {};
  return engagementResponse(async () => applyBrandOsProposal({
    ...access.actor, engagement_id: access.engagementId!, run_id: body.run_id as string,
    category_value: typeof body.category_value === "string" ? body.category_value : null,
    selection: {
      category: selection.category === true, stance: selection.stance === true, lexicon_terms: strings(selection.lexicon_terms),
      topics: strings(selection.topics), questions: strings(selection.questions)
    }
  }, await brandOsProposalDeps()));
}
