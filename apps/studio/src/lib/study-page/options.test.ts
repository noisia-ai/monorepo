import assert from "node:assert/strict";
import test from "node:test";
import { charts, type ChartType, type ChartSpec } from "../study-spec/chart";
import { syntheticRefs } from "../study-spec/fixtures";
import { points, dateTicks } from "./chart-data";
import { chartGates, validateResolvedChart } from "./gates-chart";
import { chartOptions, ChartError, entrance } from "./options";
import { example } from "./samples";

const layout = { width: 390, height: 460, surface: "story" as const };
for (const type of Object.keys(charts) as ChartType[]) {
  for (const surface of ["story", "page"] as const) test(type + " · " + surface, () => {
    const chart = example(type);
    if (surface === "story" && !charts[type].story) {
      assert.throws(() => chartOptions(chart, layout), (e: unknown) => e instanceof ChartError && e.suggestion === "bar");
      return;
    }
    const option = chartOptions(chart, { ...layout, surface });
    assert.ok(Array.isArray(option.series) && (option.series.length || option.graphic));
    assert.equal(option.animationEasing, "cubicOut");
    assert.equal(typeof option.animationDelay === "function" && option.animationDelay(2), 120);
    assert.equal(chartOptions(chart, { ...layout, surface, reducedMotion: true }).animation, false);
    assert.ok(entrance(option));
  });
}
test("ordering, original evidence indices, grouped tail and year boundaries", () => {
  const chart = example("bar");
  const rows = points({ ...chart, options: { sort: "asc", limit: 2 } }, "es-MX", "Otros");
  assert.deepEqual(rows.map(r => r.index), [6,5,-1]);
  assert.equal(rows[2]?.amount, 1000);
  assert.equal(rows[2]?.name, "Otros");
  assert.deepEqual(dateTicks(["2025-12","2026-01","2026-02"], "en-US"), ["Dec 25","Jan 26","Feb"]);
});
test("the editing gate checks the original market and offers alternatives", () => {
  const data = syntheticRefs.q_000000000005;
  const spec: ChartSpec = { type: "map", encoding: { label: "red", value: "mentions" }, title: { text: "Map", kind: "datos" }, data: { ref: data.ref } };
  const findings = chartGates(spec, { ...data, base: { ...data.base, markets: ["US"] } }, { surface: "page", lamina: "s03" });
  assert.equal(findings[0]?.id, "tipo_cuenta");
  assert.match(findings[0]!.arreglo, /bar/);
  const bar = example("bar");
  assert.deepEqual(validateResolvedChart({ ...bar, table: { ...bar.table, rows: [...bar.table.rows, ...bar.table.rows] } }, "story"),
    { error: "limites_tipo", suggestion: "table" });
  assert.notEqual(validateResolvedChart({ ...example("pie"), type: "funnel" }, "page"), "ok");
});
