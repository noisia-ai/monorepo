import type {
  BrandEngagementBriefRevisionV1, BrandEngagementV1, BrandIntakeAgentReservationV1, BrandIntakeAgentRunV1, BrandIntakeAgentUsageV1
} from "@noisia/db";

import { briefTemplateFor, currentBriefTemplate } from "@/lib/engagements/brief";
import { makePaidAgentCall } from "@/lib/engagements/paid-agent-call";
import {
  BRIEF_TO_BRAND_OS_MAX_OUTPUT_TOKENS, BRIEF_TO_BRAND_OS_MODEL, type BrandOsProposal, type BrandOsSelection, type BriefLabels, type BriefStanceKind,
  type BriefToBrandOsRequest, briefLines, briefToBrandOsRequest, briefToBrandOsRequestDigest, parseBrandOsProposal, selectFromBrandOsProposal
} from "@/lib/engagements/brief-to-brand-os";

/**
 * The agent that reads an approved brief and proposes the brand's listening
 * setup. Three steps, each its own request from the screen:
 *
 *   estimate  counts the tokens (free) and says the most the call can cost;
 *   run       reserves a receipt, makes the one paid call, stores the answer
 *             with its cost, and only then returns it;
 *   apply     writes what the person accepted, and nothing else.
 *
 * Everything it touches comes in as `deps`, so the order above is tested
 * without a database or a provider.
 */

export class BrandOsProposalError extends Error {
  constructor(readonly code: string, readonly status = 409) {
    super(code);
    this.name = "BrandOsProposalError";
  }
}
const fail = (code: string, status = 409): never => { throw new BrandOsProposalError(code, status); };

type Scope = { actor_user_id: string; brand_id: string; engagement_id: string };

type Policy = {
  candidate_language: "en" | "original"; category: string; interest_threshold: number;
  interests: Array<{ active: boolean; definition: string; key: string; name: string }>;
  lexicon_terms: string[]; revision: number; topics: Array<{ topic_key: string }>;
};
type ListeningQuestion = {
  active: boolean; human_locked: boolean; key: string; options: Array<{ definition: string; key: string }>;
  origin: "brand_os" | "agent" | "methodology"; scope: "all" | "consumer_category"; text: string;
};

export type BrandOsProposalDeps = {
  /** What the brand was filed under when it was created, in the words of the catalog: a starting point for its category, never the category itself. */
  brandCategoryHint(brand_id: string): Promise<string | null>;
  brandName(brand_id: string): Promise<string | null>;
  /**
   * Which of these keys already name a topic in any map of the workspace, selected or not.
   * The writer of the study settings refuses an interest with such a key, so they are skipped beforehand.
   */
  catalogTopicKeys(workspace_id: string, candidates: string[]): Promise<string[]>;
  callTool(request: BriefToBrandOsRequest): Promise<{ input: unknown; stop_reason: string | null; usage: BrandIntakeAgentUsageV1 }>;
  completeRun(args: { actor_user_id: string; result: Record<string, unknown>; run_id: string; usage: BrandIntakeAgentUsageV1 }): Promise<BrandIntakeAgentRunV1>;
  countTokens(request: BriefToBrandOsRequest): Promise<number>;
  costCap(estimate: { input_tokens: number; max_output_tokens: number }): number;
  costLimit: number;
  failRun(args: { actor_user_id: string; charged: BrandIntakeAgentUsageV1 | "none" | "unknown"; error_code: string; run_id: string }): Promise<BrandIntakeAgentRunV1>;
  labels: BriefLabels & { kind(kind: string): string };
  listeningEnabled(): boolean;
  /**
   * The keys of the questions the brand already asks, read straight from what is stored.
   * A topic and a question cannot share a key, so these are checked before any topic is written.
   */
  listeningQuestionKeys(workspace_id: string): Promise<string[]>;
  loadEngagement(scope: Scope): Promise<{ engagement: BrandEngagementV1; revisions: BrandEngagementBriefRevisionV1[] }>;
  loadListening(args: { actor_user_id: string; workspace_id: string }): Promise<{ configuration: { questions: ListeningQuestion[] }; revision: number }>;
  loadPolicy(args: { actor_user_id: string; workspace_id: string }): Promise<Policy>;
  loadRun(args: { actor_user_id: string; brand_id: string; run_id: string }): Promise<BrandIntakeAgentRunV1>;
  reserveRun(args: {
    actor_user_id: string; brand_id: string; engagement_id: string; estimated_input_tokens: number; idempotency_key: string;
    /** The most the person agreed to. The receipt is refused if its worst case is above it. */
    limit_micro_usd: number; max_output_tokens: number; model: string; request_digest: string;
  }): Promise<BrandIntakeAgentReservationV1>;
  saveListening(args: { actor_user_id: string; expected_revision: number; questions: ListeningQuestion[]; workspace_id: string }): Promise<unknown>;
  /**
   * Proposes how the brand's subject is talked about, as an agent. What a person set stays: `kept` then says so and
   * nothing is written.
   */
  saveStance(args: { actor_user_id: string; stance_kind: BriefStanceKind; workspace_id: string }): Promise<{ kept: boolean }>;
  savePolicy(args: {
    actor_user_id: string; candidate_language: Policy["candidate_language"]; category: string; expected_revision: number;
    interest_threshold: number; interests: Policy["interests"]; lexicon_terms: string[]; workspace_id: string;
  }): Promise<unknown>;
  /** The active workspace of the brand, where its listening setup lives. */
  workspaceId(brand_id: string): Promise<string | null>;
};

/** The request for this engagement, built from the revision a person approved and nothing newer. */
async function prepare(scope: Scope, deps: BrandOsProposalDeps) {
  const { engagement, revisions } = await deps.loadEngagement(scope);
  if (engagement.status === "archived") fail("engagement_archived");
  const latest = revisions[0];
  // The agent reads what a person signed off, so the brief on screen and the brief it read are the same.
  if (!latest || engagement.approved_revision !== latest.revision) fail("engagement_not_approved");
  const template = briefTemplateFor(latest!.template_key, latest!.template_version) ?? currentBriefTemplate(engagement.kind);
  if (!template) fail("engagement_template_missing", 422);
  const lines = briefLines(template!, latest!.answers, deps.labels);
  if (lines.length === 0) fail("engagement_brief_empty", 422);
  const brandName = await deps.brandName(scope.brand_id);
  if (!brandName) fail("engagement_brand_not_found", 404);
  const request = briefToBrandOsRequest({ brandName: brandName!, kindTitle: deps.labels.kind(engagement.kind), lines });
  return { request, digest: briefToBrandOsRequestDigest(request), lines, revision: latest!.revision };
}

export type BrandOsProposalEstimate = {
  allowed: boolean; cap_micro_usd: number; input_tokens: number; limit_micro_usd: number; max_output_tokens: number; model: string; revision: number;
  /**
   * Whether the brand already has the category everything else hangs from. When it has none, the agent may
   * propose one; if it does not, the person writes it where they apply, starting from `category_hint`.
   */
  brand_has_category: boolean; category_hint: string | null;
};

export const BRAND_OS_CATEGORY_MAX_CHARS = 160;

/** What the call would cost at most. Nothing is spent and nothing is written. */
export async function estimateBrandOsProposal(scope: Scope, deps: BrandOsProposalDeps): Promise<BrandOsProposalEstimate> {
  const prepared = await prepare(scope, deps);
  // What is paid for must have somewhere to be applied: a brand with no listening workspace is told before, not after.
  const workspace_id = await deps.workspaceId(scope.brand_id);
  if (!workspace_id) return fail("engagement_workspace_missing");
  const brand_has_category = (await deps.loadPolicy({ actor_user_id: scope.actor_user_id, workspace_id })).category.trim().length > 0;
  const hint = brand_has_category ? null : (await deps.brandCategoryHint(scope.brand_id))?.trim().slice(0, BRAND_OS_CATEGORY_MAX_CHARS) ?? null;
  const input_tokens = await deps.countTokens(prepared.request);
  const cap_micro_usd = deps.costCap({ input_tokens, max_output_tokens: BRIEF_TO_BRAND_OS_MAX_OUTPUT_TOKENS });
  return {
    model: BRIEF_TO_BRAND_OS_MODEL, revision: prepared.revision, input_tokens, max_output_tokens: BRIEF_TO_BRAND_OS_MAX_OUTPUT_TOKENS,
    cap_micro_usd, limit_micro_usd: deps.costLimit, allowed: cap_micro_usd <= deps.costLimit,
    brand_has_category, category_hint: hint || null
  };
}

export type BrandOsProposalResult = {
  cost_micro_usd: number; input_tokens: number; output_tokens: number; proposal: BrandOsProposal; replayed: boolean; revision: number; run_id: string;
};

function stored(run: BrandIntakeAgentRunV1, replayed: boolean): BrandOsProposalResult {
  const result = run.result as { proposal?: BrandOsProposal; revision?: number } | null;
  if (run.status !== "completed" || !result?.proposal) return fail("agent_run_not_completed");
  return {
    run_id: run.id, replayed, revision: result.revision ?? 0, proposal: result.proposal,
    cost_micro_usd: run.cost_micro_usd ?? 0, input_tokens: run.input_tokens ?? 0, output_tokens: run.output_tokens ?? 0
  };
}

/**
 * Makes the one paid call, for the revision and at most the cost the person
 * was shown. If the brief moved on since the estimate, or would now cost
 * more, nothing is reserved and the person is asked to look at the cost
 * again. The receipt is reserved first and settled before anything is
 * returned, so an answer that was paid for is never lost and the same request
 * is never paid for twice.
 */
export async function runBrandOsProposal(
  scope: Scope & { accepted_cap_micro_usd: number; estimated_revision: number; idempotency_key: string }, deps: BrandOsProposalDeps
): Promise<BrandOsProposalResult> {
  if (!Number.isInteger(scope.estimated_revision) || !Number.isInteger(scope.accepted_cap_micro_usd) || scope.accepted_cap_micro_usd < 1) {
    fail("agent_estimate_required", 422);
  }
  const prepared = await prepare(scope, deps);
  if (prepared.revision !== scope.estimated_revision) fail("agent_estimate_stale");
  const input_tokens = await deps.countTokens(prepared.request);
  if (deps.costCap({ input_tokens, max_output_tokens: BRIEF_TO_BRAND_OS_MAX_OUTPUT_TOKENS }) > scope.accepted_cap_micro_usd) fail("agent_estimate_stale");
  const { run, replayed } = await makePaidAgentCall({
    request: prepared.request,
    refuse: fail,
    reserve: () => deps.reserveRun({
      actor_user_id: scope.actor_user_id, brand_id: scope.brand_id, engagement_id: scope.engagement_id, idempotency_key: scope.idempotency_key,
      request_digest: prepared.digest, model: BRIEF_TO_BRAND_OS_MODEL, estimated_input_tokens: input_tokens,
      max_output_tokens: BRIEF_TO_BRAND_OS_MAX_OUTPUT_TOKENS, limit_micro_usd: scope.accepted_cap_micro_usd
    }),
    call: (request) => deps.callTool(request),
    result: (input) => ({ proposal: parseBrandOsProposal(input, prepared.lines), revision: prepared.revision }),
    complete: (run_id, usage, result) => deps.completeRun({ actor_user_id: scope.actor_user_id, run_id, usage, result }),
    fail: (run_id, error_code, charged) => deps.failRun({ actor_user_id: scope.actor_user_id, run_id, error_code, charged })
  });
  return stored(run, replayed);
}

export type BrandOsApplyResult = {
  category_applied: boolean; lexicon_added: number;
  /** The accepted words the brand already had, as the person ticked them. A word is the same whatever its case. */
  lexicon_known: string[];
  /** The accepted words that did not fit in what a brand can hold. */
  lexicon_no_room: string[];
  questions_added: string[]; questions_error: string | null;
  questions_skipped: string[]; topics_added: string[]; topics_skipped: string[];
  /** The stance the person accepted and that was written. Null: none was accepted, or it was not written. */
  stance_applied: BriefStanceKind | null;
  /** A person had already said how the brand is talked about, so the agent's proposal changed nothing. */
  stance_kept: boolean;
  stance_error: string | null;
};

const POLICY_LIMITS = { interests: 32, lexicon_terms: 256, questions: 16 } as const;
const RESERVED = ["voice", "promotion", "trigger_barrier"];

/**
 * Writes what the person accepted into the brand's listening setup. It reads
 * the proposal from the stored receipt, never from the request, and leaves
 * out anything whose quote could not be found in the brief.
 */
export async function applyBrandOsProposal(
  scope: Scope & {
    /**
     * The category the person wrote, for a brand that has none when the agent proposed none they could accept.
     * It is the one thing applied that is not read from the receipt: it is the person's own word, not the agent's.
     */
    category_value?: string | null;
    run_id: string; selection: BrandOsSelection;
  }, deps: BrandOsProposalDeps
): Promise<BrandOsApplyResult> {
  const written = typeof scope.category_value === "string" ? scope.category_value.replace(/\s+/gu, " ").trim() : "";
  if (written.length > BRAND_OS_CATEGORY_MAX_CHARS) fail("engagement_category_invalid", 422);
  const run = await deps.loadRun({ actor_user_id: scope.actor_user_id, brand_id: scope.brand_id, run_id: scope.run_id });
  if (run.kind !== "brief_to_brand_os" || run.engagement_id !== scope.engagement_id) fail("agent_run_not_found", 404);
  const proposed = stored(run, true);
  // A proposal is of the revision it read. Once the brief has moved on, or lost its approval, it is no longer applied.
  const { engagement, revisions } = await deps.loadEngagement(scope);
  if (engagement.status === "archived") fail("engagement_archived");
  if (revisions[0]?.revision !== proposed.revision || engagement.approved_revision !== proposed.revision) fail("agent_proposal_stale");
  const accepted = selectFromBrandOsProposal(proposed.proposal, scope.selection);
  const workspace_id = await deps.workspaceId(scope.brand_id);
  if (!workspace_id) return fail("engagement_workspace_missing");
  const access = { actor_user_id: scope.actor_user_id, workspace_id };

  const writePolicy = async () => {
    const policy = await deps.loadPolicy(access);
    // Topics and questions share one space of keys. A topic that took the key of an existing
    // question would leave the listening setup invalid, so both are known before anything is written.
    const questionKeys = await deps.listeningQuestionKeys(workspace_id);
    const catalogKeys = accepted.topics.length > 0 ? await deps.catalogTopicKeys(workspace_id, accepted.topics.map((topic) => topic.key)) : [];
    const takenKeys = new Set([...RESERVED, ...questionKeys, ...catalogKeys, ...policy.interests.map((interest) => interest.key),
      ...policy.topics.map((topic) => topic.topic_key)]);
    const knownTerms = new Set(policy.lexicon_terms.map((term) => term.trim().toLowerCase()));
    const unknownTerms = accepted.lexicon_terms.filter((term) => !knownTerms.has(term.trim().toLowerCase()));
    const newTerms = unknownTerms.slice(0, Math.max(0, POLICY_LIMITS.lexicon_terms - policy.lexicon_terms.length));
    // The person is told which words were left out and why: a count that does not add up says nothing.
    const leftOut = {
      known: accepted.lexicon_terms.filter((term) => !unknownTerms.includes(term)), no_room: unknownTerms.slice(newTerms.length)
    };
    const room = Math.max(0, POLICY_LIMITS.interests - policy.interests.length);
    const newTopics = accepted.topics.filter((topic) => !takenKeys.has(topic.key)).slice(0, room);
    // The agent's category, if the person ticked it; otherwise the one they wrote, and that only for a brand that has none:
    // a category the brand already has is changed where it is managed, or by accepting the agent's.
    const chosen = accepted.category ?? (policy.category.trim() ? null : written || null);
    const category = chosen && chosen !== policy.category ? chosen : null;
    // Words, topics and questions all hang from the category. Without one, nothing else can be saved,
    // so the person is told before anything is written instead of after half of it failed.
    const wantsMore = accepted.lexicon_terms.length + accepted.topics.length + accepted.questions.length > 0;
    if (wantsMore && !(category ?? policy.category).trim()) fail("engagement_category_required", 422);

    if (category || newTerms.length > 0 || newTopics.length > 0) {
      await deps.savePolicy({
        ...access, expected_revision: policy.revision, candidate_language: policy.candidate_language, interest_threshold: policy.interest_threshold,
        category: category ?? policy.category, lexicon_terms: [...policy.lexicon_terms, ...newTerms],
        interests: [...policy.interests, ...newTopics.map((topic) => ({ key: topic.key, name: topic.name, definition: topic.definition, active: true }))]
      });
    }
    return { category, leftOut, newTerms, newTopics, takenKeys };
  };

  // Someone else, or a second click, may save at the same moment. The writer refuses the stale one;
  // reading again shows what is already there, and what was just applied is then reported as skipped.
  let saved: Awaited<ReturnType<typeof writePolicy>> | null = null;
  for (let attempt = 0; saved === null; attempt += 1) {
    try {
      saved = await writePolicy();
    } catch (error) {
      if (attempt > 0 || (error as { code?: string }).code !== "study_policy_conflict") throw error;
    }
  }
  const { category, leftOut, newTerms, newTopics, takenKeys } = saved;

  for (const topic of newTopics) takenKeys.add(topic.key);

  // The stance hangs from nothing else: it is written whether or not there is a category, and a failure to write it
  // is said beside what was saved instead of hiding it.
  const stance = { applied: null as BriefStanceKind | null, kept: false, error: null as string | null };
  if (accepted.stance) {
    try {
      const written = await deps.saveStance({ ...access, stance_kind: accepted.stance });
      if (written.kept) stance.kept = true; else stance.applied = accepted.stance;
    } catch (error) {
      const code = (error as { code?: string }).code;
      stance.error = typeof code === "string" ? code : error instanceof Error && /^[a-z_]+$/u.test(error.message) ? error.message : "study_stance_save_failed";
    }
  }

  const result: BrandOsApplyResult = {
    stance_applied: stance.applied, stance_kept: stance.kept, stance_error: stance.error,
    category_applied: Boolean(category), lexicon_added: newTerms.length, lexicon_known: leftOut.known, lexicon_no_room: leftOut.no_room,
    topics_added: newTopics.map((topic) => topic.key),
    topics_skipped: accepted.topics.filter((topic) => !newTopics.includes(topic)).map((topic) => topic.key),
    questions_added: [], questions_skipped: [], questions_error: null
  };
  if (accepted.questions.length === 0) return result;
  if (!deps.listeningEnabled()) return { ...result, questions_skipped: accepted.questions.map((question) => question.key), questions_error: "listening_not_enabled" };

  try {
    for (let attempt = 0; ; attempt += 1) {
      const listening = await deps.loadListening(access);
      const current = listening.configuration.questions;
      const taken = new Set([...takenKeys, ...current.map((question) => question.key)]);
      const newQuestions = accepted.questions.filter((question) => !taken.has(question.key))
        .slice(0, Math.max(0, POLICY_LIMITS.questions - current.length));
      result.questions_skipped = accepted.questions.filter((question) => !newQuestions.includes(question)).map((question) => question.key);
      if (newQuestions.length === 0) break;
      try {
        await deps.saveListening({
          ...access, expected_revision: listening.revision,
          questions: [...current, ...newQuestions.map((question): ListeningQuestion => ({
            key: question.key, text: question.text, options: question.options, scope: question.scope, active: true, origin: "agent", human_locked: false
          }))]
        });
        result.questions_added = newQuestions.map((question) => question.key);
        break;
      } catch (error) {
        if (attempt > 0 || (error as { code?: string }).code !== "listening_revision_conflict") throw error;
      }
    }
  } catch (error) {
    // The category, words and topics are already saved. Say so, and say why the questions were not.
    const code = (error as { code?: string }).code;
    result.questions_skipped = accepted.questions.map((question) => question.key);
    result.questions_error = typeof code === "string" ? code : "listening_save_failed";
  }
  return result;
}
