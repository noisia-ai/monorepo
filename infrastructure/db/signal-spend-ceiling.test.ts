import assert from "node:assert/strict";
import test from "node:test";
import { isSignalSpendCeilingV1, signalAutomaticCeilingMicroUsdV1, SIGNAL_LISTENING_CYCLE_CEILING_MICRO_USD_V1,
  SIGNAL_SPEND_CEILING_MAX_MICRO_USD_V1, SIGNAL_SPEND_CEILING_MIN_MICRO_USD_V1, SIGNAL_STUDY_CEILING_MICRO_USD_V1 } from "./signal-spend-ceiling";

test("the ceiling nobody typed is twice the estimate, never below what a first request needs and never above the most a step may spend", () => {
  assert.equal(signalAutomaticCeilingMicroUsdV1(4_960_000), 9_920_000);
  assert.equal(signalAutomaticCeilingMicroUsdV1(346_885), 693_770, "a pass that cost one and a half times its estimate still fits");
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
  assert.equal(SIGNAL_STUDY_CEILING_MICRO_USD_V1, 6_000_000);
  assert.equal(SIGNAL_LISTENING_CYCLE_CEILING_MICRO_USD_V1, 10_000_000);
});
