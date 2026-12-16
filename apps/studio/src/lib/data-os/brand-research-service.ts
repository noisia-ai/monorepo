import type { BrandIntakeAgentReservationV1, BrandIntakeAgentRunV1, BrandIntakeAgentUsageV1 } from "@noisia/db";

import type { AnthropicToolRequest } from "@/lib/anthropic/messages";
import {
  brandResearchRequest, brandResearchRequestDigest, brandResearchSuggestions, type BrandIntakeSuggestions, type BrandResearchInput,
  type BrandResearchLimits
} from "@/lib/data-os/brand-research";
import { makePaidAgentCall } from "@/lib/engagements/paid-agent-call";

/**
 * Research of a brand, paid for like every other call of the intake agent.
 * Two steps, each its own request from the screen: `estimate` counts the
 * tokens (free) and says the most the call can cost, searches included; `run`
 * makes the one paid call through the shared receipt and returns what was
 * stored. Nothing is saved to a brand here: the person accepts each draft in
 * the form.
 */

export class BrandResearchError extends Error {
  constructor(readonly code: string, readonly status = 409) {
    super(code);
    this.name = "BrandResearchError";
  }
}
const fail = (code: string, status = 409): never => { throw new BrandResearchError(code, status); };

export type BrandResearchDeps = {
  callTool(request: AnthropicToolRequest): Promise<{ sources?: Array<{ title: string; url: string }>; input: unknown; stop_reason: string | null; text: string; usage: BrandIntakeAgentUsageV1 }>;
  completeRun(args: { actor_user_id: string; result: Record<string, unknown>; run_id: string; usage: BrandIntakeAgentUsageV1 }): Promise<BrandIntakeAgentRunV1>;
  costCap(estimate: { input_tokens: number; max_output_tokens: number; max_web_searches: number }): number;
  costLimit: number;
  countTokens(request: AnthropicToolRequest): Promise<number>;
  failRun(args: { actor_user_id: string; charged: BrandIntakeAgentUsageV1 | "none" | "unknown"; error_code: string; run_id: string }): Promise<BrandIntakeAgentRunV1>;
  reserveRun(args: {
    actor_user_id: string; estimated_input_tokens: number; idempotency_key: string; limit_micro_usd: number; max_output_tokens: number;
    max_web_searches: number; model: string; request_digest: string;
  }): Promise<BrandIntakeAgentReservationV1>;
};

type Scope = { input: BrandResearchInput; limits: BrandResearchLimits };

export type BrandResearchEstimate = {
  allowed: boolean; cap_micro_usd: number; input_tokens: number; limit_micro_usd: number; max_output_tokens: number; max_web_searches: number; model: string;
};

/** What the call would cost at most. Nothing is spent and nothing is written. */
export async function estimateBrandResearch(scope: Scope, deps: BrandResearchDeps): Promise<BrandResearchEstimate> {
  const request = brandResearchRequest(scope.input, scope.limits);
  const input_tokens = await deps.countTokens(request);
  const cap_micro_usd = deps.costCap({ input_tokens, max_output_tokens: scope.limits.maxOutputTokens, max_web_searches: scope.limits.maxWebSearches });
  return {
    model: scope.limits.model, input_tokens, max_output_tokens: scope.limits.maxOutputTokens, max_web_searches: scope.limits.maxWebSearches,
    cap_micro_usd, limit_micro_usd: deps.costLimit, allowed: cap_micro_usd <= deps.costLimit
  };
}

export type BrandResearchResult = {
  cost_micro_usd: number; exceeded_cap: boolean; input_tokens: number; output_tokens: number; replayed: boolean; run_id: string;
  sources?: Array<{ title: string; url: string }>; suggestions: BrandIntakeSuggestions; web_searches: number;
};

function stored(run: BrandIntakeAgentRunV1, replayed: boolean): BrandResearchResult {
  const result = run.result as { suggestions?: BrandIntakeSuggestions; sources?: BrandResearchResult["sources"] } | null;
  if (run.status !== "completed" || !result?.suggestions) return fail("agent_run_not_completed");
  return {
    ...(result.sources ? { sources: result.sources } : {}), run_id: run.id, replayed, suggestions: result.suggestions, cost_micro_usd: run.cost_micro_usd ?? 0, exceeded_cap: run.exceeded_cap,
    input_tokens: run.input_tokens ?? 0, output_tokens: run.output_tokens ?? 0, web_searches: run.web_searches ?? 0
  };
}

/** Makes the one paid call, at most at the cost the person was shown. */
export async function runBrandResearch(
  scope: Scope & { accepted_cap_micro_usd: number; actor_user_id: string; idempotency_key: string }, deps: BrandResearchDeps
): Promise<BrandResearchResult> {
  if (!Number.isInteger(scope.accepted_cap_micro_usd) || scope.accepted_cap_micro_usd < 1) fail("agent_estimate_required", 422);
  const request = brandResearchRequest(scope.input, scope.limits);
  const input_tokens = await deps.countTokens(request);
  const cap = deps.costCap({ input_tokens, max_output_tokens: scope.limits.maxOutputTokens, max_web_searches: scope.limits.maxWebSearches });
  // What the person typed since they saw the cost made the call dearer: they look at the cost again before paying.
  if (cap > scope.accepted_cap_micro_usd) fail("agent_estimate_stale");
  let sources: BrandResearchResult["sources"];
  const { run, replayed } = await makePaidAgentCall({
    request,
    refuse: fail,
    reserve: () => deps.reserveRun({
      actor_user_id: scope.actor_user_id, idempotency_key: scope.idempotency_key, request_digest: brandResearchRequestDigest(request),
      model: scope.limits.model, estimated_input_tokens: input_tokens, max_output_tokens: scope.limits.maxOutputTokens,
      max_web_searches: scope.limits.maxWebSearches, limit_micro_usd: scope.accepted_cap_micro_usd
    }),
    // An answer with nothing usable in it comes back as no answer: it is charged and recorded, and not shown.
    call: async (sent) => {
      const answer = await deps.callTool(sent);
      sources = answer.sources;
      return { input: brandResearchSuggestions(answer, scope.input), usage: answer.usage, stop_reason: answer.stop_reason };
    },
    result: (suggestions) => ({ suggestions, ...(sources?.length ? { sources } : {}) }),
    complete: (run_id, usage, result) => deps.completeRun({ actor_user_id: scope.actor_user_id, run_id, usage, result }),
    fail: (run_id, error_code, charged) => deps.failRun({ actor_user_id: scope.actor_user_id, run_id, error_code, charged })
  });
  return stored(run, replayed);
}
