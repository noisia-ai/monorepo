import {
  BRAND_INTAKE_AGENT_MAX_CAP_MICRO_USD_V1, brandIntakeAgentCapMicroUsdV1, completeBrandIntakeAgentRunV1, failBrandIntakeAgentRunV1,
  reserveBrandIntakeAgentRunV1
} from "@noisia/db";

import { callAnthropicTool, countAnthropicInputTokens } from "@/lib/anthropic/messages";
import { BRAND_RESEARCH_TOOL } from "@/lib/data-os/brand-research";
import type { BrandResearchDeps } from "@/lib/data-os/brand-research-service";
import { pool } from "@/lib/db";

/** Searching takes longer than a plain answer. The wait is bounded; a call that outlasts it is recorded as of unknown end. */
const RESEARCH_TIMEOUT_MS = 150_000;

/** The real database and the real provider behind the research of a brand. The brand does not exist yet, so the receipt names none. */
export function brandResearchDeps(model: string,brief?:{brand_id:string;engagement_id:string}): BrandResearchDeps {
  return {
    costLimit: BRAND_INTAKE_AGENT_MAX_CAP_MICRO_USD_V1,
    costCap: (estimate) => brandIntakeAgentCapMicroUsdV1(model, estimate),
    countTokens: (request) => countAnthropicInputTokens(request),
    callTool: (request) => callAnthropicTool(request, { timeoutMs: RESEARCH_TIMEOUT_MS }, BRAND_RESEARCH_TOOL),
    reserveRun: (args) => brief
      ? reserveBrandIntakeAgentRunV1({ database:pool, kind:"brand_research", ...args, brand_id:brief.brand_id, engagement_id:brief.engagement_id, briefChat:true })
      : reserveBrandIntakeAgentRunV1({ database: pool, kind: "brand_research", ...args }),
    completeRun: (args) => completeBrandIntakeAgentRunV1({ database: pool, ...args }),
    failRun: (args) => failBrandIntakeAgentRunV1({ database: pool, ...args })
  };
}
