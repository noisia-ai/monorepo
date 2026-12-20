import assert from "node:assert/strict";
import test from "node:test";
import { sanitizeFree } from "./free";

test("only balanced inert markup and study classes survive", () => {
  assert.equal(sanitizeFree('<div class="study-grid other"><b>Here & there'), '<div class="study-grid"><b>Here &amp; there</b></div>');
  for (const input of ['<script src="https://bad.invalid"></script>', '<style>@import "x"</style>',
    '<a href="javascript:void(0)">example</a>', '<iframe srcdoc="<script>"></iframe>',
    '<svg><foreignObject><img src=x onerror=run()></foreignObject></svg>', '<math><mtext><form><input autofocus></form>',
    '<div class="study-lead" onclick="run()">test</div>', '<p style="background:url(https://bad.invalid)">test</p>',
    '<meta http-equiv=refresh content="1;https://bad.invalid">', '<a ping="x">text</a>', '<p/onload=run()>', '<!--><script>test</script>']) {
    assert.doesNotMatch(sanitizeFree(input), /<(?:script|style|iframe|form|svg|img|meta|a\b|input)|<[^>]*(?:on\w+|href|src|style)\s*=/i);
  }
});

test("13 · oversized and deeply nested free blocks degrade safely", () => {
  const deep = sanitizeFree("<div>".repeat(25)+"<script>text</script>");
  assert.doesNotMatch(deep,/<script>/);
  assert.ok((deep.match(/<div>/g) ?? []).length <= 24);
  assert.ok(sanitizeFree("a".repeat(40001)).length <= 40000);
});

test("preserves named and numeric character references as inert text", () => {
  for (const text of ["R&amp;D &lt;delivery&gt; &#169; &#xA9;", "&lt;script&gt;", "&#60;img onerror=run()&#62;", "&amp;lt;"]) {
    assert.equal(sanitizeFree("<p>"+text+"</p>"), "<p>"+text+"</p>");
  }
  assert.equal(sanitizeFree("A & B & C"), "A &amp; B &amp; C");
});
