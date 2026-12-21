import assert from "node:assert/strict";
import test from "node:test";
import { Window } from "happy-dom";
import { measureScene } from "./measure";

test("measure the active page, distinguish collisions, clipping and safe margins", () => {
  const w = new Window();
  const { document, DOMRect } = w;
  Object.assign(globalThis, { document, Element: w.Element, Comment: w.Comment, Text: w.Text, SVGElement: w.SVGElement,
    HTMLStyleElement: w.HTMLStyleElement, getComputedStyle: w.getComputedStyle.bind(w) });
  assert.deepEqual(measureScene(), ["missing_canvas"]);
  document.body.innerHTML = '<div data-story-safe></div><article data-slot aria-hidden="false"><div data-story-safe><p></p><p></p></div></article>';
  const safe = document.querySelector("article div")!;
  const [first, second] = safe.children;
  safe.getBoundingClientRect = () => new DOMRect(84, 150, 912, 1390);
  first!.getBoundingClientRect = () => new DOMRect(100, 150, 600, 150);
  second!.getBoundingClientRect = () => new DOMRect(100, 300, 600, 200);
  assert.deepEqual(measureScene(), []);
  second!.getBoundingClientRect = () => new DOMRect(70, 250, 600, 200);
  Object.defineProperties(second!, { clientWidth: { value: 600 }, scrollWidth: { value: 650 } });
  assert.deepEqual(measureScene().sort(), ["clipping", "outside_safe_area", "overlap"]);
});
