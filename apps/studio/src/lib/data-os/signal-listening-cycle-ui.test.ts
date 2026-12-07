import assert from "node:assert/strict";
import test from "node:test";
import { listeningCycleStateKeyV1, listeningCycleStopKeyV1 } from "../../components/brands/ListeningCycle";
import { listeningCycleInputSchemaV1 } from "./signal-listening-api";
import { mfpIntent } from "./mfp-ui-state";

const loop = (change: Record<string, unknown>) => ({ id: "00000000-0000-4000-8000-00000000000c", status: "completed" as const, paused: false, rounds: 3,
  spent_micro_usd: 1, cap_micro_usd: 2, stop_reason: null, error_code: null, created_at: "2026-01-10", completed_at: null, ...change });

test("a loop that reached its ceiling is shown as paused, not as failed; every other state is shown as it is", () => {
  assert.equal(listeningCycleStateKeyV1(loop({ status: "failed", paused: true, error_code: "listening_cycle_cap_reached" })), "paused");
  assert.equal(listeningCycleStateKeyV1(loop({ status: "failed", error_code: "listening_cycle_failed" })), "failed");
  for (const status of ["queued", "running", "completed", "canceled"] as const) assert.equal(listeningCycleStateKeyV1(loop({ status })), status);
});

test("why a loop ended is said in the words the screen has, and plainly when it has none", () => {
  assert.equal(listeningCycleStopKeyV1("map_unchanged"), "map_unchanged");
  assert.equal(listeningCycleStopKeyV1("budget"), "budget");
  assert.equal(listeningCycleStopKeyV1("max_rounds"), "other");
  assert.equal(listeningCycleStopKeyV1(null), "other");
});

test("starting or continuing the loop sends no ceiling: only the action, the loop to go on with, and the key of the click", () => {
  const key = "00000000-0000-4000-8000-000000000001", cycle_id = "00000000-0000-4000-8000-00000000000c";
  assert.equal(listeningCycleInputSchemaV1.safeParse(mfpIntent({ action: "start" }, "POST", key).body).success, true);
  assert.equal(listeningCycleInputSchemaV1.safeParse(mfpIntent({ action: "continue", cycle_id }, "POST", key).body).success, true);
  for (const refused of [{ action: "start" }, { action: "start", idempotency_key: key, cap_micro_usd: 50_000_000 }, { action: "continue", idempotency_key: key },
    { action: "continue", cycle_id: "not-a-loop", idempotency_key: key }, { action: "set_aside", cycle_id, idempotency_key: key }]) {
    assert.equal(listeningCycleInputSchemaV1.safeParse(refused).success, false, JSON.stringify(refused));
  }
});
