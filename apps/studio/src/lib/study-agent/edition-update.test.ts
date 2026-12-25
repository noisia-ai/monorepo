import test from "node:test";
import assert from "node:assert/strict";
import { syntheticDocument } from "../study-spec/fixtures";
import { reviseTexts } from "./edition-editor";

const total = "q_000000000001";
const changes = { [total]: { before: [{ mentions: 1200 }], after: [{ mentions: 1500 }] } };
test("B.7 unchanged evidence does not start a writing turn", async () => {
  const doc = structuredClone(syntheticDocument);
  assert.deepEqual(await reviseTexts(doc, {}, async () => assert.fail("unnecessary turn")), []);
  assert.deepEqual(doc, syntheticDocument);
});
test("B.7 the editor sees just the affected reading and cannot change another scene, a pointer or a layout", async () => {
  const d = structuredClone(syntheticDocument);
  const report = await reviseTexts(d, changes, async (input) => {
    assert.equal(input.fields["page.slides.1.title"], d.page.slides[1]!.title);
    assert.ok(!("page.slides.0.title" in input.fields));
    assert.ok(!("stories.stories.0.scenes.0.title" in input.fields));
    return [{ path: "page.slides.1.title", text: "Una conversación más amplia", reason: "Creció el volumen." }];
  });
  assert.ok(report.some((row) => row.kind === "slide" && row.reason === "Creció el volumen."));
  assert.ok(report.some((row) => row.kind === "story" && row.id === "a" && /menciones/i.test(row.reason)));
  d.page.slides[1]!.title = syntheticDocument.page.slides[1]!.title;
  assert.deepEqual(d, syntheticDocument);
  for (const [path, text] of [
    ["page.slides.0.title", "Otro título"],
    ["page.slides.1.layout", "full"],
    ["page.slides.1.title", "{{ref:q_000000000002.mentions}}"],
    ["page.slides.1.title", "Otra cifra"],
  ] as const) {
    await assert.rejects(
      reviseTexts(d, changes, async () => [
        { path, text, reason: text === "Otra cifra" ? "USD $10" : "Nuevo resultado." },
      ]),
      /edition_invalid|referencia_cambiada/,
    );
  }
});
