import test from "node:test";
import assert from "node:assert/strict";
import { frameStats } from "../study-browser/metrics/frames.mjs";

const frames = (...delays) => [...delays, ...Array(429 - delays.length).fill(17)];

test("one isolated WebKit stall is measured without rejecting 30 otherwise smooth transitions", () => {
  // Replay the frame counts observed on a hosted runner. Delays other than the peak are synthetic.
  const result = frameStats("webkit", frames(121, 35), true);
  assert.equal(result.breaches, 1);
  assert.equal(frameStats("webkit", frames(121, 35)).smooth, false);
  assert.equal(result.slow, 2);
  assert.equal(result.maximum, 121);
  assert.equal(result.smooth, true);
});

test("recurring WebKit stalls still fail at 80 ms, even on separate transitions", () => {
  const sample = frames(111);
  sample[428] = 80;
  assert.equal(frameStats("webkit", sample, true).smooth, false);
  assert.equal(frameStats("webkit", frames(80, 80), true).smooth, false);
});

test("both browsers keep sample size, slow-frame share and valid timings", () => {
  for (const engine of ["webkit", "chromium"]) {
    assert.equal(frameStats(engine, Array(89).fill(16)).smooth, false);
    assert.equal(frameStats(engine, frames(...Array(43).fill(35))).smooth, false);
    assert.equal(frameStats(engine, frames(...Array(42).fill(35))).smooth, true);
    assert.equal(frameStats(engine, frames(NaN), true).smooth, false);
  }
  assert.equal(frameStats("chromium", frames(100)).smooth, true);
  assert.equal(frameStats("chromium", frames(101)).smooth, false);
});
