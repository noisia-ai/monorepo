import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { redirectShared } from "./navigation";

function browser(t: TestContext) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const frames = new Map<number, FrameRequestCallback>();
  let serial = 0;
  const calls: string[] = [];
  const source = "https://example.invalid/studies#share";
  const location = { origin: new URL(source).origin, href: source, replace: (url: string) => calls.push(url) };
  const globals = {
    location,
    requestAnimationFrame(fn: FrameRequestCallback) {
      frames.set(++serial, fn);
      return serial;
    },
    cancelAnimationFrame(id: number) { frames.delete(id); },
  };
  Object.assign(globalThis, globals);
  t.after(() => { for (const name of Object.keys(globals)) Reflect.deleteProperty(globalThis, name); });
  function paint() {
    for (const [key, fn] of [...frames]) {
      frames.delete(key);
      fn(0);
    }
  }
  return { paint, calls, location };
}

test("a background tab opens a shared study once even without animation frames", (t) => {
  const { paint, calls } = browser(t);
  redirectShared("/stories/1#share");
  t.mock.timers.tick(1000);
  assert.deepEqual(calls, ["https://example.invalid/stories/1#share"]);
  paint();
  paint();
  assert.equal(calls.length, 1);
});

test("a failed delayed navigation reports failure to the reader exactly once", (t) => {
  const { paint, calls } = browser(t);
  let failures = 0;
  redirectShared("https://other.invalid/", () => { failures++; });
  paint();
  paint();
  t.mock.timers.tick(1000);
  assert.equal(failures, 1);
  assert.deepEqual(calls, []);
});

test("two paints win the race, and changing the fragment or unmounting cancels the redirect", (t) => {
  const { paint, calls, location } = browser(t);
  redirectShared("/stories/1#share");
  paint();
  assert.deepEqual(calls, []);
  paint();
  assert.equal(calls.length, 1);
  redirectShared("/stories/2#share")();
  redirectShared("/stories/3#share");
  location.href += "-changed";
  t.mock.timers.tick(1000);
  paint();
  paint();
  assert.deepEqual(calls, ["https://example.invalid/stories/1#share"]);
});
