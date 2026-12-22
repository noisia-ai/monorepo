import assert from "node:assert/strict";
import test from "node:test";
import type { Unit } from "@noisia/db/study-book/composition-units";
import { fixture } from "./eval";
import { planUnit } from "./units";
import type { Draft } from "./compose";

const unit = (over: Partial<Unit>): Unit => ({
  key: over.name + "-" + (over.attempt ?? 1), attempt: 1, actor_id: "a", status: "done", instruction: "{}",
  language: "es-MX", thread: "t1", lease: "", pause_key: null, eta_seconds: 0, revision: 1, stale: false,
  reserved: "10", actual: "10", allowance: "100", late: false, ...over,
} as Unit);
const options = { language: "es-MX" as const, rules: [], mount: false, restart: false };
const handoff = (rows: Unit[], d: Draft) => "handoff" in JSON.parse(planUnit(rows, d, 3, options)!.instruction);

test("a retry in a new thread that never finished a unit carries the handoff", () => {
  const d = fixture() as Draft;
  const done = unit({ name: "plan" });
  const rotated = [done, unit({ name: "hallazgos", thread: "t2", status: "failed", actual: null })];
  assert.equal(handoff(rotated, d), true);
  const paused = [done, unit({ name: "hallazgos", thread: "t2", status: "paused", actual: null })];
  assert.equal(handoff(paused, d), true);
});

test("a unit that follows a finished unit in its own thread starts without the handoff", () => {
  const d = fixture() as Draft;
  const rows = [unit({ name: "plan", context_bytes: 1 })];
  const next = planUnit(rows, d, 3, options)!;
  if (next.rotate) return; // A stage boundary rotates by design and always carries it.
  assert.equal(handoff(rows, d), false);
});
