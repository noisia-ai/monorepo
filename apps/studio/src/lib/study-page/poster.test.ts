import assert from "node:assert/strict";
import test from "node:test";
import { charts, type ChartType } from "../study-spec/chart";
import { assertClientSafe } from "../study-spec/privacy";
import { chartPoster } from "./poster";
import { example } from "./samples";

for (const type of Object.keys(charts) as ChartType[]) test("sealed SVG · " + type, () => {
  for (const surface of ["page", "story"] as const) {
    if (surface === "story" && !charts[type].story) continue;
    const chart = example(type);
    const width = surface === "page" ? 1700 : 390, height = surface === "page" ? 700 : 460;
    const svg = chartPoster({ ...chart, table: { ...chart.table, drill: { 0: "test-private-token" } } }, { surface, width, height });
    assert.match(svg, new RegExp('^<svg width="' + width + '" height="' + height + '"'));
    assert.doesNotMatch(svg, /<script|test-private-token|href=|@keyframes|NaN|Infinity|undefined/);
    assert.match(svg, /<(?:path|rect|text)\b/);
    if (type === "bar") assert.match(svg, />300<\/text>/);
    if (type === "line") assert.match(svg, />450<\/text>/);
    if (type === "kpi") assert.match(svg, /2<\/text>/);
    assertClientSafe(svg);
  }
});
