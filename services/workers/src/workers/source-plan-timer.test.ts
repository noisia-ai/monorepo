import test from "node:test";
import assert from "node:assert/strict";
test("source plans get an independent non-overlapping clock", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const { startSourcePlanTimer } = await import("./source-plan-timer");
  let runs = 0;
  const clock = startSourcePlanTimer(async () => {
    runs++;
  });
  await new Promise((resolve) => setImmediate(resolve));
  t.mock.timers.tick(9000);
  assert.equal(runs, 1);
  t.mock.timers.tick(21000);
  assert.equal(runs, 2);
  await clock.close();
  t.mock.timers.tick(30000);
  assert.equal(runs, 2);
});
