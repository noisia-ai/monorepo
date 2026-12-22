import assert from "node:assert/strict";
import test from "node:test";
import { containsQuote } from "./quote-text";
import { anonymousExcerpt } from "./data-capture";

test("capture decodes entities as text before masking the writer and handles", () => {
  assert.equal(anonymousExcerpt("Brasaluz&apos;s &amp; caf&#233; &#64;persona", null), "Brasaluz's & café …");
  assert.equal(anonymousExcerpt("Hola Mar&#237;a", "María"), "Hola …");
});

test("literal verification decodes either side once and never accepts paraphrases or fragments of entities", () => {
  const source = "Prefiero Brasaluz&apos;s &amp; café.";
  assert.ok(containsQuote(source, "Brasaluz's & café"));
  assert.ok(containsQuote("Prefiero Brasaluz's & café.", "Brasaluz&#x27;s &amp; café"));
  assert.ok(!containsQuote(source, "Brasaluz's & té"));
  assert.ok(!containsQuote(source, "apos;"));
  assert.ok(!containsQuote(source, "&#32;"));
  assert.ok(!containsQuote("Brasaluz&amp;apos;s", "Brasaluz's"));
});
