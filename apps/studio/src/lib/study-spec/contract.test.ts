import test from "node:test";
import assert from "node:assert/strict";
import { forbiddenKeys } from "@noisia/db/study-book/forbidden";
import { loadStudyTheme, ruleGates, studyRules, styleTools } from "../study-style";
import {
  approvalMode, assertClientSafe, baseText, capaNoisiaBase, charts, components, compositionTools, dataTools,
  datasetSchema, evaluateAssertion, findingSchema, formatRef, gates, markers, quoteSchema, resolveLayers,
  resolvePointer, resolvedPageSchema, resolvedStoriesSchema, slideSchema, studyDocumentSchema, styleToolInputs,
  syntheticDocument as doc, syntheticRefs, syntheticResolvedPage as page, syntheticResolvedStories as stories,
  toPointer, validateChart, validateText, wireName, type Dataset, type RefValue, type Rule,
} from "./index";

function dataset(ref: string): Dataset {
  const value = syntheticRefs[ref as keyof typeof syntheticRefs];
  assert.ok("rows" in value);
  return value;
}
test("page, stories, claim markers, assertions and evidence agree", () => {
  assert.deepEqual(studyDocumentSchema.parse(doc), doc);
  assert.deepEqual(resolvedPageSchema.parse(page), page);
  assert.deepEqual(resolvedStoriesSchema.parse(stories), stories);
  assert.equal(doc.page.slides.length, 12);
  assert.equal(stories.stories.length, 6);
  assert.ok(doc.page.slides.some(s => s.blocks.some(b => b.component === "free")));
  for (const item of Object.values(syntheticRefs)) ("rows" in item ? datasetSchema : quoteSchema).parse(item);
  const read = (pointer: string) => {
    const value = resolvePointer(pointer, dataset(pointer.split(".")[0]!));
    assert.equal(typeof value, "number");
    return value as number;
  };
  for (const claim of doc.findings.claims) {
    claim.refs.forEach(read);
    for (const marker of markers(claim.text)) assert.ok(claim.refs.includes(marker.pointer));
    for (const assertion of claim.asserts) assert.ok(evaluateAssertion(assertion, read));
  }
  const plots = new Set<string>();
  for (const [i, slide] of doc.page.slides.entries()) {
    const result = page.slides[i]!;
    assert.equal(result.id, slide.id);
    const b = slide.blocks[0]!;
    if (b.component !== "chart") continue;
    plots.add(b.chart.type);
    assert.ok("ref" in b.chart.data);
    const source = dataset(b.chart.data.ref);
    assert.equal(validateChart(b.chart, source, { surface: "page" }), "ok");
    const chart = result.blocks[0]!.chart!;
    assert.equal(chart.table.base, baseText(source.base, "es-MX"));
    assert.equal(result.footnote, chart.table.base);
    assert.deepEqual(chart.table.rows, source.rows.map(row => Object.fromEntries(source.columns.map(({ name, format }) => {
      const value = row[name];
      return [name, typeof value === "number" ? { value, text: formatRef(value, format, "es-MX") } : value];
    }))));
  }
  assert.equal(plots.size, 6);
  const mobile: string[] = [];
  for (const [i, story] of doc.stories!.stories.entries()) {
    const item = doc.story_list!.items[i]!;
    assert.deepEqual(item.scenes, story.scenes.map(({ type, from_slide }) => ({ type, from_slide })));
    for (const [j, scene] of story.scenes.entries()) {
      const slide = doc.page.slides.find(s => s.id === scene.from_slide)!;
      assert.ok(slide);
      const resolved = stories.stories[i]!.scenes[j]!;
      function check(value: RefValue, expected: unknown) {
        const n = read(toPointer(value));
        assert.deepEqual(expected, { value: n, text: formatRef(n, "entero", "es-MX") });
      }
      if ("value" in scene && scene.value && "value" in resolved) check(scene.value, resolved.value);
      if (scene.type === "split" && resolved.type === "split") {
        check(scene.left.value, resolved.left.value);
        check(scene.right.value, resolved.right.value);
      }
      if (scene.type === "answers" && resolved.type === "answers") scene.items.forEach((s, k) => check(s.value, resolved.items[k]!.value));
      if (scene.type === "post" || scene.type === "quote") {
        assert.ok(page.slides.find(s => s.id === scene.from_slide)!.blocks[0]!.quotes.voice!.some(q => q.text === scene.text));
      }
      if (scene.type !== "chart") continue;
      const block = slide.blocks[0]!;
      assert.ok(block.component === "chart" && "ref" in block.chart.data && resolved.type === "chart");
      assert.deepEqual(scene.spec, { block: slide.id + "/" + block.id });
      assert.equal(validateChart(block.chart, dataset(block.chart.data.ref), { surface: "story" }), "ok");
      assert.deepEqual(resolved.spec, page.slides.find(s => s.id === slide.id)!.blocks[0]!.chart);
      assert.match(resolved.poster!, /^<svg/);
      mobile.push(resolved.spec.type);
    }
  }
  assert.deepEqual(mobile, ["bar", "diverging", "line", "heatmap", "diverging", "bar"]);
});
test("page text and areas reject hand-entered figures, overflow and invalid layouts", () => {
  const bad = structuredClone(doc);
  bad.page.slides[0]!.title = "Total 321";
  assert.ok(!studyDocumentSchema.safeParse(bad).success);
  const badStory = structuredClone(doc);
  badStory.stories!.stories[0]!.scenes[1] = { type: "hook", text: "Total 321", from_slide: "s01" };
  assert.ok(!studyDocumentSchema.safeParse(badStory).success);
  const badNeed = structuredClone(doc);
  badNeed.plan.chapters[0]!.proof[0]!.params = { unexpected: true };
  assert.ok(!studyDocumentSchema.safeParse(badNeed).success);
  const slide = doc.page.slides[0]!;
  assert.ok(!slideSchema.safeParse({ ...slide, title: "X".repeat(111) }).success);
  assert.ok(!slideSchema.safeParse({ ...slide, layout: "two" }).success);
  assert.ok(!slideSchema.safeParse({ ...slide, blocks: [slide.blocks[0], { ...slide.blocks[0], id: "b2" }] }).success);
  assert.equal(validateText("Short", { max: 6, resolved: "Too long" }), "limite_campo");
  assert.equal(validateText("Stop: here", { title: true }), "dos_puntos_titulo");
  assert.equal(validateText("Pipeline", { method: true }), "ok");
  assert.equal(validateText("Pipeline"), "vocabulario_proceso");
  assert.equal(validateText("A1", { literals: ["A1"] }), "ok");
});
test("deep client boundary covers every forbidden key and tool name", () => {
  assertClientSafe({ page, stories });
  for (const key of forbiddenKeys) assert.throws(() => assertClientSafe({ page: [{ deeper: { [key]: null } }] }), /^Error: Unsafe study output$/);
  for (const label of [...Object.keys({ ...dataTools, ...styleToolInputs, ...compositionTools }).flatMap(n => [n, wireName(n)]),
    "12345678-1234-1234-1234-123456789abc", "q_00ab00ab00ab", "a_111111111111", "c_000000000000",
    "m_abc123", "κ", "claude-sonnet-4-6", "voyage-3-large"]) {
    assert.throws(() => assertClientSafe([{ html: "<p>" + label + "</p>" }]), /Unsafe study output/);
  }
  // Prices, currencies and public assistants are study content, not leaks.
  assertClientSafe({ quote: "Pagué $199 por el combo y antes costaba 149 pesos, ni con cupón vale USD 10",
    prose: "Le preguntamos a ChatGPT, Gemini y Claude qué cadena recomiendan", label: "$100 a $149",
    url: "https://news.example.com/a/12345678-1234-1234-1234-123456789abc" });
  assert.throws(() => assertClientSafe({ note: "ver 12345678-1234-1234-1234-123456789abc" }), /Unsafe study output/);
  assert.throws(() => assertClientSafe({ cost: 1 }), /Unsafe study output/);
  assert.throws(() => assertClientSafe({ spentMicroUsd: 2 }), /Unsafe study output/);
  assertClientSafe({ quote: "GPT-4 me recomendó otra cadena" });
  assert.equal(validateText("Lo que responden ChatGPT y Gemini"), "ok");
  assert.equal(validateText("Lo midió Sonnet"), "vocabulario_proceso");
  assert.throws(() => assertClientSafe({ sampleSize: 42 }));
  assert.throws(() => assertClientSafe({ [syntheticRefs.q_000000000001.ref]: true }));
});
test("catalog availability matches renderers and tool inputs are bounded", () => {
  assert.equal(Object.keys(components).length, 40);
  assert.equal(Object.keys(charts).length, 19);
  assert.equal(Object.keys(dataTools).length, 24);
  for (const chart of Object.values(charts)) {
    assert.ok(chart.available && chart.read && chart.print);
    assert.equal(chart.story, !!chart.mobile);
    if (!chart.story) assert.ok(chart.reason);
  }
  for (const component of Object.values(components)) assert.ok(component.available);
  for (const item of Object.values(dataTools))
    assert.ok(!item.available && item.reason);
  assert.equal(wireName("a.b.c"), "a__b.c");
  assert.ok(dataTools["corpus.total"].input.safeParse({ agrupar_por: "mes", pais: "MX" }).success);
  assert.ok(!dataTools["corpus.total"].input.safeParse({ agrupar_por: "mes", role: "team" }).success);
  assert.ok(!dataTools["topicos.mapa"].input.safeParse({ orden: "peso", limite: 41 }).success);
  assert.ok(!compositionTools["historias.renderizar"].safeParse({ revision: 1, historias: ["a","b","c"] }).success);
  assert.ok(!compositionTools["pagina.renderizar"].safeParse({ revision: 1, modo: "print", laminas: Array(5).fill("s01") }).success);
  assert.ok(compositionTools["historias.guardar"].safeParse({ base_revision: 0, cambios: doc.stories }).success);
  for (const gate of gates) findingSchema.parse({ ...gate, id: gate.grupo === "reglas" ? "regla:logo" : gate.id,
    lamina: "s01", detalle: "Example", arreglo: "Fix" });
});
test("theme precedence, locks and approvals are independent of caller ordering", async () => {
  const scope = { organizationId: "org", actorId: "actor", brandId: "brand" };
  const original = await loadStudyTheme(scope);
  assert.deepEqual(await studyRules(scope), []);
  assert.deepEqual([styleTools, ruleGates], [{}, []]);
  const merged = resolveLayers([
    { layer: "marca", tokens: { logo: "noisia", firma: "Changed", palette: { up: "#abcdef" } }, rules: [] },
    capaNoisiaBase,
    { layer: "organizacion", tokens: { logo: "ninguno", firma: "Demo", palette: { up: "#123456" } }, locks: ["logo","firma","palette.up"], rules: [] },
  ]);
  assert.deepEqual([merged.logo, merged.firma, merged.palette.up], ["ninguno", "Demo", "#123456"]);
  assert.deepEqual(await loadStudyTheme(scope), original);
  const rule: Rule = { id: "aprobacion", layer: "noisia", text: "Demo", status: "aprobada", check: { kind: "limit", params: { plan: "una_vez" } } };
  assert.equal(approvalMode([], "plan"), "automatico");
  assert.equal(approvalMode([rule], "plan"), "una_vez");
  assert.equal(approvalMode([rule], "historias"), "automatico");
  assert.equal(approvalMode([{ ...rule, layer: "marca" }], "plan"), "automatico");
});
