import { BrandIntakeAgentError } from "@noisia/db";

import { AnthropicCallError } from "@/lib/anthropic/messages";
import { forbidden, unauthorized, validationError } from "@/lib/api/responses";
import { clientBrandCreationDecisionV1 } from "@/lib/auth/client-brand-self-service";
import { canCreateBrandOrTheme } from "@/lib/auth/roles";
import { getAuthenticatedAppUser } from "@/lib/auth/session";
import { brandResearchInputSchema } from "@/lib/data-os/brand-research";
import { brandResearchDeps } from "@/lib/data-os/brand-research-deps";
import { BrandResearchError, estimateBrandResearch, runBrandResearch } from "@/lib/data-os/brand-research-service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 180;
const BRAND_INTAKE_SUGGESTION_MODEL = "claude-sonnet-4-6";
const BRAND_INTAKE_SUGGESTION_MAX_OUTPUT_TOKENS = 4096;
const BRAND_INTAKE_SUGGESTION_MAX_WEB_SEARCHES = 2;
const LIMITS = {
  model: BRAND_INTAKE_SUGGESTION_MODEL, maxOutputTokens: BRAND_INTAKE_SUGGESTION_MAX_OUTPUT_TOKENS, maxWebSearches: BRAND_INTAKE_SUGGESTION_MAX_WEB_SEARCHES
};
const NO_STORE = { "Cache-Control": "no-store" };

/**
 * Researches a brand before it is created. It costs money, so it goes through
 * the receipts of the intake agent: only those who may spend get past the
 * reservation, the call is made once per key and at most at the cost the
 * person was shown, and what it cost comes back with the drafts.
 *
 * `?estimate=1` only counts the tokens, which is free, and answers with the
 * most the call can cost. Nothing is saved to a brand by either.
 */
export async function POST(request: Request) {
  const session = await getAuthenticatedAppUser();
  if (!session) return unauthorized();
  const internalCreation = canCreateBrandOrTheme(session.appUser.primaryRole);
  const clientCreation = clientBrandCreationDecisionV1(session.appUser);
  if (!internalCreation && !clientCreation.allowed) return forbidden();

  const raw = await request.json().catch(() => ({})) as Record<string, unknown>;
  const parsed = brandResearchInputSchema.safeParse(raw);
  if (!parsed.success) return validationError(parsed.error);
  const scope = { input: parsed.data, limits: LIMITS };

  try {
    if (new URL(request.url).searchParams.get("estimate") === "1") {
      return Response.json({ estimate: await estimateBrandResearch(scope, brandResearchDeps(LIMITS.model)) }, { headers: NO_STORE });
    }
    const idempotency_key = request.headers.get("Idempotency-Key")?.trim() ?? "";
    if (idempotency_key.length < 8 || idempotency_key.length > 200) return Response.json({ error: "idempotency_key_required" }, { status: 400 });
    if (!Number.isInteger(raw.cap_micro_usd)) return Response.json({ error: "agent_estimate_required" }, { status: 422 });
    const result = await runBrandResearch({
      ...scope, actor_user_id: session.appUser.id, idempotency_key, accepted_cap_micro_usd: raw.cap_micro_usd as number
    }, brandResearchDeps(LIMITS.model));
    return Response.json({
      status: "draft",
      provider: "anthropic",
      model: LIMITS.model,
      limits: { max_output_tokens: LIMITS.maxOutputTokens, max_web_searches: LIMITS.maxWebSearches },
      receipt: {
        run_id: result.run_id, cost_micro_usd: result.cost_micro_usd, exceeded_cap: result.exceeded_cap, input_tokens: result.input_tokens,
        output_tokens: result.output_tokens, web_searches: result.web_searches, replayed: result.replayed
      },
      suggestions: result.suggestions
    }, { headers: NO_STORE });
  } catch (error) {
    if (error instanceof BrandResearchError || error instanceof BrandIntakeAgentError) {
      return Response.json({ error: error.code }, { status: error.status, headers: NO_STORE });
    }
    if (error instanceof AnthropicCallError) {
      // The key is a matter of configuration, not of the request; everything else is the provider's.
      return Response.json({ error: error.code }, { status: error.code === "anthropic_key_missing" ? 503 : 502, headers: NO_STORE });
    }
    throw error;
  }
}
