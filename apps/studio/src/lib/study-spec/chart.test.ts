import assert from "node:assert/strict";
import test from "node:test";
import { validateChart, type ChartSpec, type ChartType } from "./chart";
import { syntheticRefs } from "./fixtures";
import type { Dataset } from "./dataset";

const original = syntheticRefs.q_000000000005;
function check(type: ChartType, n: number, surface: "page" | "story", encoding: ChartSpec["encoding"] = { label: "red", value: "mentions" }) {
  const data = { ...original, total_rows: n, rows: Array.from({ length: n }, (_, i) => ({ red: { k: "r" + i, l: "Example" }, mentions: 30 })) };
  return validateChart({ type, encoding, data: { ref: data.ref }, title: { text: "Example", kind: "datos" } }, data, { surface });
}
test("legibility limits offer an alternative instead of silently changing a chart", () => {
  for (const [type, rows, surface] of [["pie",9,"page"],["pie",5,"story"],["bar",8,"story"],["treemap",8,"story"],
    ["funnel",3,"story"],["funnel",3,"page"],["line",3,"page"]] as const) {
    const result = check(type, rows, surface);
    assert.ok(result !== "ok" && result.error && result.suggestion);
  }
  assert.equal(check("bar", 7, "story"), "ok");
  assert.equal(check("pie", 4, "story"), "ok");
  assert.notEqual(check("line", 3, "page", { time: "red", value: "mentions" }), "ok");
  assert.notEqual(check("scatter", 5, "page", { x: "mentions", y: "mentions" }), "ok");
});
test("figures, small bases and unsafe labels", () => {
  const spec: ChartSpec = { type: "bar", data: { ref: original.ref }, encoding: { label: "red", value: "mentions" }, title: { text: "Example", kind: "datos" } };
  const run = (data: Dataset, changes: Partial<ChartSpec> = {}) => validateChart({ ...spec, ...changes }, data, { surface: "page" });
  assert.notEqual(run(original, { title: { text: "Total 25", kind: "datos" } }), "ok");
  assert.notEqual(run(original, { options: { reference_line: { x: 25 } } }), "ok");
  const source = structuredClone(original);
  source.rows[0]!.red = { k: "bad", l: "@example" };
  assert.notEqual(run(source), "ok");
  source.rows[0]!.red = original.rows[0]!.red!;
  source.rows[0]!.mentions = 4;
  assert.notEqual(run(source), "ok");
  source.rows[0]!.mentions = 25;
  source.columns.push({ name: "ratio", type: "ratio", role: "measure", format: "pct" });
  source.rows.forEach(row => { row.ratio = 0.5; });
  assert.notEqual(run(source), "ok");
  assert.equal(run({ ...source, flags: ["base_chica"] }), "ok");
});
