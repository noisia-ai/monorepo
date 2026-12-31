import { clientFields, teamReader } from "@/lib/data-os/client-reader";
import { openLimit, sealLimit } from "@/lib/api/operation-quote";
import { BrandIntakeAgentError } from "@noisia/db";

import { AnthropicCallError, anthropicErrorStatus } from "@/lib/anthropic/messages";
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

/** A preview binds the server limit to this actor, input and model. The service still reprices before reserving. */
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
  const binding = { actor: session.appUser.id, workspace: "intake", action: "brand_research", basis: scope };

  try {
    if (new URL(request.url).searchParams.get("estimate") === "1") {
      const { allowed, cap_micro_usd, max_web_searches, model } = await estimateBrandResearch(scope, brandResearchDeps(LIMITS.model));
      return Response.json(clientFields("POST brands/intake-suggestions", { estimate: { allowed, max_web_searches, model,
        reference: allowed ? sealLimit(binding, cap_micro_usd) : null } }, teamReader(request, session.appUser)), { headers: NO_STORE });
    }
    const idempotency_key = request.headers.get("Idempotency-Key")?.trim() ?? "";
    if (idempotency_key.length < 8 || idempotency_key.length > 200) return Response.json({ error: "idempotency_key_required" }, { status: 400 });
    let limit;
    try { limit = openLimit(binding, raw.reference); } catch { limit = null; }
    if (!limit || "cap_micro_usd" in raw) return Response.json({ error: "agent_estimate_required" }, { status: 422 });
    const result = await runBrandResearch({
      ...scope, actor_user_id: session.appUser.id, idempotency_key, accepted_cap_micro_usd: limit
    }, brandResearchDeps(LIMITS.model));
    return Response.json(clientFields("POST brands/intake-suggestions", {
      status: "draft",
      provider: "anthropic",
      model: LIMITS.model,
      limits: { max_output_tokens: LIMITS.maxOutputTokens, max_web_searches: LIMITS.maxWebSearches },
      receipt: {
        web_searches: result.web_searches, replayed: result.replayed
      },
      suggestions: result.suggestions
    }, teamReader(request, session.appUser)), { headers: NO_STORE });
  } catch (error) {
    if (error instanceof BrandResearchError || error instanceof BrandIntakeAgentError) {
      return Response.json({ error: error.code }, { status: error.status, headers: NO_STORE });
    }
    if (error instanceof AnthropicCallError) {
      // The key is a matter of configuration, not of the request; everything else is the provider's.
      return Response.json({ error: error.code }, { status: anthropicErrorStatus(error), headers: NO_STORE });
    }
    throw error;
  }
}
