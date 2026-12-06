import assert from "node:assert/strict";
import test from "node:test";
import { continueSignalListeningCycleV1 } from "./signal-listening-cycle";
import { continueSignalStudyV1 } from "./signal-study";
import { SIGNAL_LISTENING_CYCLE_CEILING_MICRO_USD_V1, SIGNAL_SPEND_CEILING_MAX_MICRO_USD_V1, SIGNAL_STUDY_CEILING_MICRO_USD_V1 } from "./signal-spend-ceiling";

type Call = { sql: string; params: unknown[] };
const workspace_id = "00000000-0000-4000-8000-000000000002", actor_user_id = "00000000-0000-4000-8000-000000000009";
const study_id = "00000000-0000-4000-8000-000000000001", cycle_id = "00000000-0000-4000-8000-00000000000c";
const allowed = [{ workspace_status: "active", brand_status: "active", organization_status: "active", brand_same_organization: true, actor_status: "active",
  user_type: "noisia_internal", primary_role: "noisia_admin", same_organization: true, brand_access_level: null }];
function fake(answer: (call: Call) => unknown[] | undefined) {
  const calls: Call[] = [];
  const query = async (sql: string, params: unknown[] = []) => {
    calls.push({ sql, params });
    const given = sql.includes("brand_same_organization") ? allowed : answer({ sql, params });
    return { rows: given ?? [], rowCount: given?.length ?? 1 };
  };
  return { calls, database: { query, connect: async () => ({ query, release: () => undefined }) } as never };
}

test("a study that reached its ceiling goes on under a new one, with what it paid for", async () => {
  const { calls, database } = fake(call => call.sql.includes("SELECT status,error_code FROM signal_studies") ? [{ status: "failed", error_code: "study_cap_reached" }]
    : call.sql.includes("SELECT state->'runs' runs FROM signal_studies") ? [{ runs: {} }] : undefined);
  assert.deepEqual(await continueSignalStudyV1({ database, workspace_id, actor_user_id, study_id }), { study_id, continued: true });
  const raise = calls.find(call => call.sql.startsWith("UPDATE signal_studies SET cap_micro_usd="))!;
  // The new ceiling is counted from what was spent, not from the old ceiling: a study never comes back with no room.
  assert.match(raise.sql, /LEAST\(\$2::bigint,spent_micro_usd\+\$3::bigint\)/u);
  assert.deepEqual(raise.params, [study_id, SIGNAL_SPEND_CEILING_MAX_MICRO_USD_V1, SIGNAL_STUDY_CEILING_MICRO_USD_V1]);
  const requeue = calls.find(call => call.sql.includes("UPDATE signal_studies SET status='queued'"))!;
  assert.ok(calls.indexOf(raise) < calls.indexOf(requeue), "the ceiling moves before the study is back in the queue");
});

test("only a study paused at its ceiling is continued: a failure, a finished study or one of another workspace is left as it is", async () => {
  for (const row of [{ status: "failed", error_code: "study_failed" }, { status: "completed", error_code: null }, { status: "running", error_code: null }]) {
    const { calls, database } = fake(call => call.sql.includes("SELECT status,error_code FROM signal_studies") ? [row] : undefined);
    assert.deepEqual(await continueSignalStudyV1({ database, workspace_id, actor_user_id, study_id }), { study_id, continued: false });
    assert.equal(calls.some(call => call.sql.startsWith("UPDATE signal_studies")), false);
  }
  const missing = fake(() => undefined);
  await assert.rejects(continueSignalStudyV1({ database: missing.database, workspace_id, actor_user_id, study_id }), /study_unavailable/u);
  // The study is looked for inside the workspace of the request.
  assert.deepEqual(missing.calls.find(call => call.sql.includes("SELECT status,error_code FROM signal_studies"))!.params, [study_id, workspace_id]);
  await assert.rejects(continueSignalStudyV1({ database: missing.database, workspace_id, actor_user_id, study_id: "not-a-study" }), /study_request_invalid/u);
});

test("a topic loop that reached its ceiling returns to the queue under a new one, where it left", async () => {
  const { calls, database } = fake(call => call.sql.includes("FROM signal_listening_cycles WHERE id=$1 AND status='failed' AND error_code=$2")
    ? [{ workspace_id, created_at: "2026-01-01 00:00:00+00" }] : undefined);
  assert.equal(await continueSignalListeningCycleV1(database, cycle_id), true);
  assert.deepEqual(calls.find(call => call.sql.includes("status='failed' AND error_code=$2"))!.params, [cycle_id, "listening_cycle_cap_reached"]);
  const back = calls.find(call => call.sql.includes("UPDATE signal_listening_cycles SET status='queued'"))!;
  assert.match(back.sql, /cap_micro_usd=LEAST\(\$2::bigint,spent_micro_usd\+\$3::bigint\)/u);
  assert.deepEqual(back.params, [cycle_id, SIGNAL_SPEND_CEILING_MAX_MICRO_USD_V1, SIGNAL_LISTENING_CYCLE_CEILING_MICRO_USD_V1]);
});

test("a loop is not continued while other work of the workspace is in the queue or once a newer loop exists, nor when it is not paused", async () => {
  const busy = fake(call => call.sql.includes("status='failed' AND error_code=$2") ? [{ workspace_id, created_at: "2026-01-01 00:00:00+00" }]
    : call.sql.includes("UNION ALL SELECT 1 FROM signal_listening_runs") ? [{ "?column?": 1 }] : undefined);
  await assert.rejects(continueSignalListeningCycleV1(busy.database, cycle_id), /listening_run_active/u);
  assert.equal(busy.calls.some(call => call.sql.includes("UPDATE signal_listening_cycles SET status='queued'")), false);
  // The same check that looks for work in the queue looks for a loop created after this one.
  assert.match(busy.calls.find(call => call.sql.includes("UNION ALL SELECT 1 FROM signal_listening_runs"))!.sql, /created_at>\$3::timestamptz/u);
  const notPaused = fake(() => undefined);
  assert.equal(await continueSignalListeningCycleV1(notPaused.database, cycle_id), false);
  assert.equal(await continueSignalListeningCycleV1(notPaused.database, "not-a-loop"), false);
});
