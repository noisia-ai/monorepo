import assert from "node:assert/strict";
import test from "node:test";
import { isSignalWorkspaceEngineRetryableErrorV1 } from "./signal-workspace-engine";
import { signalInterpretationDayChangeV1, signalInterpretationDayIsFullV1 } from "./signal-workspace-engine-interpretation";

test("a discovery run that crosses midnight goes on: its call is sent, and counted against the budget of the new day", () => {
  const crossing = { today: "2026-01-11", budget_date: "2026-01-10" };
  assert.equal(signalInterpretationDayChangeV1({ ...crossing, product_run: true }), "carries_over");
  assert.equal(signalInterpretationDayChangeV1({ today: "2026-01-10", budget_date: "2026-01-10", product_run: true }), "same_day");
  // The new day has spent 300 of 1,000 and the call carried over reserved 500: there is room, so it is sent.
  assert.equal(signalInterpretationDayIsFullV1({ day_spent: 300, carried_reserve: 500, daily_cap: 1_000 }), false);
  assert.equal(signalInterpretationDayIsFullV1({ day_spent: 500, carried_reserve: 500, daily_cap: 1_000 }), false, "exactly the budget still fits");
});

test("if the budget of the new day is full, the run is paused, not stripped of its authority, and can be resumed", () => {
  assert.equal(signalInterpretationDayIsFullV1({ day_spent: 700, carried_reserve: 500, daily_cap: 1_000 }), true);
  // A call reserved today is already inside the spend of the day: nothing is added twice.
  assert.equal(signalInterpretationDayIsFullV1({ day_spent: 1_000, carried_reserve: 0, daily_cap: 1_000 }), false);
  assert.equal(signalInterpretationDayIsFullV1({ day_spent: 1_001, carried_reserve: 0, daily_cap: 1_000 }), true);
  assert.equal(isSignalWorkspaceEngineRetryableErrorV1("workspace_engine_interpretation_daily_cap_exceeded"), true, "a full day is a pause");
  assert.equal(isSignalWorkspaceEngineRetryableErrorV1("workspace_engine_interpretation_run_cap_exceeded"), false);
});

test("the classic engine keeps its daily authority: there a call that crosses the day still stops", () => {
  assert.equal(signalInterpretationDayChangeV1({ today: "2026-01-11", budget_date: "2026-01-10", product_run: false }), "authority_expired");
  assert.equal(signalInterpretationDayChangeV1({ today: "2026-01-10", budget_date: "2026-01-10", product_run: false }), "same_day");
  assert.equal(isSignalWorkspaceEngineRetryableErrorV1("workspace_engine_interpretation_daily_authority_expired"), false, "without its own evidence it is not resumed");
});
