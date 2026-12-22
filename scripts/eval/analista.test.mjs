import assert from "node:assert/strict";
import test from "node:test";
import { cases } from "./conversaciones.mjs";

test("recorded analista scenarios are available to the evaluator", () => {
  const extra = cases().filter((row) => row.profile === "analista" && Number(row.id.split("-")[1]) > 10);
  assert.deepEqual(
    extra.map((row) => row.id),
    ["analista-11", "analista-12", "analista-13"],
  );
  assert.ok(extra.every((row) => row.turns.length >= 2 && row.turns[0].setup && row.criterion));
});
