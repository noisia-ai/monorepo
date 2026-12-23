import assert from "node:assert/strict";
import test from "node:test";
import { syntheticDocument, syntheticRefs, syntheticResolvedPage, syntheticResolvedStories } from "../study-spec/fixtures";
import { findingSchema } from "../study-spec/gates";
import { sceneMedia } from "./media";
import { storyGates } from "./gates";

const datasets = Object.fromEntries(Object.values(syntheticRefs).flatMap(item => "ref" in item ? [[item.ref, item] as const] : []));

function example() {
  const input = structuredClone({ document: syntheticDocument, resolved: syntheticResolvedPage, stories: syntheticResolvedStories, datasets, role: "client" as const });
  for (const group of [input.document.stories!, input.stories]) {
    for (const i of [1, 3]) {
      const story = group.stories[i]!;
      if (story.scenes.length === 5) story.scenes.splice(2, 1);
      story.scenes.unshift({ type: "hook", text: story.title, from_slide: story.scenes[0]!.from_slide });
    }
  }
  return input;
}
function ids(input: ReturnType<typeof example>) {
  return storyGates(input).map(f => findingSchema.parse(f).id);
}

test("the contract fixture needs two insights, complete chapters pass", () => {
  assert.deepEqual(ids({ document: syntheticDocument, resolved: syntheticResolvedPage, stories: syntheticResolvedStories, datasets, role: "client" }),
    ["capitulo_completo", "capitulo_completo"]);
  assert.deepEqual(ids(example()), []);
});

test("check duration independently of counts, order, base, source and CTA", () => {
  const input = example();
  for (const group of [input.document.stories!, input.stories]) {
    const hook = { type: "hook" as const, text: "Tap here", from_slide: "s99" };
    for (const story of group.stories) story.scenes = [hook, hook, hook];
  }
  for (const id of ["conteo", "orden", "base_una_vez", "from_slide_existe", "sin_cta_en_lienzo", "capitulo_completo"])
    assert.ok(ids(input).includes(id as ReturnType<typeof ids>[number]), id);
});

test("the same number from another selector is insufficient, and a quotation must match", () => {
  const input = example();
  const stat = input.document.stories!.stories[1]!.scenes[1]!;
  assert.ok(stat.type === "stat");
  stat.value = { ...stat.value, ref: stat.value.ref.replace("m01", "m02") };
  stat.label = "Another 37";
  const quote = input.stories.stories[1]!.scenes[3]!;
  assert.ok(quote.type === "quote");
  quote.text += "?";
  assert.deepEqual(ids(input), ["una_cifra_por_pantalla", "cifra_en_pagina", "cita_en_pagina"]);
});

test("schema and base limits apply before rendering", () => {
  const input = example();
  const base = input.stories.stories[0]!.scenes[2]!;
  assert.ok(base.type === "base");
  base.note = "";
  assert.deepEqual(ids(input), ["nota_con_base", "limites_escena"]);
});
test("a page chart still has to fit the mobile surface", () => {
  const input = example();
  const chart = input.stories.stories[1]!.scenes[2]!;
  assert.ok(chart.type === "chart");
  chart.spec.table.rows.push(chart.spec.table.rows[0]!);
  assert.ok(ids(input).includes("limites_moviles"));
  const origin = input.document.stories!.stories[1]!.scenes[2]!;
  assert.ok(origin.type === "chart");
  origin.spec = { block: "s99/b1" };
  assert.ok(ids(input).includes("cifra_en_pagina"));
});

test("mobile checks require real formats even when the public column is an integer", () => {
  const input = example();
  const source = input.datasets.q_000000000002!;
  source.rows[0]!.mentions = 20;
  assert.deepEqual(ids(input), []);
  source.columns.find(c => c.name === "up")!.format = "pct1";
  assert.ok(ids(input).includes("limites_moviles"));
  delete input.datasets[source.ref];
  assert.ok(ids(input).includes("limites_moviles"));
  assert.equal(storyGates({ ...input, datasets: undefined }).filter(f => f.id === "limites_moviles").length, 5);
});

test("a plausible but unrelated base does not certify a value", () => {
  const input = example();
  const stat = input.stories.stories[1]!.scenes[1]!;
  assert.ok(stat.type === "stat");
  stat.note = "An unrelated period";
  assert.deepEqual(ids(input), ["nota_con_base"]);
});

test("numbers and quotations cannot borrow another slide's evidence", () => {
  const input = example();
  for (const group of [input.document.stories!, input.stories]) {
    const chapter = group.stories[1]!;
    chapter.scenes[1]!.from_slide = "s08";
    chapter.scenes[3]!.from_slide = "s03";
  }
  assert.deepEqual(ids(input), ["cifra_en_pagina", "cita_en_pagina"]);
});

test("quotes trim surrounding whitespace and verify their date", () => {
  const input = example();
  const source = input.resolved.slides.find(s => s.id === "s05")!.blocks[0]!.quotes.voice![0]!;
  const quote = input.stories.stories[1]!.scenes[3]!;
  assert.ok(quote.type === "quote");
  source.text = "  " + source.text + " ";
  quote.meta = source.date;
  assert.deepEqual(ids(input), []);
  const original = input.document.stories!.stories[1]!.scenes[3]!;
  assert.ok(original.type === "quote");
  original.meta = "Yesterday";
  assert.deepEqual(ids(input), ["cita_en_pagina"]);
  original.meta = source.date;
  quote.meta = "2026-03-31";
  assert.ok(ids(input).includes("cita_en_pagina"));
});

test("free numbers and calls to action in secondary copy are checked too", () => {
  for (const type of ["base", "quote", "stat", "closing"]) {
    const input = example();
    const s = input.stories.stories.flatMap(story => story.scenes).find(s => s.type === type)!;
    const text = "Tap here 54";
    if (s.type === "base") s.networks = [text];
    if (s.type === "quote") s.meta = text;
    if (s.type === "stat") s.note = text;
    if (s.type === "closing") s.contact = text;
    const failures = ids(input);
    assert.ok(failures.includes("sin_cta_en_lienzo"), type);
    assert.ok(failures.includes("una_cifra_por_pantalla"), type);
  }
});

test("a figure written into the slide text with a marker counts as shown on the page", async () => {
  const { toPointer } = await import("../study-spec/ref");
  const input = example();
  const scenes = [input.document.stories!.stories[1]!.scenes, input.stories.stories[1]!.scenes];
  const stat = scenes[0]!.find(s => s.type === "stat")!;
  assert.ok(stat.type === "stat" && "ref" in stat.value);
  const pointer = toPointer(stat.value as { ref: string; field: string });
  // Move the stat to a slide that shows only a quotation.
  for (const group of scenes) for (const s of group) if (s.type === "stat") s.from_slide = "s05";
  assert.ok(ids(input).includes("cifra_en_pagina"), "a slide without the figure does not show it");
  const block = input.document.page.slides.find(s => s.id === "s05")!.blocks[0]! as { text?: Record<string, string> };
  block.text = { ...block.text, caption: "{{ref:" + pointer + "}} menciones" };
  assert.ok(!ids(input).includes("cifra_en_pagina"), "the same pointer written in the slide text is on the page");
  block.text = { caption: "{{ref:" + pointer.replace("m01", "m02") + "}} menciones" };
  assert.ok(ids(input).includes("cifra_en_pagina"), "another selector in the text is not the same figure");
});

test("R22 rejects a text-only chapter even with a stat and a theme background",()=>{
  const input=example();
  for (const group of [input.document.stories!,input.stories]) group.stories[1]!.scenes.splice(2,1);
  const errors=storyGates(input);
  assert.ok(errors.some(f=>String(f.id)==="historia_visual" && f.bloque==="b"));
  input.resolved.slides[2]!.image="data:image/png;base64,AAAA";
  assert.ok(!storyGates(input).some(f=>String(f.id)==="historia_visual" && f.bloque==="b"));
});

test("R22 rejects a climax sourced from method, limitations or an unrelated claim",()=>{
  for (const change of ["method","cannot","unrelated"]) {
    const input=example();
    const item=input.stories.stories.find(s=>s.kind==="climax")!;
    const source=item.scenes.find(s=>s.type==="empty")!.from_slide;
    const slide=input.resolved.slides.find(s=>s.id===source)!;
    if(change==="method") slide.blocks[0]!.component="method";
    if(change==="cannot") slide.title=String(input.document.findings.three.cannot);
    if(change==="unrelated") input.document.story_list!.items.find(s=>s.kind==="climax")!.claim="h1";
    assert.ok(storyGates(input).some(f=>String(f.id)==="climax_hallazgo"),change);
  }
});

test("R22 requires a precedent or an explicit open field for each bet",()=>{
  const input=example();
  for (const group of [input.document.stories!,input.stories]) {
    const bet=group.stories.at(-1)!.scenes.find(s=>s.type==="bet")!;
    Reflect.deleteProperty(bet,"precedent");
    Reflect.deleteProperty(bet,"open_field");
  }
  assert.ok(storyGates(input).some(f=>String(f.id)==="apuesta_completa"));
});

test("a photo cannot justify invented network bars or hide a missing bet",()=>{
  const input=example();
  input.resolved.slides[0]!.image="data:image/png;base64,AAAA";
  const base=input.stories.stories[0]!.scenes[2]!;
  assert.ok(base.type==="base");
  base.networks[0]="Otra red";
  assert.ok(ids(input).includes("historia_visual"));
  input.document.page.slides[10]!.blocks=[{
    id:"b1",area:"main",component:"recommendations",text:{label_1:"Elegir",label_2:"Recibir"},data:{},
  }];
  assert.ok(ids(input).includes("apuesta_completa"));
});

test("a customer's uncertainty is a valid finding", () => {
  const input = example();
  input.stories.stories.find(s => s.kind === "climax")!.title = "Customers cannot tell when the order will arrive";
  assert.deepEqual(ids(input), []);
});

test("only full normalized limitations match, including plan gaps", () => {
  const input = example();
  const climax = input.stories.stories.find(s => s.kind === "climax")!;
  input.document.findings.three.cannot = "Costo del envío";
  climax.title = "El costo del envío internacional frena la compra";
  assert.ok(ids(input).includes("climax_hallazgo"));
  climax.title = "El costo del envión internacional";
  assert.deepEqual(ids(input), []);
  input.document.plan.empty = [{ question: "¿Hay más?", reason: "Sin datos" }];
  climax.title = "HAY MAS";
  assert.ok(ids(input).includes("climax_hallazgo"));
  climax.title = "Quedamos sin datos para comparar";
  assert.ok(ids(input).includes("climax_hallazgo"));
});

test("a missing story_list gives a specific repair", () => {
  const input = example();
  delete input.document.story_list;
  assert.ok(storyGates(input).some(f => f.arreglo.includes("story_list")));
});

for (const reason of ["absent", "small", "suppressed", "others", "empty"]) {
  test("opening publishes only the total when the breakdown is " + reason, () => {
    const input = example();
    const base = input.stories.stories[0]!.scenes[2]!;
    assert.ok(base.type === "base");
    const block = input.resolved.slides.find(s => s.id === "s09")!.blocks[0]!;
    const row = block.chart!.table.rows[0]!;
    assert.equal(sceneMedia(input.resolved, base).networks?.length, 3);
    if (reason === "absent") delete block.chart;
    if (reason === "small" || reason === "suppressed") row.mentions = { value: reason === "small" ? 4 : null, text: "—" };
    if (reason === "others") {
      row.red = { k: "OTHER", l: "Otros" };
      base.networks[0] = "Otros";
    }
    if (reason === "empty") {
      base.networks = [];
      const raw = input.document.stories!.stories[0]!.scenes[2]!;
      assert.ok(raw.type === "base");
      raw.networks = [];
    }
    assert.equal(sceneMedia(input.resolved, base).networks, undefined);
    assert.ok(!ids(input).some(id => id === "historia_visual" || id === "limites_escena"));
  });
}

test("a localized calendar range in a draft note adds no figure, but a quantity still does",()=>{
  for(const date of ["1 de diciembre de 2025 – 30 de noviembre de 2026","December 1, 2025 – November 30, 2026"]){
    const input=example();
    const base=input.document.stories!.stories[0]!.scenes[2]!;
    assert.ok(base.type==="base");
    base.note=date;
    assert.ok(!ids(input).includes("una_cifra_por_pantalla"));
    base.note=date+" · 76 menciones";
    const issue=storyGates(input).find(f=>f.id==="una_cifra_por_pantalla");
    assert.ok(issue);
    assert.doesNotMatch(issue.arreglo,/note|cifra 1\b/);
  }
});
