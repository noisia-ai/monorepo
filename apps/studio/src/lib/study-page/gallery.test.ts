import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { syncBuiltinESMExports } from "node:module";
import test, { type TestContext } from "node:test";
import threads, { type WorkerOptions } from "node:worker_threads";
import { galleryDocument } from "./gallery";

function failingWorker(t: TestContext) {
  const attempts: WorkerOptions[] = [];
  class Failed extends EventEmitter {
    constructor(_path: string, options: WorkerOptions) {
      super();
      attempts.push(options);
      queueMicrotask(() => { this.emit("error", Error("missing source")); this.emit("exit",1); });
    }
  }
  const original = threads.Worker;
  threads.Worker = Failed as unknown as typeof threads.Worker;
  syncBuiltinESMExports();
  t.after(() => { threads.Worker = original; syncBuiltinESMExports(); });
  return attempts;
}

test("production gallery is closed by default before starting a worker", async t => {
  const attempts = failingWorker(t);
  const env = process.env;
  process.env = {...env, NODE_ENV:"production"};
  delete process.env.NOISIA_STUDY_GALLERY_RENDER;
  t.after(() => { process.env = env; });
  await assert.rejects(galleryDocument("en-US","print",false), /gallery_disabled/);
  assert.equal(attempts.length,0);
});

test("gallery workers run with a finite heap", async t => {
  const attempts = failingWorker(t);
  await assert.rejects(galleryDocument("en-US","read",false), /missing source/);
  const cap = attempts[0]?.resourceLimits?.maxOldGenerationSizeMb;
  assert.ok(cap && cap > 0 && Number.isFinite(cap));
});

test("failed gallery variants cool down before retry", async t => {
  const attempts = failingWorker(t);
  t.mock.timers.enable({apis:["Date","setTimeout"]});
  const render = () => galleryDocument("es-MX","read",true);
  await assert.rejects(render(), /missing source/);
  await assert.rejects(render(), /missing source/);
  assert.equal(attempts.length,1);
  await assert.rejects(galleryDocument("es-MX","print",true), /missing source/);
  assert.equal(attempts.length,2);
  t.mock.timers.tick(60_000);
  await assert.rejects(render(), /missing source/);
  assert.equal(attempts.length,3);
});
