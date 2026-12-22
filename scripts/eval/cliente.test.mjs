import assert from "node:assert/strict";
import test from "node:test";
import { cases } from "./conversaciones.mjs";

test("recorded cliente scenarios are available to the evaluator", () => {
  const extra = cases().filter((row) => row.profile === "cliente" && Number(row.id.split("-")[1]) > 10);
  assert.deepEqual(
    extra.map((row) => row.id),
    ["cliente-11", "cliente-12", "cliente-13"],
  );
  assert.ok(extra.every((row) => row.turns.length >= 2 && row.turns[0].setup && row.criterion));
});
