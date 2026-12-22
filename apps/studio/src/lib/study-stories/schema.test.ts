import test from "node:test";
import assert from "node:assert/strict";
import { sceneTypeSchema, type SceneType } from "./schema";
import { syntheticDocument, syntheticResolvedStories } from "../study-spec/fixtures";
import { storiesSchema } from "../study-spec/layers";
import { resolvedStoriesSchema } from "../study-spec/resolved";

const all = syntheticDocument.stories!.stories.flatMap(s => s.scenes);
const valid = (scene: unknown) => storiesSchema.safeParse({ stories: [{ id: "a", title: "Demo", kind: "capitulo", scenes: [scene, all[0]] }] }).success;
const long = (n: number) => "x".repeat(n + 1);
const invalid: Record<SceneType, object> = {
  hook: { text: long(90) }, stat: { label: long(110) }, split: { caption: long(140) }, tension: { want: long(90) },
  quote: { text: long(260) }, takeaway: { text: long(140) }, cover: { title: long(90) },
  base: { networks: Array(7).fill("Example") }, answers: { items: [] }, post: { platform: long(30) },
  empty: { bubbles: ["Only"] }, bet: { text: long(140) }, closing: { answer: long(140) }, chart: { focus: long(90) },
};
for (const type of sceneTypeSchema.options) {
  test(type + " requires its source slide and obeys its limits", () => {
    const scene = all.find(s => s.type === type)!;
    assert.ok(valid(scene));
    assert.ok(!valid({ ...scene, ...invalid[type] }));
    assert.ok(!valid({ ...scene, from_slide: undefined }));
    if ("note" in scene) assert.ok(!valid({ ...scene, note: undefined }));
  });
}
test("numbers need a reference and a base, including optional tension figures", () => {
  const stat = all.find(s => s.type === "stat")!;
  for (const value of [60, "60", { value: 60, text: "60" }, { ref: "60", field: "x" }, { ref: "q_000000000001[k=]", field: "x" }])
    assert.ok(!valid({ ...stat, value }));
  const tension = { ...all.find(s => s.type === "tension"), value: stat.value };
  assert.ok(!valid(tension));
  assert.ok(valid({ ...tension, note: "Base" }));
  for (const type of ["compare", "journey"]) assert.ok(!valid({ ...stat, type }));
});
test("scene count is structural, editorial pacing belongs to gates", () => {
  for (const count of [1, 2, 3, 5, 7, 8]) {
    const scenes = Array(count).fill(all[0]);
    assert.equal(storiesSchema.safeParse({ stories: [{ id: "a", title: "Demo", kind: "capitulo", scenes }] }).success, count >= 2 && count <= 7);
  }
});
test("only the resolved chart can have a poster, which can be deferred", () => {
  const scene = all.find(s => s.type === "chart")!;
  assert.ok(!valid({ ...scene, poster: "<svg/>" }));
  assert.ok(!valid({ ...scene, spec: { block: "arbitrary" } }));
  const block = syntheticDocument.page.slides[2]!.blocks[0]!;
  assert.ok(block.component === "chart" && valid({ ...scene, spec: block.chart }));
  const saved = resolvedStoriesSchema.parse(syntheticResolvedStories);
  for (const story of saved.stories) for (const item of story.scenes) if (item.type === "chart") delete item.poster;
  assert.ok(resolvedStoriesSchema.safeParse(saved).success);
  assert.ok(!storiesSchema.safeParse(saved).success);
  assert.ok(!resolvedStoriesSchema.safeParse(syntheticDocument.stories).success);
});

test("quote and post use the displayed length even when the source encodes punctuation", () => {
  for (const type of ["quote", "post"]) {
    const scene = all.find(s => s.type === type)!;
    const text = "a".repeat(259) + "&apos;";
    assert.ok(valid({ ...scene, text }));
    assert.ok(!valid({ ...scene, text: text + "b" }));
  }
});
