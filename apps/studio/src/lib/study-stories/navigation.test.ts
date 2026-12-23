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

test("legacy story page sends a team with two releases to chooseStory and rejects client overrides", async () => {
  const { readFileSync } = await import("node:fs");
  const { compileFunction } = await import("node:vm");
  const { transformSync } = await import("esbuild");
  const page = new URL("../../app/(app-brand)/brands/[slug]/studies/online/historias/[studyId]/page.tsx", import.meta.url);
  const load = compileFunction(transformSync(readFileSync(page, "utf8"), { loader:"tsx", format:"cjs" }).code, ["module","require"]);
  for (const team of [true, false]) {
    const releases = [{id:"a",published:true},{id:"b",published:true}];
    const modules: Record<string,unknown> = {
      "@/lib/auth/app-guards": { requireBrandSection: async () => ({team}) },
      "../../scope": { scope: (s:unknown) => ({s}) },
      "next/navigation": { notFound: () => { throw Error("404"); }, redirect: (path:string) => { throw Error(path); } },
      "@/lib/study-agent/catalog": { composerEnabled: () => true },
      "@/lib/study-stories/navigation": await import("./navigation"),
      "@noisia/db/study-revisions": { availableStudies: async () => { assert.ok(team); return releases; } },
      "@noisia/db/study-publication": { studyPublication: () => assert.fail("must not read a release") },
    };
    const entry = {exports: {} as typeof import("../../app/(app-brand)/brands/[slug]/studies/online/historias/[studyId]/page")};
    load(entry,(id:string)=>modules[id] ?? {});
    await assert.rejects(entry.exports.default({
      params:Promise.resolve({slug:"brand",studyId:"3"}),
      searchParams:Promise.resolve(team ? {} : {published:"a"}),
    }), {message:team ? "/brands/brand/studies/online?chooseStory=3" : "404"});
  }
});
