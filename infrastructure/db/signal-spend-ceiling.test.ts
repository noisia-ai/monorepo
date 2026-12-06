import assert from "node:assert/strict";
import test from "node:test";
import { isSignalSpendCeilingV1, signalAutomaticCeilingMicroUsdV1, signalContinuedCeilingMicroUsdV1, SIGNAL_LISTENING_CYCLE_CEILING_MICRO_USD_V1,
  SIGNAL_SPEND_CEILING_MAX_MICRO_USD_V1, SIGNAL_SPEND_CEILING_MIN_MICRO_USD_V1, SIGNAL_STUDY_CEILING_MICRO_USD_V1,
  SIGNAL_UNESTIMATED_CEILING_MICRO_USD_V1 } from "./signal-spend-ceiling";

test("the ceiling nobody typed is three times the estimate, never below what a first request needs and never above the most a step may spend", () => {
  assert.equal(signalAutomaticCeilingMicroUsdV1(4_960_000), 14_880_000);
  assert.equal(signalAutomaticCeilingMicroUsdV1(346_885), 1_040_655, "a pass that cost one and a half times its estimate finishes without a pause");
  assert.equal(signalAutomaticCeilingMicroUsdV1(0), SIGNAL_SPEND_CEILING_MIN_MICRO_USD_V1);
  assert.equal(signalAutomaticCeilingMicroUsdV1(Number.NaN), SIGNAL_SPEND_CEILING_MIN_MICRO_USD_V1);
  assert.equal(signalAutomaticCeilingMicroUsdV1(-5), SIGNAL_SPEND_CEILING_MIN_MICRO_USD_V1);
  assert.equal(signalAutomaticCeilingMicroUsdV1(1e12), SIGNAL_SPEND_CEILING_MAX_MICRO_USD_V1);
  assert.equal(Number.isSafeInteger(signalAutomaticCeilingMicroUsdV1(123_456.7)), true);
});

test("a ceiling somebody sends has no least amount, only a most", () => {
  assert.equal(isSignalSpendCeilingV1(1), true);
  assert.equal(isSignalSpendCeilingV1(SIGNAL_SPEND_CEILING_MAX_MICRO_USD_V1), true);
  for (const refused of [0, -1, 1.5, SIGNAL_SPEND_CEILING_MAX_MICRO_USD_V1 + 1, "6000000", null, undefined]) assert.equal(isSignalSpendCeilingV1(refused), false);
});

test("a study and a topic loop have no estimate before they run: their ceilings leave room over what one has cost", () => {
  assert.equal(SIGNAL_STUDY_CEILING_MICRO_USD_V1, 20_000_000);
  assert.equal(SIGNAL_LISTENING_CYCLE_CEILING_MICRO_USD_V1, 15_000_000);
  // A step that should have an estimate and has none does not fall to the least.
  assert.ok(SIGNAL_UNESTIMATED_CEILING_MICRO_USD_V1 > SIGNAL_SPEND_CEILING_MIN_MICRO_USD_V1 * 100);
});

test("going on after a pause always adds room: the larger of three times what is left and the whole first ceiling", () => {
  // Half done, on estimate: three times what is left is less than the whole first ceiling, so the whole ceiling is added.
  assert.equal(signalContinuedCeilingMicroUsdV1({ spent_micro_usd: 3_000_000, estimated_micro_usd: 1_000_000, remaining_micro_usd: 0 }), 6_000_000);
  // What it spent already passed its estimate: by the estimate nothing is left, and it still gets a whole ceiling, not a sliver.
  assert.equal(signalContinuedCeilingMicroUsdV1({ spent_micro_usd: 339_415, estimated_micro_usd: 346_885, remaining_micro_usd: 7_470 }), 339_415 + 1_040_655);
  // A lot is left: three times what is left is the larger.
  assert.equal(signalContinuedCeilingMicroUsdV1({ spent_micro_usd: 500_000, estimated_micro_usd: 100_000, remaining_micro_usd: 2_000_000 }), 500_000 + 6_000_000);
  assert.equal(signalContinuedCeilingMicroUsdV1({ spent_micro_usd: 190_000_000, estimated_micro_usd: 50_000_000, remaining_micro_usd: 0 }), SIGNAL_SPEND_CEILING_MAX_MICRO_USD_V1);
  assert.ok(signalContinuedCeilingMicroUsdV1({ spent_micro_usd: 0, estimated_micro_usd: 0, remaining_micro_usd: 0 }) >= SIGNAL_SPEND_CEILING_MIN_MICRO_USD_V1);
});
