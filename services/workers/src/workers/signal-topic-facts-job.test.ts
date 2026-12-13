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
