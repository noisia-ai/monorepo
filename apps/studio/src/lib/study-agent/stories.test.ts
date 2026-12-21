import assert from "node:assert/strict";
import test from "node:test";
import type { Pool } from "pg";
import { fixture, example } from "./eval";
import { freeze } from "./publish";
import { readStories, storyProjection } from "./stories";
import { studyProgress } from "./units";
import { pagePath, storyPath } from "../study-stories/navigation";

test("P5: the player only receives safe resolved stories, stripping source URLs and stale locators", () => {
  const { page, stories } = freeze(fixture(), example, (_, s) => s);
  const scenes = stories.stories.flatMap((s) => s.scenes);
  const chart = scenes.find((s) => s.type === "chart")!;
  const post = scenes.find((s) => s.type === "post")!;
  post.url = "https://post.example.invalid/";
  chart.spec.table.drill = { 0: "old" };
  const projection = storyProjection(page, stories, true);
  assert.doesNotMatch(JSON.stringify(projection), /post\.example\.invalid|"old"|"slides"|"document"/);
  assert.ok(JSON.stringify(storyProjection(page, stories, false)).includes("post.example.invalid"));
  assert.throws(() => storyProjection(page, { ...stories, internal: true }, true));
  post.text = "q_123456789abc";
  assert.throws(() => storyProjection(page, stories, true));
});

test("P5: a recipient may never open the draft or substitute the actor", async () => {
  const previous = { ...process.env };
  Object.assign(process.env, {
    NOISIA_AGENT_ENABLED: "true",
    NOISIA_AGENT_STUDIES_ENABLED: "true",
    NOISIA_STUDY_AGENT_ENABLED: "true",
  });
  try {
    const pool = { connect: () => assert.fail("access rejected before querying") } as unknown as Pool;
    const s = { workspace: "one", actor: "reader", team: false, brand: "brand", organization: "org" };
    const actor = {
      id: "reader",
      userType: "client",
      primaryRole: "client_viewer",
      status: "active",
      organizationId: "org",
    };
    assert.equal(
      await readStories(pool, s, actor, { study: "draft", revision: 3 }, "a".repeat(43)),
      undefined,
    );
    assert.equal(await readStories(pool, s, actor), undefined);
    assert.equal(await readStories(pool, s, { ...actor, id: "other" }, undefined, "a".repeat(43)), undefined);
  } finally {
    process.env = previous;
  }
});
test("P5: the shared link stays in the fragment and a draft keeps its revision", () => {
  const hash = "#" + "x".repeat(43);
  const url = pagePath("/online", 3, undefined, hash, "s04");
  assert.equal(url, "/online?view=page&fromStory=3&slide=s04" + hash);
  assert.equal(storyPath("/online", 3, undefined, hash), "/online/historias/3" + hash);
  assert.equal(
    storyPath("/online", 4, { study: "draft", revision: 8 }),
    "/online/historias/4?study=draft&revision=8",
  );
});
test("P5: one current stage and ordered chapters without identifiers, prompts or stale attempts", () => {
  const progress = studyProgress(
    [
      { name: "plan", status: "done" },
      { name: "hallazgos", status: "done" },
      { name: "apertura", status: "done" },
      { name: "capitulo-c1", status: "failed" },
      { name: "capitulo-c1", status: "done" },
      { name: "capitulo-c2", status: "paused" },
    ],
    fixture(),
  );
  assert.deepEqual(
    progress.filter((s) => s.status === "current"),
    [{ label: "chapter", number: 2, status: "current" }],
  );
  assert.equal(progress.filter((s) => s.status === "done").length, 4);
  assert.equal(progress.at(-1)?.status, "pending");
  assert.doesNotMatch(JSON.stringify(progress), /capitulo-c|prompt|cost|micro_usd/);
});
