import assert from "node:assert/strict";
import test from "node:test";
import { writeStudyPair } from "./signal-study-job";

test("independent readings overlap only when the budget fits both, with stable order", async () => {
  for (const [budget, reserve, peak] of [[3_000_000, 2_000_000, 2], [2_999_999, 2_000_000, 1], [3_000_000, 3_500_000, 1]] as const) {
    let active = 0, high = 0;
    assert.deepEqual(await writeStudyPair(async key => {
      high = Math.max(high, ++active);
      await new Promise(resolve => setImmediate(resolve));
      active--;
      return key;
    }, budget, reserve), ["layers_a", "layers_b"]);
    assert.equal(high, peak);
  }
});

test("a failed section waits for the other receipt", async () => {
  let recorded = false;
  await assert.rejects(writeStudyPair(async key => {
    if (key === "layers_a") throw new Error("first");
    await new Promise(resolve => setImmediate(resolve));
    recorded = true;
  }, 3_000_000, 2_000_000), /first/);
  assert.ok(recorded);
});
