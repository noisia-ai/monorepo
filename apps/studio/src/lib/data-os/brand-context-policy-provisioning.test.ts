import { createRequire } from "node:module";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { provisionBrandContextPolicyAfterCreationV1 } from "./brand-context-policy-provisioning";

const args = { brandId: "10000000-0000-4000-8000-000000000001", workspaceId: "10000000-0000-4000-8000-000000000002",
  actor: { id: "10000000-0000-4000-8000-000000000003", userType: "noisia_internal", organizationId: null }, enabled: true };
const database = {} as NonNullable<Parameters<typeof provisionBrandContextPolicyAfterCreationV1>[1]>["database"];

test("committed creation passes only server scope and configuration to policy provisioning, including retries", async () => {
  const calls: unknown[] = [];
  for (const status of ["provisioned", "existing_policy", "configuration_required"] as const) {
    const value = await provisionBrandContextPolicyAfterCreationV1(args, { database, provision: async input => {
      calls.push(input); return { contract_version: "brand-context-policy-provisioning-v1", status };
    } });
    assert.deepEqual(value, { contract_version: "brand-context-policy-provisioning-v1", status });
  }
  assert.deepEqual(calls, Array.from({ length: 3 }, () => ({ database, workspace_id: args.workspaceId,
    brand_id: args.brandId, initiator_user_id: args.actor.id })));
});

test("client creation cannot initiate or inspect processing policy", async () => {
  let called = false;
  const value = await provisionBrandContextPolicyAfterCreationV1({ ...args, actor: { ...args.actor, userType: "client" } }, {
    database, provision: async input => {
      called = true;
      assert.deepEqual(input, { database, workspace_id: args.workspaceId, brand_id: args.brandId, initiator_user_id: args.actor.id });
      return { contract_version: "brand-context-policy-provisioning-v1", status: "provisioned" };
    }
  });
  assert.equal(called, false);
  assert.deepEqual(JSON.parse(JSON.stringify({ brand_context_policy: value })), {});
});

test("unknown actor types and inactive brands never call provisioning", async () => {
  for (const input of [{ ...args, actor: { ...args.actor, userType: "unknown" } }, { ...args, enabled: false }]) {
    const value = await provisionBrandContextPolicyAfterCreationV1(input, { database,
      provision: async () => { throw new Error("must not call DB"); } });
    assert.equal(value?.status, "not_eligible");
  }
});

test("provisioning failure is sanitized and cannot turn committed brand creation into a rejected save", async () => {
  const value = await provisionBrandContextPolicyAfterCreationV1(args, { database,
    provision: async () => { throw new Error("private SQL credentials and provider configuration"); } });
  assert.deepEqual(value, { contract_version: "brand-context-policy-provisioning-v1", status: "unavailable" });
  assert.doesNotMatch(JSON.stringify(value), /private|SQL|credentials|provider/u);
});

test("POST brands provisions after creation commit, preserves 201/replay and never takes policy fields from the browser", async () => {
  const route = await readFile(new URL("./brand-creation-service.ts", import.meta.url), "utf8");
  const boundary = route.indexOf("const processingPolicy = await provisionBrandContextPolicyAfterCreationV1(");
  assert.ok(boundary > route.indexOf("return { brand: createdBrand, signalWorkspace, replayed: false };"));
  const hook = route.slice(boundary, route.indexOf("const preparation =", boundary));
  assert.match(hook, /brandId: created\.brand\.id/u);
  assert.match(hook, /workspaceId: created\.signalWorkspace\.id/u);
  assert.match(hook, /actor: actor/u);
  assert.doesNotMatch(hook, /rawInput|parsed\.data|replayed|env|cap|policy_version/u);
  assert.match(route.slice(boundary), /brand_context_policy: processingPolicy/u);
  assert.match(route.slice(boundary), /replayed: created\.replayed[\s\S]{0,50}status: 201/u);
});

test("a client edit only reconciles sources and never returns internal preparation or recovery data", async t => {
  const previous = process.env.DATABASE_URL;
  process.env.DATABASE_URL = "postgresql://localhost/unused";
  t.after(() => {
    if (previous === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = previous;
  });
  const load = createRequire(import.meta.url);
  function replaceModule(name: string, overrides: Record<string, unknown>) {
    const original = load(name);
    const cached = load.cache[load.resolve(name)]!;
    cached.exports = { ...original, ...overrides };
    t.after(() => { cached.exports = original; });
  }
  const actor = { ...args.actor, userType: "client", primaryRole: "client_admin" };
  let reconciled = 0, reads = 0, failed = false;
  replaceModule("@/lib/db", { pool: { query: async () => ({ rows: [{workspace_id: args.workspaceId}], rowCount: 1 }) } });
  replaceModule("@noisia/db", {
    signalSemanticContextProposalRuntimeConfigurationFromEnvV1: () => ({}),
    reconcileSignalBrandContextSourceV1: async () => {
      if (failed) throw Object.assign(new Error("private"), {code: "processing_private_state"});
      reconciled++;
      return { state: "updated" };
    },
    loadSignalBrandContextPreparationV1: async () => {
      reads++;
      return { current: { semantic_run_id: "private", prototype_run_id: "private", exceptions: 8 } };
    }
  });
  replaceModule("@/app/api/data-os/signal/[workspaceId]/topics/_lib", {
    loadSignalWorkspaceContextForTopics: async () => ({ session: { appUser: actor } })
  });
  const service = load("./signal-brand-context-preparation");
  const edit = () => service.ensureBrandContextAfterCommittedMutationV1({
    actor, brandId: args.brandId, fallbackIdempotencyKey: args.brandId
  });
  assert.deepEqual(await edit(), { preparation: null, advancement: [], error_code: null });
  assert.equal(reconciled, 1);
  assert.equal(reads, 0);
  failed = true;
  assert.deepEqual(await edit(), { preparation: null, advancement: [], error_code: "brand_context_reconciliation_unavailable" });
  const { POST } = load("@/app/api/data-os/signal/[workspaceId]/semantic-context/reconcile/route");
  const response = await POST(new Request("https://studio.invalid/api/reconcile", {
    method: "POST", headers: { "Idempotency-Key": args.workspaceId, "Content-Type": "application/json" },
    body: JSON.stringify({ reason: "terminal_provider_run", expected_generation_key: "synthetic",
      preparation: { idempotency_key: args.workspaceId } })
  }), { params: Promise.resolve({ workspaceId: args.workspaceId }) });
  assert.equal(response.status, 403);
  assert.deepEqual(await response.json(), { error: "forbidden" });
});
