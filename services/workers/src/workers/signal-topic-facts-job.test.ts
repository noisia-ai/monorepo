import assert from "node:assert/strict";
import test from "node:test";
import { startTopicFactsDrainer } from "./signal-topic-facts-job";

const database = (ready: boolean) => ({ query: async () => ({ rows: [{ ready }] }) }) as never;
test("topic refresh waits for 0317 and yields to the attribute refresh", async () => {
  let seeded = 0;
  for (const ready of [true, false]) {
    const worker = startTopicFactsDrainer({
      database: database(ready),
      busy: () => ready,
      seed: async () => {
        seeded++;
      },
    });
    await worker.close();
  }
  assert.equal(seeded, 0);
});
test("the drainer starts once, cannot overlap and joins the current build on shutdown", async () => {
  let finish!: () => void, started!: () => void;
  const gate = new Promise<void>((resolve) => (finish = resolve));
  const busy = new Promise<void>((resolve) => (started = resolve));
  let seeds = 0,
    jobs = 0;
  const worker = startTopicFactsDrainer({
    database: database(true),
    interval: 3,
    seed: async () => {
      seeds++;
    },
    next: async () => "example",
    refresh: async () => {
      jobs++;
      started();
      await gate;
      return "built";
    },
  });
  await busy;
  assert.equal(worker.refreshing(), true);
  await new Promise((r) => setTimeout(r, 15));
  const close = worker.close();
  finish();
  await close;
  assert.equal(worker.refreshing(), false);
  assert.deepEqual([seeds, jobs], [1, 1]);
});
test("failed refreshes have a cooldown, and other work proceeds", async () => {
  const choices: string[][] = [];
  const worker = startTopicFactsDrainer({
    database: database(true),
    interval: 5,
    seed: async () => {},
    next: async (_db, failed) => {
      choices.push(failed);
      return failed.length ? undefined : "example";
    },
    refresh: async () => {
      throw Error("temporary");
    },
  });
  try {
    for (let i = 0; i < 50 && choices.length < 2; i++) await new Promise((r) => setTimeout(r, 10));
    assert.deepEqual(choices.slice(0, 2), [[], ["example"]]);
  } finally {
    await worker.close();
  }
});

test("backoff doubles per workspace, yields to other brands and reports only safe diagnostics",async()=>{
  let now=0;
  let calls=0;
  const warnings: Record<string,unknown>[]=[];
  const worker=startTopicFactsDrainer({
    now:()=>now,database:database(true),interval:1000000,seed:async()=>{},
    warn:(_,info)=>warnings.push(info),
    next:async(_db,cooling,_inspected,retrying)=>{
      if(cooling.includes("blocked"))return "other";
      if(calls>0)assert.deepEqual(retrying,["blocked"]);
      return "blocked";
    },
    refresh:async(_db,workspace,observe)=>{
      if(workspace==="other")return "built";
      calls++;
      observe?.("queue","brand");
      observe?.("refreshRegistryFacets");
      throw Object.assign(new Error(calls===1?"canceling statement due to statement timeout":"sensitive row"),{
        code:"57014",detail:"sensitive row"
      });
    }
  });
  try {
    await worker.run();
    assert.equal(calls,1);
    now=59999;await worker.run();assert.equal(calls,1);
    now=60000;await worker.run();assert.equal(calls,2);
    now=179999;await worker.run();assert.equal(calls,2);
    now=180000;await worker.run();assert.equal(calls,3);
    assert.deepEqual(warnings.map(w=>w.retry_ms),[60000,120000,240000]);
    assert.equal(warnings[0]?.step,"refreshRegistryFacets");
    assert.equal(warnings[0]?.brand_id,"brand");
    assert.equal(warnings[0]?.code,"57014");
    assert.equal(warnings[0]?.message,"canceling statement due to statement timeout");
    assert.doesNotMatch(JSON.stringify(warnings),/sensitive row/);
  } finally {await worker.close()}
});
