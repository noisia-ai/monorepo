import { readProposalHint, readProposalName, readProposalWorkspace, readProposalQuestions, readProposalTopics } from "@noisia/db/studio-brand-context";
import {
  BRAND_INTAKE_AGENT_MAX_CAP_MICRO_USD_V1, brandIntakeAgentCapMicroUsdV1, completeBrandIntakeAgentRunV1, failBrandIntakeAgentRunV1,
  getMassLabelingStudyPolicyV1, getSignalListeningStateV1, loadBrandEngagementV1, loadBrandIntakeAgentRunV1, reserveBrandIntakeAgentRunV1,
  saveSignalListeningQuestionsV1, setSignalStudyStanceV1, updateMassLabelingStudyPolicyV1
} from "@noisia/db";
import { getTranslations } from "next-intl/server";

import { callAnthropicTool, countAnthropicInputTokens } from "@/lib/anthropic/messages";
import { isSignalListeningEnabled } from "@/lib/data-os/signal-listening-api";
import { pool } from "@/lib/db";
import type { BrandOsProposalDeps } from "@/lib/engagements/brand-os-proposal-service";
import { BRIEF_TO_BRAND_OS_MODEL } from "@/lib/engagements/brief-to-brand-os";

/**
 * The real database and the real provider behind the agent. The brief is
 * always shown to the model with its English labels, whatever language the
 * person reads the screen in, so the same brief is the same request.
 */
export async function brandOsProposalDeps(): Promise<BrandOsProposalDeps> {
  const t = await getTranslations({ locale: "en-US", namespace: "Briefs" });
  return {
    labels: {
      field: (key) => t(`fields.${key}.label`),
      option: (field, option) => t(`options.${field}.${option}`),
      kind: (kind) => t(`templates.${kind}.title`)
    },
    costLimit: BRAND_INTAKE_AGENT_MAX_CAP_MICRO_USD_V1,
    costCap: (estimate) => brandIntakeAgentCapMicroUsdV1(BRIEF_TO_BRAND_OS_MODEL, estimate),
    countTokens: (request) => countAnthropicInputTokens(request),
    callTool: (request) => callAnthropicTool(request),
    listeningEnabled: () => isSignalListeningEnabled(),
    loadEngagement: (scope) => loadBrandEngagementV1({ database: pool, ...scope }),
    brandCategoryHint: async (scope) => (await readProposalHint(pool, scope)).rows[0]?.hint ?? null,
    brandName: async (scope) => (await readProposalName(pool, scope)).rows[0]?.name ?? null,
    workspaceId: async (scope) => (await readProposalWorkspace(pool, scope)).rows[0]?.id ?? null,
    listeningQuestionKeys: async (workspace_id, scope) => (await readProposalQuestions(pool, scope, workspace_id)).rows.map((row) => row.key).filter((key): key is string => typeof key === "string"),
    catalogTopicKeys: async (workspace_id, candidates, scope) => (await readProposalTopics(pool, scope, workspace_id, candidates)).rows.map((row) => row.topic_key),
    reserveRun: (args) => reserveBrandIntakeAgentRunV1({ database: pool, kind: "brief_to_brand_os", ...args }),
    completeRun: (args) => completeBrandIntakeAgentRunV1({ database: pool, ...args }),
    failRun: (args) => failBrandIntakeAgentRunV1({ database: pool, ...args }),
    loadRun: (args) => loadBrandIntakeAgentRunV1({ database: pool, ...args }),
    loadPolicy: (args) => getMassLabelingStudyPolicyV1({ database: pool, ...args }),
    savePolicy: (args) => updateMassLabelingStudyPolicyV1({ database: pool, ...args }),
    // The agent proposes; a person who already chose is not overwritten, and the writer says so with `kept`.
    saveStance: (args) => setSignalStudyStanceV1({ database: pool, ...args, provenance: "agent" }),
    loadListening: (args) => getSignalListeningStateV1({ database: pool, ...args }),
    saveListening: (args) => saveSignalListeningQuestionsV1({ database: pool, ...args, provenance: "agent" })
  };
}
