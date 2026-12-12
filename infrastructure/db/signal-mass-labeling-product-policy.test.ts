import assert from "node:assert/strict";
import test from "node:test";
import { enableMassLabelingProductV2, MASS_LABELING_PAUSED_ERRORS_V2 } from "./signal-mass-labeling-product";

type Call = { sql: string; params: unknown[] };
const workspace_id = "00000000-0000-4000-8000-000000000002", actor_user_id = "00000000-0000-4000-8000-000000000009";
const organization_id = "00000000-0000-4000-8000-00000000000a", prior = "00000000-0000-4000-8000-00000000000b";
const configuration = { contract_version: "mass-labeling-jev-v2", provider: "typesafe", model: "jev-1.13.0" };
const capabilities = [{ workspace_status: "active", brand_status: "active", organization_status: "active", brand_same_organization: true, actor_status: "active",
  user_type: "noisia_internal", primary_role: "noisia_admin", same_organization: true, brand_access_level: "admin" }];

/** A database that answers what the step reads: the organization, its active policy, the person, and the classifier's action in that policy. */
function fake(action: { max_execution_micro_usd: string | null } | null, internal = false) {
  const calls: Call[] = [];
  const query = async (sql: string, params: unknown[] = []) => {
    calls.push({ sql, params });
    const rows = sql.includes("SELECT organization_id FROM signal_workspaces") ? [{ organization_id }]
      : sql.includes("FROM signal_processing_policy_versions") && sql.includes("status='active'") && sql.startsWith("SELECT id,budget_timezone") ? [{ id: prior, budget_timezone: "UTC" }]
      : sql.includes("brand_same_organization") ? capabilities
      : sql.includes("FROM signal_processing_policy_actions WHERE policy_version_id=$1 AND action='mass_labeling_jev'")
        ? action ? [{ provider: "typesafe", model: "jev-1.13.0", configuration, ...action }] : []
      : sql.includes("FROM users WHERE id=$1 AND status='active' AND user_type='noisia_internal'") ? internal ? [{ "?column?": 1 }] : []
      // Nothing of the organization is in flight: a paused run has no call waiting for an answer.
      : sql.includes(") pending") ? [{ pending: false }]
      : sql.includes("labeling_runs,") ? [{ labeling_runs: 0, labeling_calls: 0, unapplied_raw: 0, embedding_runs: 0 }]
      : [];
    return { rows, rowCount: rows.length };
  };
  return { calls, database: { query, connect: async () => ({ query, release: () => undefined }) } as never };
}
const wrote = (calls: Call[]) => calls.filter(call => /^(INSERT INTO signal_processing_policy|UPDATE signal_processing_policy)/u.test(call.sql.trim()));

test("an internal operator goes on with a paused classification: a policy that leaves its ceiling open asks for no new version, whatever the run's new ceiling", async () => {
  const { calls, database } = fake({ max_execution_micro_usd: null });
  const result = await enableMassLabelingProductV2({ database, workspace_id, actor_user_id, cap_micro_usd: 150_000_000 });
  assert.equal(result.policy_id, prior);
  assert.deepEqual(wrote(calls), [], "the policy is not touched");
  assert.equal(calls.some(call => call.sql.includes("user_type='noisia_internal'")), false, "nobody is asked to be of the team");
});

test("a policy written with a ceiling of its own is replaced, by the team, with one that leaves it open; the run's ceiling is the one that pauses", async () => {
  // Below the ceiling the run needs: it has to change, and only the team writes a policy.
  await assert.rejects(enableMassLabelingProductV2({ database: fake({ max_execution_micro_usd: "500000" }).database, workspace_id, actor_user_id, cap_micro_usd: 5_000_000 }),
    /mass_labeling_policy_internal_only/u);
  const { calls, database } = fake({ max_execution_micro_usd: "500000" }, true);
  const result = await enableMassLabelingProductV2({ database, workspace_id, actor_user_id, cap_micro_usd: 5_000_000 });
  assert.notEqual(result.policy_id, prior);
  const action = calls.find(call => call.sql.includes("VALUES($1,'mass_labeling_jev'"))!;
  assert.match(action.sql, /\$3,NULL,false\)/u, "the new version leaves the policy's own ceiling open");
  assert.equal(action.params.includes(5_000_000), false, "the run's ceiling is not copied into the policy");
  // A ceiling the old policy already covers changes nothing.
  const covered = fake({ max_execution_micro_usd: "9000000" });
  assert.equal((await enableMassLabelingProductV2({ database: covered.database, workspace_id, actor_user_id, cap_micro_usd: 5_000_000 })).policy_id, prior);
  assert.deepEqual(wrote(covered.calls), []);
});

test("a run that stops at its own ceiling or at the budget of the day is paused; anything else is a failure", () => {
  assert.equal(MASS_LABELING_PAUSED_ERRORS_V2.get("labeling_cap_exhausted"), "ceiling");
  assert.equal(MASS_LABELING_PAUSED_ERRORS_V2.get("labeling_daily_cap_exhausted"), "daily");
  assert.equal(MASS_LABELING_PAUSED_ERRORS_V2.has("labeling_preparation_changed"), false);
});
