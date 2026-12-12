import test from "node:test";
import assert from "node:assert/strict";
import { SIGNAL_MENTION_ATTRIBUTES_RETRY_MS_V1, SIGNAL_MENTION_ATTRIBUTES_TURN_V1, startSignalMentionAttributesDrainerV1 } from "./signal-mention-attributes-job";

const database = (ready: boolean) => ({ query: async () => ({ rows: [{ ready }] }) }) as never;
const settle = () => new Promise(resolve => setTimeout(resolve, 20));
const map = (n: number) => ({ workspace_id: "w", map_id: `map-${n}` });
const done = (map_id: string) => ({ map_id, mentions: 10, written: 3, sources_digest: "sha256:0", refreshed_at: "now", changed: true });

test("the worker refreshes the maps whose kept attributes are behind, a few each turn, until none is", async () => {
  const behind = [map(1), map(2)], refreshed: string[] = [];
  const drainer = startSignalMentionAttributesDrainerV1({ database: database(true), interval_ms: 60_000,
    find: async () => behind.shift() ?? null, refresh: async args => { refreshed.push(args.map_id); return done(args.map_id); } });
  await settle(); await drainer.close();
  assert.deepEqual(refreshed, ["map-1", "map-2"]);
  // A turn does not go on for ever: each refresh reads a whole map.
  let asked = 0;
  const busy = startSignalMentionAttributesDrainerV1({ database: database(true), interval_ms: 60_000,
    find: async () => map(++asked), refresh: async args => done(args.map_id) });
  await settle(); await busy.close();
  assert.equal(asked, SIGNAL_MENTION_ATTRIBUTES_TURN_V1);
});

test("a map that could not be refreshed is left alone for a while, and the others go on", async () => {
  let clock = 0, queue = [map(1), map(2)]; const skipped: string[][] = [], tried: string[] = [];
  const drainer = startSignalMentionAttributesDrainerV1({ database: database(true), interval_ms: 15, now: () => clock,
    find: async (_database, skip = []) => { skipped.push([...skip]); return queue.shift() ?? null; },
    refresh: async args => { tried.push(args.map_id); if (args.map_id === "map-1" && clock === 0) throw new Error("statement timeout"); return done(args.map_id); } });
  for (let waits = 0; waits < 100 && skipped.length < 4; waits++) await settle();
  assert.deepEqual(tried, ["map-1", "map-2"]);
  assert.deepEqual(skipped.slice(0, 2), [[], ["map-1"]], "after it failed, the worker asks for the next one that is not it");
  assert.ok(skipped.slice(2).every(skip => skip.length === 1 && skip[0] === "map-1"), "and keeps leaving it out while the wait lasts");
  // Once the wait is over it is asked for again, and tried.
  clock = SIGNAL_MENTION_ATTRIBUTES_RETRY_MS_V1; queue = [map(1)];
  for (let waits = 0; waits < 100 && tried.length < 3; waits++) await settle();
  await settle();
  await drainer.close();
  assert.deepEqual(tried, ["map-1", "map-2", "map-1"]);
  assert.deepEqual(skipped.at(-1), []);
});

test("before the tables exist the worker does nothing", async () => {
  let asked = 0;
  const drainer = startSignalMentionAttributesDrainerV1({ database: database(false), interval_ms: 60_000, find: async () => { asked++; return null; } });
  await settle(); await drainer.close();
  assert.equal(asked, 0);
});

test("the worker says when it is reading a whole map, and only then", async () => {
  let release: () => void = () => undefined; const seen: boolean[] = [];
  const held = new Promise<void>(resolve => { release = resolve; });
  const queue = [map(1)];
  const drainer = startSignalMentionAttributesDrainerV1({ database: database(true), interval_ms: 60_000,
    find: async () => { seen.push(drainer?.refreshing() ?? false); return queue.shift() ?? null; },
    refresh: async args => { seen.push(drainer.refreshing()); await held; return done(args.map_id); } });
  await settle();
  assert.equal(drainer.refreshing(), true);
  release(); await settle(); await drainer.close();
  assert.equal(drainer.refreshing(), false);
  // Looking for a map that is behind is not reading one.
  assert.deepEqual(seen, [false, true, false]);
});
