import assert from "node:assert/strict";
import test from "node:test";
import React, { createElement } from "react";
import { chromium } from "playwright";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { syntheticResolvedStories } from "../study-spec/fixtures";
import { resolvedStoriesSchema } from "../study-spec/resolved";
import { assertClientSafe } from "../study-spec/privacy";
import { UiStoryChart } from "../../components/ui/UiStoryChart";
import { sourceText } from "../../components/ui/UiStoryScenes";
import { UiStoryPlayer } from "../../components/ui/UiStoryPlayer";
import { storyDocument, renderStoryScenes } from "./render";
import en from "../../../messages/en-US.json";
import es from "../../../messages/es-MX.json";

Object.assign(globalThis, { React });
for (const locale of ["en-US", "es-MX"] as const) {
  test(locale + " renders fourteen scenes in a sealed document and the shared player is safe", () => {
    const kinds = new Set<string>();
    for (const scene of syntheticResolvedStories.stories.flatMap(s => s.scenes)) {
      const html = storyDocument(scene, locale);
      assert.match(html, /default-src 'none'/);
      assert.doesNotMatch(html, /<script|<a |@import|transform:scale/);
      assert.match(html, /role="img" aria-label=".+?"/);
      assert.match(html, /data:font\/ttf;base64/);
      assertClientSafe(html.split("<body>")[1]);
      if (scene.type === "chart") {
        assert.match(html, /<img [^>]*src="data:image\/svg\+xml/);
        assert.doesNotMatch(html, /_echarts_instance_|data-study-chart/);
        const draft = renderToStaticMarkup(createElement(UiStoryChart, { scene: { ...scene, poster: undefined }, active: false }));
        assert.match(draft, /ui-skeleton/);
        const generated = storyDocument({ ...scene, poster: undefined }, locale);
        assert.match(generated, /<img [^>]*src="data:image\/svg\+xml/);
        assert.doesNotMatch(generated, /ui-skeleton/);
        assert.doesNotMatch(draft, /<img|data-study-chart/);
        assert.throws(() => storyDocument({ ...scene, poster: "<svg><script/></svg>" }, locale), /missing_story_poster/);
      }
      kinds.add(scene.type);
    }
    assert.equal(kinds.size, 14);
    const messages = locale === "en-US" ? en : es;
    const props = { resolved: syntheticResolvedStories, role: "client" as const, shared: true, studyHref: "/ui/study", storiesHref: "/ui/study-stories" };
    assertClientSafe(props);
    const provider = { locale, timeZone: "UTC", messages, children: createElement(UiStoryPlayer, props) };
    const html = renderToStaticMarkup(createElement(NextIntlClientProvider, provider));
    assertClientSafe(html);
    assert.ok(html.includes(messages.StudyStories.evidence));
    assert.equal(html.match(/data-story-canvas="/g)?.length, 1);
    assert.match(html, /data-story-still/);
    assert.doesNotMatch(html, /role="feed"[^>]*aria-live/);
    assert.doesNotMatch(html, /example\.invalid/);
  });
}
test("untrusted text stays text, attribution stays off canvas", async () => {
  const html = storyDocument({ type: "post", from_slide: "s08", text: "@person <script>bad()</script>", platform: "Blog",
    url: "https://example.invalid/post" }, "es-MX");
  assert.doesNotMatch(html, /@person|<script>|example\.invalid/);
  assert.match(html, /&lt;script&gt;/);
  const data = structuredClone(syntheticResolvedStories);
  const post = data.stories.flatMap(s => s.scenes).find(s => s.type === "post")!;
  post.url = "javascript:alert(1)";
  assert.equal(resolvedStoriesSchema.safeParse(data).success, false);
  post.url = "https://example.invalid/post";
  assert.equal(resolvedStoriesSchema.safeParse(data).success, true);
  assert.equal(sourceText("Correo a.b+test@example.invalid. Y @test."), "Correo. Y.");
  assert.equal(sourceText("Escribe a o'brien+tag@ejemplo.com.mx."), "Escribe a.");
  await assert.rejects(renderStoryScenes(syntheticResolvedStories, { language: "fr" as "en-US" }), /invalid_story_language/);
  await assert.rejects(renderStoryScenes(syntheticResolvedStories, { stories: ["a", "b", "c"] }), /invalid_story_selection/);
});

test("the total deadline includes waiting and launch, and a late browser is closed", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let launched!: () => void;
  const pending = new Promise<void>(resolve => { launched = resolve; });
  const close = t.mock.fn(async () => {});
  const launch = t.mock.method(chromium, "launch", async () => {
    await pending;
    return { close };
  });
  const first = renderStoryScenes(syntheticResolvedStories);
  const queued = renderStoryScenes(syntheticResolvedStories);
  await Promise.resolve();
  assert.equal(launch.mock.callCount(), 1);
  t.mock.timers.tick(60_000);
  await Promise.all([first, queued].map(job => assert.rejects(job, /story_render_timeout/)));
  launched();
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.equal(close.mock.callCount(), 1);
  assert.equal(launch.mock.callCount(), 1);
});

test("R22 every scene has a background offline, including charts and missing photos",()=>{
  for(const scene of syntheticResolvedStories.stories.flatMap(s=>s.scenes)){
    const html=storyDocument(scene,"es-MX");
    assert.ok(html.includes("data-story-background=") && html.includes("data:image/jpeg;base64,"),scene.type);
    if(scene.type==="closing") assert.ok(html.includes("data-story-logo="));
  }
});

test("the brand controls the founders' credit, including the accessible scene label", () => {
  const scene = { type: "closing", from_slide: "s13", answer: "Entrega a tiempo.", signature: "Firma de ejemplo" } as const;
  const branded = storyDocument(scene, "es-MX", undefined, { logo: "noisia" });
  assert.match(branded, /Ferdinand Meister y David Alfaro/);
  assert.doesNotMatch(branded, /Firma de ejemplo/);
  const neutral = storyDocument(scene, "es-MX", undefined, { logo: "ninguno" });
  assert.match(neutral, /Firma de ejemplo/);
  assert.doesNotMatch(neutral, /data-story-logo|Ferdinand Meister/);
});
