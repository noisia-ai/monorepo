import assert from "node:assert/strict";
import test from "node:test";
import { containsQuote } from "./quote-text";
import { anonymousExcerpt } from "./data-capture";

test("capture decodes entities as text before masking the writer and handles", () => {
  assert.equal(anonymousExcerpt("Mcdonald&apos;s &amp; caf&#233; &#64;persona", null), "Mcdonald's & café …");
  assert.equal(anonymousExcerpt("Hola Mar&#237;a", "María"), "Hola …");
});

test("literal verification decodes either side once and never accepts paraphrases or fragments of entities", () => {
  const source = "Prefiero Mcdonald&apos;s &amp; café.";
  assert.ok(containsQuote(source, "Mcdonald's & café"));
  assert.ok(containsQuote("Prefiero Mcdonald's & café.", "Mcdonald&#x27;s &amp; café"));
  assert.ok(!containsQuote(source, "Mcdonald's & té"));
  assert.ok(!containsQuote(source, "apos;"));
  assert.ok(!containsQuote(source, "&#32;"));
  assert.ok(!containsQuote("Mcdonald&amp;apos;s", "Mcdonald's"));
});
