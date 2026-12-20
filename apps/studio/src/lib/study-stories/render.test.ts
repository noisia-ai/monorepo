import assert from "node:assert/strict";
import test from "node:test";
import React, { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { syntheticResolvedStories } from "../study-spec/fixtures";
import { assertClientSafe } from "../study-spec/privacy";
import { UiStoryPlayer } from "../../components/ui/UiStoryPlayer";
import { storyDocument, renderStoryScenes } from "./render";
import en from "../../../messages/en-US.json";
import es from "../../../messages/es-MX.json";

Object.assign(globalThis, { React });
for (const locale of ["en-US", "es-MX"] as const) {
  test(locale + " renders thirteen text scenes in a sealed document and the shared player is safe", () => {
    const kinds = new Set<string>();
    for (const scene of syntheticResolvedStories.stories.flatMap(s => s.scenes)) {
      if (scene.type === "chart") continue;
      const html = storyDocument(scene, locale);
      assert.match(html, /default-src 'none'/);
      assert.doesNotMatch(html, /<script|<a |@import|transform:scale/);
      assert.match(html, /role="img" aria-label=".+?"/);
      assert.match(html, /data:font\/ttf;base64/);
      assertClientSafe(html.split("<body>")[1]);
      kinds.add(scene.type);
    }
    assert.equal(kinds.size, 13);
    const messages = locale === "en-US" ? en : es;
    const props = { resolved: syntheticResolvedStories, role: "client" as const, shared: true, studyHref: "/ui/study", storiesHref: "/ui/study-stories" };
    assertClientSafe(props);
    const provider = { locale, timeZone: "UTC", messages, children: createElement(UiStoryPlayer, props) };
    const html = renderToStaticMarkup(createElement(NextIntlClientProvider, provider));
    assertClientSafe(html);
    assert.ok(html.includes(messages.StudyStories.evidence));
    assert.equal(html.match(/data-story-canvas="/g)?.length, 2);
    assert.doesNotMatch(html, /example\.invalid/);
  });
}
test("untrusted text stays text, attribution stays off canvas", async () => {
  const html = storyDocument({ type: "post", from_slide: "s08", text: "@person <script>bad()</script>", platform: "Blog",
    url: "https://example.invalid/post" }, "es-MX");
  assert.doesNotMatch(html, /@person|<script>|example\.invalid/);
  assert.match(html, /&lt;script&gt;/);
  await assert.rejects(renderStoryScenes(syntheticResolvedStories, { stories: ["a", "b", "c"] }), /invalid_story_selection/);
});
