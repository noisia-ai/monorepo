import assert from "node:assert/strict";
import test from "node:test";
import { continueSignalListeningCycleForWorkspaceV1, getSignalListeningCycleStateV1 } from "./signal-listening-cycle";
import { readFileSync } from "node:fs";
import path from "node:path";
import { SIGNAL_LISTENING_LAST_RUN_SQL_V1 } from "./signal-listening-configuration";
import { SIGNAL_LISTENING_CYCLE_CEILING_MICRO_USD_V1 } from "./signal-spend-ceiling";

type Call = { sql: string; params: unknown[] };
const workspace_id = "00000000-0000-4000-8000-000000000002", actor_user_id = "00000000-0000-4000-8000-000000000009";
const cycle_id = "00000000-0000-4000-8000-00000000000c";
const person = (change: Record<string, unknown> = {}) => [{ workspace_status: "active", brand_status: "active", organization_status: "active", brand_same_organization: true,
  actor_status: "active", user_type: "noisia_internal", primary_role: "noisia_admin", same_organization: true, brand_access_level: null, ...change }];
function fake(answer: (call: Call) => unknown[] | undefined, who = person()) {
  const calls: Call[] = [];
  const query = async (sql: string, params: unknown[] = []) => {
    calls.push({ sql, params });
    const given = sql.includes("brand_same_organization") ? who : answer({ sql, params });
    return { rows: given ?? [], rowCount: given?.length ?? 0 };
  };
  return { calls, database: { query, connect: async () => ({ query, release: () => undefined }) } as never };
}
const map = (call: Call) => call.sql.includes("FROM signal_mass_labeling_maps") || call.sql.includes("map.root_count") ? [{ map_id: "00000000-0000-4000-8000-000000000003", roots: 5 }] : undefined;

test("the screen of the topic loop says whether one can start now, under which ceiling, and what the last one spent", async () => {
  const latest = { id: cycle_id, status: "completed", paused: false, rounds: 4, spent_micro_usd: 5_270_000, cap_micro_usd: 10_000_000, stop_reason: "map_unchanged",
    error_code: null, created_at: "2026-01-10 10:00:00+00", completed_at: "2026-01-10 11:00:00+00" };
  const { calls, database } = fake(call => map(call) ?? (call.sql.includes("FROM signal_listening_cycles cycle") ? [latest] : undefined));
  const state = await getSignalListeningCycleStateV1({ database, workspace_id, actor_user_id });
  assert.deepEqual(state, { contract_version: "signal-listening-cycle-state-v1", workspace_id, can_run: true, blocked: null,
    ceiling_micro_usd: SIGNAL_LISTENING_CYCLE_CEILING_MICRO_USD_V1, latest });
  // The last loop is read inside the workspace, and "paused" is the loop that reached its ceiling, nothing else.
  const read = calls.find(call => call.sql.includes("FROM signal_listening_cycles cycle"))!;
  assert.deepEqual(read.params, [workspace_id, "listening_cycle_cap_reached"]);
  assert.match(read.sql, /cycle\.status='failed' AND cycle\.error_code=\$2/u);
});

test("a loop cannot start without a map with its listening, nor while other work of the workspace is in the queue", async () => {
  const none = await getSignalListeningCycleStateV1({ database: fake(() => undefined).database, workspace_id, actor_user_id });
  assert.equal(none.blocked, "population_required"); assert.equal(none.latest, null);
  const busy = await getSignalListeningCycleStateV1({ database: fake(call => map(call)
    ?? (call.sql.includes("UNION ALL SELECT 1 FROM signal_listening_runs") ? [{ "?column?": 1 }] : undefined)).database, workspace_id, actor_user_id });
  assert.equal(busy.blocked, "run_active");
});

test("a person who may see the brand but not request processing is told so, and one who may not see it is refused", async () => {
  const viewer = person({ user_type: "client", primary_role: "client_viewer", brand_access_level: "read" });
  assert.equal((await getSignalListeningCycleStateV1({ database: fake(map, viewer).database, workspace_id, actor_user_id })).can_run, false);
  await assert.rejects(getSignalListeningCycleStateV1({ database: fake(map, []).database, workspace_id, actor_user_id }), /listening_forbidden/u);
});

test("going on with a paused loop asks for the right to request processing and only reaches a loop of the same workspace", async () => {
  const viewer = person({ user_type: "client", primary_role: "client_viewer", brand_access_level: "read" });
  await assert.rejects(continueSignalListeningCycleForWorkspaceV1({ database: fake(() => undefined, viewer).database, workspace_id, actor_user_id, cycle_id }), /listening_forbidden/u);
  // A loop of another workspace does not exist here.
  const foreign = fake(() => undefined);
  await assert.rejects(continueSignalListeningCycleForWorkspaceV1({ database: foreign.database, workspace_id, actor_user_id, cycle_id }), /listening_cycle_unavailable/u);
  assert.deepEqual(foreign.calls.find(call => call.sql.includes("FROM signal_listening_cycles WHERE id=$1 AND workspace_id=$2"))!.params, [cycle_id, workspace_id]);
  assert.equal(foreign.calls.some(call => call.sql.includes("UPDATE signal_listening_cycles")), false);
  await assert.rejects(continueSignalListeningCycleForWorkspaceV1({ database: foreign.database, workspace_id, actor_user_id, cycle_id: "not-a-loop" }), /listening_request_invalid/u);
  // The loop of this workspace, paused at its ceiling, returns to the queue.
  const own = fake(call => call.sql.includes("FROM signal_listening_cycles WHERE id=$1 AND workspace_id=$2") ? [{ "?column?": 1 }]
    : call.sql.includes("status='failed' AND error_code=$2") ? [{ workspace_id, created_at: "2026-01-01 00:00:00+00" }] : undefined);
  assert.deepEqual(await continueSignalListeningCycleForWorkspaceV1({ database: own.database, workspace_id, actor_user_id, cycle_id }), { cycle_id, continued: true });
  assert.ok(own.calls.some(call => call.sql.includes("UPDATE signal_listening_cycles SET status='queued'")));
});

test("the last update of the listening is the brand's own pass, never the relevance pass nor a round of the map review", () => {
  // The planner of the plan says what a run is. A run older than that mark counts as the brand's listening.
  assert.match(SIGNAL_LISTENING_LAST_RUN_SQL_V1, /WHERE workspace_id=\$1 AND kind='listening' AND COALESCE\(plan->>'planner','listening_v1'\)='listening_v1' ORDER BY created_at DESC LIMIT 1/u);
  const source = (file: string) => readFileSync(path.resolve(import.meta.dirname, file), "utf8");
  const configuration = source("signal-listening-configuration.ts"), focus = source("signal-category-focus.ts");
  // The state reads its run with that statement and with no other.
  assert.match(configuration, /client\.query<NonNullable<SignalListeningStateV1\["run"\]>>\(SIGNAL_LISTENING_LAST_RUN_SQL_V1, \[access\.workspace_id\]\)/u);
  // The marks it tells apart are the ones the two passes write.
  assert.match(configuration, /const plan: SignalListeningListeningPlanV1 = \{ planner: "listening_v1",/u);
  assert.match(focus, /const plan: SignalCategoryFocusPlanV1 = \{ planner: "category_focus_v1",/u);
  // Whether a run is active still looks at every run of the workspace, the relevance pass included: two cannot run at once.
  assert.match(configuration, /SELECT 1 FROM signal_listening_runs WHERE workspace_id=\$1 AND status IN\('queued','running'\) LIMIT 1/u);
});
