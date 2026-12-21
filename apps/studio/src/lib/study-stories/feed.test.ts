import assert from "node:assert/strict";
import test from "node:test";
import { advance, keyAction, storyIndex, storyWindow } from "./feed";

test("position snaps at half a viewport, clamped even during elastic overscroll", () => {
  assert.deepEqual([-600, 0, 399, 400, 1200, 9200].map(y => storyIndex(y, 800, 4)), [0, 0, 0, 1, 2, 3]);
  assert.deepEqual(storyWindow(0, 8), [0, 1]);
  assert.deepEqual(storyWindow(3, 8), [2, 3, 4]);
  assert.deepEqual(storyWindow(7, 8), [6, 7]);
});

test("pause preserves elapsed time and the final scene stays put", () => {
  const times = [500, 700];
  const half = advance({ scene: 0, progress: 0 }, times, 250, false);
  assert.equal(half.progress, 0.5);
  assert.equal(advance(half, times, 2000, true), half);
  const next = advance(half, times, 250, false);
  assert.deepEqual(next, { scene: 1, progress: 0 });
  const last = advance(next, times, 700, false);
  assert.deepEqual(last, { scene: 1, progress: 1 });
  assert.equal(advance(last, times, 700, false), last);
});

test("controls and sheets own the keys while focused", () => {
  for (const key of ["ArrowDown", "j", "PageDown", "ArrowUp", "k", "PageUp", " "]) {
    assert.equal(keyAction(key, true, false), undefined);
    assert.equal(keyAction(key, false, true), undefined);
    assert.equal(keyAction(key, false, false), key === " " ? "pause" : ["j", "PageDown", "ArrowDown"].includes(key) ? 1 : -1);
  }
});

test("horizontal arrows select scenes and respect the focused control", () => {
  assert.equal(keyAction("ArrowRight", false, false), "next");
  assert.equal(keyAction("ArrowLeft", false, false), "previous");
  assert.equal(keyAction("ArrowRight", true, false), undefined);
});
