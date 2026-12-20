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

test("the small runtime lists match the canonical locale and Mexico resources",async()=>{
  const {otherLabel}=await import("./chart-data");
  const {regions}=await import("./regions");
  const {mexico}=await import("./geo");
  assert.deepEqual(regions,new Set(mexico().features.map(f=>f.properties.name)));
  for (const locale of ["en-US","es-MX"] as const) {
    const catalog=locale==="en-US" ? await import("../../../messages/en-US.json") : await import("../../../messages/es-MX.json");
    assert.equal(otherLabel(locale),catalog.default.StudyPage.other);
  }
});
