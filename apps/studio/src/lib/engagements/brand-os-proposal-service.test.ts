import assert from "node:assert/strict";
import test from "node:test";

import {
  applyBrandOsProposal, BrandOsProposalError, estimateBrandOsProposal, runBrandOsProposal, type BrandOsProposalDeps
} from "./brand-os-proposal-service";

const scope = { actor_user_id: "actor", brand_id: "brand", engagement_id: "engagement" };
const usage = { input_tokens: 900, output_tokens: 300 };
const toolInput = {
  category: { value: "Air fryers", source_field: "industry", quote: "Air fryers" },
  lexicon_terms: [{ term: "Kitchen Co", source_field: "competitors", quote: "Kitchen Co and Fry House" }, { term: "Ninja", source_field: "competitors", quote: "Ninja leads the market" }],
  topics: [{ key: "recalls", name: "Recalls", definition: "Recalls and overheating.", source_field: "sensitive_topics", quote: "Recalls in 2025" },
    { key: "price", name: "Price", definition: "Price talk.", source_field: "industry", quote: "Air fryers" }],
  questions: [{ key: "stance", text: "Wants one?", scope: "all", source_field: "industry", quote: "Air fryers",
    options: [{ key: "yes", definition: "Wants one." }, { key: "no", definition: "Does not." }] }]
};

function harness(overrides: Partial<BrandOsProposalDeps> = {}, state: { approved?: number | null; status?: string } = {}) {
  const log: string[] = [];
  const runs = new Map<string, { status: string; result: Record<string, unknown> | null; cost: number | null }>();
  const run = (id: string) => ({
    id, kind: "brief_to_brand_os" as const, brand_id: "brand", engagement_id: "engagement", transcript_id: null, model: "claude-sonnet-4-6",
    estimated_input_tokens: 900, max_output_tokens: 6000, cap_micro_usd: 92_700, status: runs.get(id)!.status as "reserved",
    input_tokens: usage.input_tokens, output_tokens: usage.output_tokens, cost_micro_usd: runs.get(id)!.cost, result: runs.get(id)!.result,
    error_code: null, exceeded_cap: false, web_searches: null, created_at: "2026-12-04T00:00:00.000Z", completed_at: null
  });
  const saved: { policy?: Parameters<BrandOsProposalDeps["savePolicy"]>[0]; listening?: Parameters<BrandOsProposalDeps["saveListening"]>[0];
    stance?: Parameters<BrandOsProposalDeps["saveStance"]>[0] } = {};
  const deps: BrandOsProposalDeps = {
    labels: { field: (key) => key, option: (_field, option) => option, kind: (kind) => kind },
    costLimit: 500_000,
    costCap: ({ input_tokens, max_output_tokens }) => input_tokens * 3 + max_output_tokens * 15,
    brandName: async () => "Crisp",
    brandCategoryHint: async () => "  Appliances ",
    workspaceId: async () => "workspace",
    listeningEnabled: () => true,
    listeningQuestionKeys: async () => [],
    catalogTopicKeys: async () => [],
    loadEngagement: async () => ({
      engagement: { id: "engagement", brand_id: "brand", organization_id: "org", kind: "brand_study", title: "Air fryers",
        status: (state.status ?? "approved") as "approved", approved_revision: state.approved === undefined ? 2 : state.approved,
        approved_at: null, created_at: "", updated_at: "", revision: 2 },
      revisions: [{ revision: 2, template_key: "brand_study", template_version: 1, provenance: "human", note: null, created_at: "", created_by: null,
        field_sources: {}, answers: { industry: "Air fryers", competitors: "Kitchen Co and Fry House", sensitive_topics: "Recalls in 2025" } }]
    }),
    countTokens: async () => { log.push("count"); return 900; },
    reserveRun: async (args) => {
      log.push("reserve");
      const existing = runs.get(args.idempotency_key);
      if (existing) {
        const state = existing.status === "completed" ? "replay" : existing.status === "failed" ? "failed"
          : existing.status === "outcome_unknown" ? "unknown" : "in_progress";
        return { state, run: run(args.idempotency_key) } as Awaited<ReturnType<BrandOsProposalDeps["reserveRun"]>>;
      }
      runs.set(args.idempotency_key, { status: "reserved", result: null, cost: null });
      return { state: "reserved", run: run(args.idempotency_key) };
    },
    callTool: async () => { log.push("call"); return { input: toolInput, usage, stop_reason: "tool_use" }; },
    completeRun: async ({ run_id, result }) => {
      log.push("complete");
      runs.set(run_id, { status: "completed", result, cost: usage.input_tokens * 3 + usage.output_tokens * 15 });
      return run(run_id);
    },
    failRun: async ({ run_id, error_code, charged }) => {
      log.push(`fail:${error_code}:${typeof charged === "string" ? charged : "usage"}`);
      runs.set(run_id, { status: charged === "unknown" ? "outcome_unknown" : "failed", result: null, cost: null });
      return run(run_id);
    },
    loadRun: async ({ run_id }) => { if (!runs.has(run_id)) throw new BrandOsProposalError("agent_run_not_found", 404); return run(run_id); },
    loadPolicy: async () => ({ revision: 4, category: "", candidate_language: "en", interest_threshold: 0.85, lexicon_terms: ["kitchen co"],
      interests: [{ key: "price", name: "Price", definition: "Existing.", active: true }], topics: [] }),
    savePolicy: async (args) => { log.push("savePolicy"); saved.policy = args; },
    saveStance: async (args) => { log.push("saveStance"); saved.stance = args; return { kept: false }; },
    loadListening: async () => ({ revision: 7, configuration: { questions: [] } }),
    saveListening: async (args) => { log.push("saveListening"); saved.listening = args; },
    ...overrides
  };
  return { deps, log, runs, saved };
}

/** What the estimate showed the person: revision 2, at most the worst case of 900 tokens in. */
const shown = { estimated_revision: 2, accepted_cap_micro_usd: 900 * 3 + 6000 * 15 };

const rejects = (work: Promise<unknown>, code: string) => assert.rejects(work, (error: unknown) =>
  error instanceof BrandOsProposalError && error.code === code, code);

test("the estimate counts tokens, says the worst case, and spends nothing", async () => {
  const { deps, log } = harness();
  const estimate = await estimateBrandOsProposal(scope, deps);
  assert.deepEqual(log, ["count"]);
  assert.equal(estimate.cap_micro_usd, 900 * 3 + 6000 * 15);
  assert.equal(estimate.allowed, true);
  assert.equal(estimate.model, "claude-sonnet-4-6");
  assert.equal((await estimateBrandOsProposal(scope, harness({ costLimit: 1_000 }).deps)).allowed, false);
});

test("before paying, the person is told whether the brand has the category everything else hangs from", async () => {
  // No category yet: it is said, with what the brand was filed under as a starting point for writing one.
  const without = await estimateBrandOsProposal(scope, harness().deps);
  assert.deepEqual([without.brand_has_category, without.category_hint], [false, "Appliances"]);
  assert.equal((await estimateBrandOsProposal(scope, harness({ brandCategoryHint: async () => null }).deps)).category_hint, null);
  // A brand that has one needs no starting point, and none is looked up.
  const withCategory = harness({
    brandCategoryHint: async () => { throw new Error("must not be asked"); },
    loadPolicy: async () => ({ revision: 4, category: "Air fryers", candidate_language: "en", interest_threshold: 0.85, lexicon_terms: [], interests: [], topics: [] })
  });
  const has = await estimateBrandOsProposal(scope, withCategory.deps);
  assert.deepEqual([has.brand_has_category, has.category_hint], [true, null]);
  // A brand with nowhere to apply a proposal is told before the cost is even counted.
  const homeless = harness({ workspaceId: async () => null });
  await rejects(estimateBrandOsProposal(scope, homeless.deps), "engagement_workspace_missing");
  assert.deepEqual(homeless.log, []);
});

test("a brand with no category takes the one the person writes, when the agent's was not accepted", async () => {
  const { deps, log, saved } = harness();
  await runBrandOsProposal({ ...scope, ...shown, idempotency_key: "key-00001" }, deps);
  log.length = 0;
  // Written where the proposal is applied, it goes in with what was ticked, tidied.
  const applied = await applyBrandOsProposal({ ...scope, run_id: "key-00001", category_value: "  Freidoras   de aire ", selection: { topics: ["recalls"] } }, deps);
  assert.deepEqual([applied.category_applied, applied.topics_added], [true, ["recalls"]]);
  assert.equal(saved.policy?.category, "Freidoras de aire");
  // The agent's category, when the person ticks it, is the one that counts.
  const ticked = harness();
  await runBrandOsProposal({ ...scope, ...shown, idempotency_key: "key-00001" }, ticked.deps);
  await applyBrandOsProposal({ ...scope, run_id: "key-00001", category_value: "Something else", selection: { category: true, topics: ["recalls"] } }, ticked.deps);
  assert.equal(ticked.saved.policy?.category, "Air fryers");
  // A brand that already has a category keeps it: this is not where it is changed.
  const settled = harness({ loadPolicy: async () => ({ revision: 4, category: "Small appliances", candidate_language: "en", interest_threshold: 0.85,
    lexicon_terms: [], interests: [], topics: [] }) });
  await runBrandOsProposal({ ...scope, ...shown, idempotency_key: "key-00001" }, settled.deps);
  const kept = await applyBrandOsProposal({ ...scope, run_id: "key-00001", category_value: "Freidoras de aire", selection: { topics: ["recalls"] } }, settled.deps);
  assert.deepEqual([kept.category_applied, settled.saved.policy?.category], [false, "Small appliances"]);
  // Empty, or only spaces, is no category: the person is told, as before, and nothing is written.
  const none = harness();
  await runBrandOsProposal({ ...scope, ...shown, idempotency_key: "key-00001" }, none.deps);
  none.log.length = 0;
  for (const category_value of ["", "   ", null, undefined]) {
    await rejects(applyBrandOsProposal({ ...scope, run_id: "key-00001", category_value, selection: { topics: ["recalls"] } }, none.deps), "engagement_category_required");
  }
  // One too long is refused whole, before the receipt is even read.
  await rejects(applyBrandOsProposal({ ...scope, run_id: "missing", category_value: "x".repeat(161), selection: { topics: ["recalls"] } }, none.deps), "engagement_category_invalid");
  assert.deepEqual(none.log, []);
  assert.equal((await applyBrandOsProposal({ ...scope, run_id: "key-00001", category_value: "x".repeat(160), selection: {} }, none.deps)).category_applied, true);
});

test("the agent only reads a brief whose latest revision a person approved", async () => {
  await rejects(estimateBrandOsProposal(scope, harness({}, { approved: null }).deps), "engagement_not_approved");
  await rejects(runBrandOsProposal({ ...scope, ...shown, idempotency_key: "key-00001" }, harness({}, { approved: 1 }).deps), "engagement_not_approved");
  await rejects(runBrandOsProposal({ ...scope, ...shown, idempotency_key: "key-00001" }, harness({}, { status: "archived" }).deps), "engagement_archived");
});

test("a call is reserved before it is made and settled before it is returned", async () => {
  const { deps, log } = harness();
  const result = await runBrandOsProposal({ ...scope, ...shown, idempotency_key: "key-00001" }, deps);
  assert.deepEqual(log, ["count", "reserve", "call", "complete"]);
  assert.equal(result.replayed, false);
  assert.equal(result.cost_micro_usd, 900 * 3 + 300 * 15);
  assert.equal(result.revision, 2);
  assert.equal(result.proposal.category?.verified, true);
  assert.deepEqual(result.proposal.lexicon_terms.map((item) => item.verified), [true, false]);

  // The same key again: the stored answer comes back and the provider is not called.
  log.length = 0;
  const again = await runBrandOsProposal({ ...scope, ...shown, idempotency_key: "key-00001" }, deps);
  assert.deepEqual(log, ["count", "reserve"]);
  assert.equal(again.replayed, true);
  assert.deepEqual(again.proposal, result.proposal);
});

test("the paid call is for the revision and at most the cost the person was shown", async () => {
  // The brief got a newer approved revision in another tab after the estimate.
  const moved = harness();
  await rejects(runBrandOsProposal({ ...scope, ...shown, estimated_revision: 1, idempotency_key: "key-00001" }, moved.deps), "agent_estimate_stale");
  assert.deepEqual(moved.log, [], "a stale revision is refused before anything is counted or reserved");
  // The same revision would now cost more than was shown.
  const dearer = harness({ countTokens: async () => 5_000 });
  await rejects(runBrandOsProposal({ ...scope, ...shown, idempotency_key: "key-00001" }, dearer.deps), "agent_estimate_stale");
  assert.equal(dearer.log.includes("reserve"), false);
  assert.equal(dearer.log.includes("call"), false);
  // Without an estimate there is no call at all.
  await rejects(runBrandOsProposal({ ...scope, estimated_revision: 2, accepted_cap_micro_usd: 0, idempotency_key: "key-00001" }, harness().deps), "agent_estimate_required");
  // The receipt carries the accepted cost as its own limit.
  const limits: number[] = [];
  const exact = harness();
  const reserve = exact.deps.reserveRun;
  await runBrandOsProposal({ ...scope, ...shown, idempotency_key: "key-00001" }, { ...exact.deps, reserveRun: async (args) => { limits.push(args.limit_micro_usd); return reserve(args); } });
  assert.deepEqual(limits, [shown.accepted_cap_micro_usd]);
});

test("a refused reservation never reaches the provider", async () => {
  for (const [state, code] of [["in_progress", "agent_run_in_progress"], ["failed", "agent_run_failed"]] as const) {
    const { deps, log, runs } = harness();
    runs.set("key-00001", { status: state === "failed" ? "failed" : "reserved", result: null, cost: null });
    await rejects(runBrandOsProposal({ ...scope, ...shown, idempotency_key: "key-00001" }, deps), code);
    assert.equal(log.includes("call"), false);
  }
  const above = harness({ reserveRun: async () => { throw new BrandOsProposalError("agent_cost_above_limit", 422); } });
  await rejects(runBrandOsProposal({ ...scope, ...shown, idempotency_key: "key-00001" }, above.deps), "agent_cost_above_limit");
  assert.equal(above.log.includes("call"), false);
});

test("a call nobody knows the end of is counted at its cap, and asking again with the same key does not pay again", async () => {
  // A timeout: the request may have been served.
  const lost = harness({ callTool: async () => { throw Object.assign(new Error("x"), { code: "anthropic_timeout", charged: "unknown" }); } });
  await rejects(runBrandOsProposal({ ...scope, ...shown, idempotency_key: "key-00001" }, lost.deps), "agent_outcome_unknown");
  assert.deepEqual(lost.log, ["count", "reserve", "fail:anthropic_timeout:unknown"]);
  // The screen, or a retry on its own, sends the same key again: the provider is not called a second time.
  lost.log.length = 0;
  await rejects(runBrandOsProposal({ ...scope, ...shown, idempotency_key: "key-00001" }, lost.deps), "agent_outcome_unknown");
  assert.deepEqual(lost.log, ["count", "reserve"]);
  // An error that says nothing about its cost is not assumed to be free.
  const silent = harness({ callTool: async () => { throw new Error("socket hang up"); } });
  await rejects(runBrandOsProposal({ ...scope, ...shown, idempotency_key: "key-00001" }, silent.deps), "agent_outcome_unknown");
  assert.deepEqual(silent.log, ["count", "reserve", "fail:agent_call_failed:unknown"]);
});

test("a call the provider refused is known to be free, and one that answered badly keeps what it was charged", async () => {
  const refused = harness({ callTool: async () => { throw Object.assign(new Error("x"), { code: "anthropic_rejected", charged: "none" }); } });
  await rejects(runBrandOsProposal({ ...scope, ...shown, idempotency_key: "key-00001" }, refused.deps), "agent_call_failed");
  assert.deepEqual(refused.log, ["count", "reserve", "fail:anthropic_rejected:none"]);

  const failures: Array<{ charged: unknown; error_code: string }> = [];
  const cut = harness({
    callTool: async () => ({ input: null, usage, stop_reason: "max_tokens" }),
    failRun: async (args) => { failures.push({ error_code: args.error_code, charged: args.charged }); return {} as never; }
  });
  await rejects(runBrandOsProposal({ ...scope, ...shown, idempotency_key: "key-00002" }, cut.deps), "agent_answer_invalid");
  assert.deepEqual(failures, [{ error_code: "agent_answer_invalid", charged: usage }]);
});

test("an answer that was paid for and could not be stored keeps its real cost", async () => {
  const failures: Array<{ charged: unknown; error_code: string }> = [];
  const { deps, log } = harness({
    completeRun: async () => { throw new Error("database gone"); },
    failRun: async (args) => { failures.push({ error_code: args.error_code, charged: args.charged }); return {} as never; }
  });
  await rejects(runBrandOsProposal({ ...scope, ...shown, idempotency_key: "key-00001" }, deps), "agent_settle_failed");
  assert.deepEqual(log, ["count", "reserve", "call"]);
  assert.deepEqual(failures, [{ error_code: "agent_settle_failed", charged: usage }]);
});

test("applying writes only what was ticked and verified, read from the receipt", async () => {
  const { deps, log, saved } = harness();
  await runBrandOsProposal({ ...scope, ...shown, idempotency_key: "key-00001" }, deps);
  log.length = 0;
  const applied = await applyBrandOsProposal({ ...scope, run_id: "key-00001",
    selection: { category: true, lexicon_terms: ["Kitchen Co", "Ninja"], topics: ["recalls", "price"], questions: ["stance"] } }, deps);
  assert.deepEqual(log, ["savePolicy", "saveListening"]);
  // "Kitchen Co" was already a word of the brand; "Ninja" was not verified; "price" already exists as a topic.
  assert.deepEqual(applied, { category_applied: true, lexicon_added: 0, lexicon_known: ["Kitchen Co"], lexicon_no_room: [],
    topics_added: ["recalls"], topics_skipped: ["price"], questions_added: ["stance"], questions_skipped: [], questions_error: null,
    stance_applied: null, stance_kept: false, stance_error: null });
  assert.equal(saved.policy?.expected_revision, 4);
  assert.equal(saved.policy?.category, "Air fryers");
  assert.deepEqual(saved.policy?.lexicon_terms, ["kitchen co"]);
  assert.deepEqual(saved.policy?.interests.map((interest) => interest.key), ["price", "recalls"]);
  assert.equal(saved.listening?.expected_revision, 7);
  assert.deepEqual(saved.listening?.questions.map((question) => [question.key, question.origin, question.human_locked, question.active]), [["stance", "agent", false, true]]);
});

test("a word that does not fit in what a brand can hold is named, apart from the ones it already had", async () => {
  const full = Array.from({ length: 256 }, (_, index) => `word ${index}`);
  const { deps, saved } = harness({ loadPolicy: async () => ({ revision: 4, category: "Air fryers", candidate_language: "en", interest_threshold: 0.85,
    lexicon_terms: full, interests: [], topics: [] }) });
  await runBrandOsProposal({ ...scope, ...shown, idempotency_key: "key-00001" }, deps);
  const applied = await applyBrandOsProposal({ ...scope, run_id: "key-00001",
    selection: { category: false, lexicon_terms: ["Kitchen Co"], topics: [], questions: [] } }, deps);
  assert.deepEqual([applied.lexicon_added, applied.lexicon_known, applied.lexicon_no_room], [0, [], ["Kitchen Co"]]);
  // Nothing new fits, so nothing is written.
  assert.equal(saved.policy, undefined);
});

test("a topic that would take the key of a question the brand already asks is skipped before anything is written", async () => {
  // Listening can be off, or unreadable: the stored question keys are checked all the same.
  const { deps, log, saved } = harness({ listeningQuestionKeys: async () => ["recalls"], listeningEnabled: () => false,
    // The brand already has its category, so a topic alone could be applied.
    loadPolicy: async () => ({ revision: 4, category: "Small appliances", candidate_language: "en", interest_threshold: 0.85, lexicon_terms: ["kitchen co"],
      interests: [{ key: "price", name: "Price", definition: "Existing.", active: true }], topics: [] }) });
  await runBrandOsProposal({ ...scope, ...shown, idempotency_key: "key-00001" }, deps);
  log.length = 0;
  const onlyTheClash = await applyBrandOsProposal({ ...scope, run_id: "key-00001", selection: { topics: ["recalls"] } }, deps);
  assert.deepEqual(log, [], "nothing is saved when the only topic clashes");
  assert.deepEqual([onlyTheClash.topics_added, onlyTheClash.topics_skipped], [[], ["recalls"]]);
  const withCategory = await applyBrandOsProposal({ ...scope, run_id: "key-00001", selection: { category: true, topics: ["recalls"] } }, deps);
  assert.deepEqual(saved.policy?.interests.map((interest) => interest.key), ["price"], "the clashing topic never reaches the policy");
  assert.deepEqual([withCategory.category_applied, withCategory.topics_skipped], [true, ["recalls"]]);
});

test("a proposal is not applied once the brief has a newer revision or is no longer approved", async () => {
  const state: { approved?: number | null; status?: string } = {};
  const { deps, log } = harness({}, state);
  await runBrandOsProposal({ ...scope, ...shown, idempotency_key: "key-00001" }, deps);
  log.length = 0;
  // Someone saved a newer revision, which is not approved yet: the old proposal read another brief.
  const moved: typeof deps = { ...deps, loadEngagement: async (args) => {
    const loaded = await deps.loadEngagement(args);
    return { engagement: { ...loaded.engagement, revision: 3 }, revisions: [{ ...loaded.revisions[0]!, revision: 3 }, ...loaded.revisions] };
  } };
  await rejects(applyBrandOsProposal({ ...scope, run_id: "key-00001", selection: { category: true } }, moved), "agent_proposal_stale");
  const unapproved: typeof deps = { ...deps, loadEngagement: async (args) => {
    const loaded = await deps.loadEngagement(args);
    return { ...loaded, engagement: { ...loaded.engagement, approved_revision: null } };
  } };
  await rejects(applyBrandOsProposal({ ...scope, run_id: "key-00001", selection: { category: true } }, unapproved), "agent_proposal_stale");
  assert.deepEqual(log, [], "nothing is written for a stale proposal");
});

test("a topic whose key already names a topic in any map of the brand is skipped, and the rest is still applied", async () => {
  const asked: string[][] = [];
  const { deps, saved } = harness({ catalogTopicKeys: async (_workspace, candidates) => { asked.push(candidates); return ["recalls"]; } });
  await runBrandOsProposal({ ...scope, ...shown, idempotency_key: "key-00001" }, deps);
  const applied = await applyBrandOsProposal({ ...scope, run_id: "key-00001", selection: { category: true, topics: ["recalls"], questions: ["stance"] } }, deps);
  assert.deepEqual(asked, [["recalls"]]);
  assert.deepEqual(saved.policy?.interests.map((interest) => interest.key), ["price"]);
  assert.deepEqual([applied.category_applied, applied.topics_added, applied.topics_skipped, applied.questions_added], [true, [], ["recalls"], ["stance"]]);
});

test("without a category nothing else is applied, and the person is told before anything is written", async () => {
  // The brand has no category yet (the harness's policy), and the person unticked the proposed one.
  const { deps, log } = harness();
  await runBrandOsProposal({ ...scope, ...shown, idempotency_key: "key-00001" }, deps);
  log.length = 0;
  for (const selection of [{ topics: ["recalls"] }, { lexicon_terms: ["Kitchen Co"] }, { questions: ["stance"] }]) {
    await rejects(applyBrandOsProposal({ ...scope, run_id: "key-00001", selection }, deps), "engagement_category_required");
  }
  assert.deepEqual(log, []);
  // With the category ticked, or already set on the brand, the rest goes through.
  assert.deepEqual((await applyBrandOsProposal({ ...scope, run_id: "key-00001", selection: { category: true, topics: ["recalls"] } }, deps)).topics_added, ["recalls"]);
  const withCategory = harness({ loadPolicy: async () => ({ revision: 4, category: "Air fryers", candidate_language: "en", interest_threshold: 0.85,
    lexicon_terms: [], interests: [], topics: [] }) });
  await runBrandOsProposal({ ...scope, ...shown, idempotency_key: "key-00001" }, withCategory.deps);
  assert.deepEqual((await applyBrandOsProposal({ ...scope, run_id: "key-00001", selection: { topics: ["recalls"] } }, withCategory.deps)).topics_added, ["recalls"]);
});

test("applying twice at the same moment says what was already there instead of failing", async () => {
  // The second click reads the policy before the first one saved: the writer refuses it once, and reading again shows the first one's work.
  let reads = 0, saves = 0;
  const first = { revision: 4, category: "", candidate_language: "en" as const, interest_threshold: 0.85, lexicon_terms: [], interests: [], topics: [] };
  const afterTheOther = { ...first, revision: 5, category: "Air fryers", interests: [{ key: "recalls", name: "Recalls", definition: "Recalls and overheating.", active: true }] };
  const { deps } = harness({
    loadPolicy: async () => (reads++ === 0 ? first : afterTheOther),
    savePolicy: async () => { saves += 1; throw Object.assign(new Error("x"), { code: "study_policy_conflict" }); }
  });
  await runBrandOsProposal({ ...scope, ...shown, idempotency_key: "key-00001" }, deps);
  const applied = await applyBrandOsProposal({ ...scope, run_id: "key-00001", selection: { category: true, topics: ["recalls"] } }, deps);
  assert.deepEqual([reads, saves], [2, 1], "one refused save, one fresh read, and nothing left to write");
  assert.deepEqual([applied.category_applied, applied.topics_added, applied.topics_skipped], [false, [], ["recalls"]]);
  // A conflict that repeats is a real one, and it is not swallowed.
  const stuck = harness({ savePolicy: async () => { throw Object.assign(new Error("x"), { code: "study_policy_conflict" }); } });
  await runBrandOsProposal({ ...scope, ...shown, idempotency_key: "key-00001" }, stuck.deps);
  await assert.rejects(applyBrandOsProposal({ ...scope, run_id: "key-00001", selection: { category: true } }, stuck.deps), (error: unknown) =>
    (error as { code?: string }).code === "study_policy_conflict");
});

test("applying nothing writes nothing, and a receipt of another engagement is not found", async () => {
  const { deps, log } = harness();
  await runBrandOsProposal({ ...scope, ...shown, idempotency_key: "key-00001" }, deps);
  log.length = 0;
  const applied = await applyBrandOsProposal({ ...scope, run_id: "key-00001", selection: {} }, deps);
  assert.deepEqual(log, []);
  assert.deepEqual(applied.topics_added, []);
  await rejects(applyBrandOsProposal({ ...scope, engagement_id: "other", run_id: "key-00001", selection: { category: true } }, deps), "agent_run_not_found");
  await rejects(applyBrandOsProposal({ ...scope, run_id: "missing", selection: {} }, deps), "agent_run_not_found");
});

test("if the questions cannot be saved, the rest stays saved and the reason is given", async () => {
  const off = harness({ listeningEnabled: () => false });
  await runBrandOsProposal({ ...scope, ...shown, idempotency_key: "key-00001" }, off.deps);
  const skipped = await applyBrandOsProposal({ ...scope, run_id: "key-00001", selection: { category: true, topics: ["recalls"], questions: ["stance"] } }, off.deps);
  assert.deepEqual([skipped.topics_added, skipped.questions_skipped, skipped.questions_error], [["recalls"], ["stance"], "listening_not_enabled"]);
  assert.equal(off.log.includes("saveListening"), false);

  const failing = harness({ saveListening: async () => { throw Object.assign(new Error("x"), { code: "listening_lexicon_required" }); } });
  await runBrandOsProposal({ ...scope, ...shown, idempotency_key: "key-00001" }, failing.deps);
  const partial = await applyBrandOsProposal({ ...scope, run_id: "key-00001", selection: { category: true, questions: ["stance"] } }, failing.deps);
  assert.deepEqual([partial.category_applied, partial.questions_added, partial.questions_error], [true, [], "listening_lexicon_required"]);
});

const withStance = (stance: Record<string, unknown>) => ({ callTool: async () => ({ input: { ...toolInput, stance }, usage, stop_reason: "tool_use" }) });

test("how the subject is talked about is written as the agent's proposal, only when ticked, and needs nothing else", async () => {
  const { deps, log, saved } = harness(withStance({ kind: "position", source_field: "sensitive_topics", quote: "Recalls in 2025" }));
  const proposed = await runBrandOsProposal({ ...scope, ...shown, idempotency_key: "key-00021" }, deps);
  assert.deepEqual(proposed.proposal.stance, { kind: "position", source_field: "sensitive_topics", quote: "Recalls in 2025", verified: true });
  log.length = 0;
  // Not ticked: nothing about it is written, whatever else is.
  const without = await applyBrandOsProposal({ ...scope, run_id: "key-00021", selection: { category: true } }, deps);
  assert.deepEqual([without.stance_applied, without.stance_kept, without.stance_error], [null, false, null]);
  assert.equal(log.includes("saveStance"), false);
  // Ticked alone: it is written even though nothing else is, and the settings of the brand are not saved again.
  log.length = 0;
  const alone = await applyBrandOsProposal({ ...scope, run_id: "key-00021", selection: { stance: true } }, deps);
  assert.deepEqual(log, ["saveStance"]);
  assert.deepEqual(saved.stance, { actor_user_id: "actor", workspace_id: "workspace", stance_kind: "position" });
  assert.deepEqual([alone.stance_applied, alone.stance_kept, alone.stance_error], ["position", false, null]);
});

test("a stance whose quote is not in the brief is never written, and one a person had set is said to stay", async () => {
  const unverified = harness(withStance({ kind: "position", source_field: "sensitive_topics", quote: "People oppose the plant" }));
  await runBrandOsProposal({ ...scope, ...shown, idempotency_key: "key-00022" }, unverified.deps);
  unverified.log.length = 0;
  const refused = await applyBrandOsProposal({ ...scope, run_id: "key-00022", selection: { stance: true } }, unverified.deps);
  assert.equal(unverified.log.includes("saveStance"), false);
  assert.equal(refused.stance_applied, null);

  // A kind the study settings do not know is dropped when the answer is read.
  const unknown = harness(withStance({ kind: "debate", source_field: "sensitive_topics", quote: "Recalls in 2025" }));
  assert.equal((await runBrandOsProposal({ ...scope, ...shown, idempotency_key: "key-00023" }, unknown.deps)).proposal.stance, null);

  const human = harness({ ...withStance({ kind: "position", source_field: "sensitive_topics", quote: "Recalls in 2025" }),
    saveStance: async () => ({ kept: true }) });
  await runBrandOsProposal({ ...scope, ...shown, idempotency_key: "key-00024" }, human.deps);
  const kept = await applyBrandOsProposal({ ...scope, run_id: "key-00024", selection: { stance: true } }, human.deps);
  assert.deepEqual([kept.stance_applied, kept.stance_kept, kept.stance_error], [null, true, null]);
});

test("if the stance cannot be saved, the rest stays saved and the reason is given", async () => {
  const { deps, log } = harness({ ...withStance({ kind: "position", source_field: "sensitive_topics", quote: "Recalls in 2025" }),
    saveStance: async () => { throw Object.assign(new Error("study_stance_invalid"), { status: 422 }); } });
  await runBrandOsProposal({ ...scope, ...shown, idempotency_key: "key-00025" }, deps);
  log.length = 0;
  const applied = await applyBrandOsProposal({ ...scope, run_id: "key-00025", selection: { category: true, stance: true, topics: ["recalls"] } }, deps);
  assert.deepEqual(log, ["savePolicy"]);
  assert.equal(applied.category_applied, true);
  assert.deepEqual(applied.topics_added, ["recalls"]);
  assert.deepEqual([applied.stance_applied, applied.stance_kept, applied.stance_error], [null, false, "study_stance_invalid"]);
});
