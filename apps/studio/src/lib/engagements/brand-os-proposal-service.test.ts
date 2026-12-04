import assert from "node:assert/strict";
import test from "node:test";

import {
  applyBrandOsProposal, BrandOsProposalError, estimateBrandOsProposal, runBrandOsProposal, type BrandOsProposalDeps
} from "./brand-os-proposal-service";

const scope = { actor_user_id: "actor", brand_id: "brand", engagement_id: "engagement" };
const usage = { input_tokens: 900, output_tokens: 300 };
const toolInput = {
  category: { value: "Air fryers", source_field: "industry", quote: "Air fryers" },
  lexicon_terms: [{ term: "Kitchen Co", source_field: "competitors", quote: "Kitchen Co" }, { term: "Ninja", source_field: "competitors", quote: "Ninja leads" }],
  topics: [{ key: "recalls", name: "Recalls", definition: "Recalls and overheating.", source_field: "sensitive_topics", quote: "Recalls" },
    { key: "price", name: "Price", definition: "Price talk.", source_field: "industry", quote: "Air fryers" }],
  questions: [{ key: "stance", text: "Wants one?", scope: "all", source_field: "industry", quote: "Air fryers",
    options: [{ key: "yes", definition: "Wants one." }, { key: "no", definition: "Does not." }] }]
};

function harness(overrides: Partial<BrandOsProposalDeps> = {}, state: { approved?: number | null; status?: string } = {}) {
  const log: string[] = [];
  const runs = new Map<string, { status: string; result: Record<string, unknown> | null; cost: number | null }>();
  const run = (id: string) => ({
    id, kind: "brief_to_brand_os" as const, brand_id: "brand", engagement_id: "engagement", transcript_id: null, model: "claude-sonnet-4-6",
    estimated_input_tokens: 900, max_output_tokens: 4096, cap_micro_usd: 64_140, status: runs.get(id)!.status as "reserved",
    input_tokens: usage.input_tokens, output_tokens: usage.output_tokens, cost_micro_usd: runs.get(id)!.cost, result: runs.get(id)!.result,
    error_code: null, created_at: "2026-12-04T00:00:00.000Z", completed_at: null
  });
  const saved: { policy?: Parameters<BrandOsProposalDeps["savePolicy"]>[0]; listening?: Parameters<BrandOsProposalDeps["saveListening"]>[0] } = {};
  const deps: BrandOsProposalDeps = {
    labels: { field: (key) => key, option: (_field, option) => option, kind: (kind) => kind },
    costLimit: 500_000,
    costCap: ({ input_tokens, max_output_tokens }) => input_tokens * 3 + max_output_tokens * 15,
    brandName: async () => "Crisp",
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
      if (existing) return { state: existing.status === "completed" ? "replay" : existing.status === "failed" ? "failed" : "in_progress", run: run(args.idempotency_key) };
      runs.set(args.idempotency_key, { status: "reserved", result: null, cost: null });
      return { state: "reserved", run: run(args.idempotency_key) };
    },
    callTool: async () => { log.push("call"); return { input: toolInput, usage, stop_reason: "tool_use" }; },
    completeRun: async ({ run_id, result }) => {
      log.push("complete");
      runs.set(run_id, { status: "completed", result, cost: usage.input_tokens * 3 + usage.output_tokens * 15 });
      return run(run_id);
    },
    failRun: async ({ run_id, error_code }) => { log.push(`fail:${error_code}`); runs.set(run_id, { status: "failed", result: null, cost: null }); return run(run_id); },
    loadRun: async ({ run_id }) => { if (!runs.has(run_id)) throw new BrandOsProposalError("agent_run_not_found", 404); return run(run_id); },
    loadPolicy: async () => ({ revision: 4, category: "", candidate_language: "en", interest_threshold: 0.85, lexicon_terms: ["kitchen co"],
      interests: [{ key: "price", name: "Price", definition: "Existing.", active: true }], topics: [] }),
    savePolicy: async (args) => { log.push("savePolicy"); saved.policy = args; },
    loadListening: async () => ({ revision: 7, configuration: { questions: [] } }),
    saveListening: async (args) => { log.push("saveListening"); saved.listening = args; },
    ...overrides
  };
  return { deps, log, runs, saved };
}

/** What the estimate showed the person: revision 2, at most the worst case of 900 tokens in. */
const shown = { estimated_revision: 2, accepted_cap_micro_usd: 900 * 3 + 4096 * 15 };

const rejects = (work: Promise<unknown>, code: string) => assert.rejects(work, (error: unknown) =>
  error instanceof BrandOsProposalError && error.code === code, code);

test("the estimate counts tokens, says the worst case, and spends nothing", async () => {
  const { deps, log } = harness();
  const estimate = await estimateBrandOsProposal(scope, deps);
  assert.deepEqual(log, ["count"]);
  assert.equal(estimate.cap_micro_usd, 900 * 3 + 4096 * 15);
  assert.equal(estimate.allowed, true);
  assert.equal(estimate.model, "claude-sonnet-4-6");
  assert.equal((await estimateBrandOsProposal(scope, harness({ costLimit: 1_000 }).deps)).allowed, false);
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

test("a call that fails, or answers with nothing usable, closes its receipt and keeps what was charged", async () => {
  const broken = harness({ callTool: async () => { throw Object.assign(new Error("x"), { code: "anthropic_timeout", usage: null }); } });
  await rejects(runBrandOsProposal({ ...scope, ...shown, idempotency_key: "key-00001" }, broken.deps), "agent_call_failed");
  assert.deepEqual(broken.log, ["count", "reserve", "fail:anthropic_timeout"]);

  const failures: Array<{ error_code: string; usage?: unknown }> = [];
  const cut = harness({
    callTool: async () => ({ input: null, usage, stop_reason: "max_tokens" }),
    failRun: async (args) => { failures.push(args); return {} as never; }
  });
  await rejects(runBrandOsProposal({ ...scope, ...shown, idempotency_key: "key-00002" }, cut.deps), "agent_answer_invalid");
  assert.deepEqual(failures, [{ actor_user_id: "actor", run_id: "key-00002", error_code: "agent_answer_invalid", usage }]);
});

test("applying writes only what was ticked and verified, read from the receipt", async () => {
  const { deps, log, saved } = harness();
  await runBrandOsProposal({ ...scope, ...shown, idempotency_key: "key-00001" }, deps);
  log.length = 0;
  const applied = await applyBrandOsProposal({ ...scope, run_id: "key-00001",
    selection: { category: true, lexicon_terms: ["Kitchen Co", "Ninja"], topics: ["recalls", "price"], questions: ["stance"] } }, deps);
  assert.deepEqual(log, ["savePolicy", "saveListening"]);
  // "Kitchen Co" was already a word of the brand; "Ninja" was not verified; "price" already exists as a topic.
  assert.deepEqual(applied, { category_applied: true, lexicon_added: 0, topics_added: ["recalls"], topics_skipped: ["price"],
    questions_added: ["stance"], questions_skipped: [], questions_error: null });
  assert.equal(saved.policy?.expected_revision, 4);
  assert.equal(saved.policy?.category, "Air fryers");
  assert.deepEqual(saved.policy?.lexicon_terms, ["kitchen co"]);
  assert.deepEqual(saved.policy?.interests.map((interest) => interest.key), ["price", "recalls"]);
  assert.equal(saved.listening?.expected_revision, 7);
  assert.deepEqual(saved.listening?.questions.map((question) => [question.key, question.origin, question.human_locked, question.active]), [["stance", "agent", false, true]]);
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
