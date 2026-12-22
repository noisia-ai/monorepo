import assert from "node:assert/strict";
import test from "node:test";
import { points } from "./chart-data";
import { chartGates, validateResolvedChart } from "./gates-chart";
import { charts, type ChartType } from "../study-spec/chart";
import { syntheticRefs } from "../study-spec/fixtures";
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

test("a headline total stays visible with zero or suppressed previous mentions", () => {
  const chart = structuredClone(example("kpi"));
  chart.encoding.value = "mentions";
  chart.table.columns = ["mentions", "anterior"].map(name => ({ name, label: name, role: "measure", type: "integer", unit: "mentions" }));
  for (const n of [0, 3]) {
    chart.table.rows = [{ mentions: { value: 1200, text: "1,200" }, anterior: { value: n, text: String(n) } }];
    const rows = points(chart, "es-MX");
    assert.deepEqual(rows.map(p => p.amount), [1200]);
    if (n === 3) assert.equal(rows[0]!.row.anterior, null);
    assert.equal(validateResolvedChart(chart, "page"), "ok");
    const svg = chartPoster(chart, { surface: "page", width: 1700, height: 700 });
    assert.match(svg, /1,200<\/text>/);
    assert.doesNotMatch(svg, /Otros|Other/);
  }
  chart.table.rows = [{ mentions: { value: 0, text: "0" } }];
  assert.equal(validateResolvedChart(chart, "page"), "ok");
  chart.table.rows = [{ mentions: { value: 3, text: "3" } }];
  assert.notEqual(validateResolvedChart(chart, "page"), "ok");
});

test("a headline figure redirects a motive series to bars before rendering", () => {
  const data = syntheticRefs.q_000000000002;
  const findings = chartGates({
    type: "kpi", data: { ref: data.ref }, encoding: { value: "mentions" },
    title: { text: "Menciones por motivo", kind: "datos" }, options: { limit: 1 },
  }, data, { surface: "page", lamina: "s03" });
  assert.ok(findings.some(f => f.id === "limites_tipo" && /bar.*motivo/.test(f.arreglo)));
  const chart = structuredClone(example("bar"));
  chart.type = "kpi";
  chart.encoding = { value: "mentions" };
  chart.table.rows = chart.table.rows.slice(0, 3);
  for (const surface of ["page", "story"] as const)
    assert.deepEqual(validateResolvedChart(chart, surface), { error: "limites_tipo", suggestion: "bar" });
});
