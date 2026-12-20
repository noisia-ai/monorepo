import assert from "node:assert/strict";
import test from "node:test";
import { syntheticDocument, syntheticResolvedPage, syntheticResolvedStories } from "../study-spec/fixtures";
import { findingSchema } from "../study-spec/gates";
import { storyGates } from "./gates";

function example() {
  const input = structuredClone({ document: syntheticDocument, resolved: syntheticResolvedPage, stories: syntheticResolvedStories, role: "client" as const });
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
  assert.deepEqual(ids({ document: syntheticDocument, resolved: syntheticResolvedPage, stories: syntheticResolvedStories, role: "client" }),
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

test("a plausible but unrelated base does not certify a value", () => {
  const input = example();
  const stat = input.stories.stories[1]!.scenes[1]!;
  assert.ok(stat.type === "stat");
  stat.note = "An unrelated period";
  assert.deepEqual(ids(input), ["nota_con_base"]);
});
