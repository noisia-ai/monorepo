import test from "node:test";
import assert from "node:assert/strict";
import { signalMonitoringTimezoneV1, SIGNAL_MONITORING_AGGREGATES_RETRY_MS_V1, startSignalMonitoringAggregatesDrainerV1 } from "./signal-monitoring-aggregates-job";

const database = (ready: boolean) => ({ query: async () => ({ rows: [{ ready }] }) }) as never;
const settle = () => new Promise(resolve => setTimeout(resolve, 20));
const behind = (workspace: string, conversation_segment: "conversation" | "all" | "advertising" | "hashtags" = "conversation", timezone: string | null = "America/Mexico_City") =>
  ({ workspace_id: workspace, conversation_segment, timezone });
const kept = (args: { workspace_id: string; conversation_segment: string }, computed = true) => ({ ...args, map_id: "map", computed, kept: true }) as never;

test("the worker computes one view a turn, with the brand's time zone, and waits for the next minute", async () => {
  const queue = [behind("w1"), behind("w1", "all")], asked: unknown[] = [];
  const drainer = startSignalMonitoringAggregatesDrainerV1({ database: database(true), interval_ms: 60_000,
    find: async () => queue.shift() ?? null, refresh: async args => { asked.push([args.workspace_id, args.conversation_segment, args.timezone]); return kept(args); } });
  await settle(); await drainer.close();
  // Each one reads a whole map: the second waits for the next turn.
  assert.deepEqual(asked, [["w1", "conversation", "America/Mexico_City"]]);
  assert.equal(queue.length, 1);
});

test("a view that could not be computed, or a brand with nothing to keep, is left alone for a while", async () => {
  let clock = 0, queue = [behind("w1"), behind("w2"), behind("w3")]; const skipped: string[][] = [], tried: string[] = [];
  const drainer = startSignalMonitoringAggregatesDrainerV1({ database: database(true), interval_ms: 15, now: () => clock,
    find: async (_database, skip = []) => { skipped.push([...skip]); return queue.shift() ?? null; },
    refresh: async args => { tried.push(args.workspace_id);
      if (args.workspace_id === "w1" && clock === 0) throw new Error("canceling statement due to statement timeout");
      if (args.workspace_id === "w2") return { ...args, map_id: null, computed: false, kept: false } as never;
      return kept(args); } });
  for (let waits = 0; waits < 100 && skipped.length < 5; waits++) await settle();
  assert.deepEqual(tried, ["w1", "w2", "w3"]);
  assert.deepEqual(skipped.slice(0, 3), [[], ["w1:conversation"], ["w1:conversation", "w2:conversation"]]);
  assert.ok(skipped.slice(3).every(skip => skip.length === 2), "both are left out while the wait lasts; the one that was kept is not");
  // Once the wait is over they are looked at again.
  clock = SIGNAL_MONITORING_AGGREGATES_RETRY_MS_V1; queue = [behind("w1")];
  for (let waits = 0; waits < 100 && tried.length < 4; waits++) await settle();
  await settle(); await drainer.close();
  assert.deepEqual(tried, ["w1", "w2", "w3", "w1"]);
  assert.deepEqual(skipped.at(-1), []);
});

test("before the table exists the worker does nothing, and a kept view that is current is not an error", async () => {
  let asked = 0;
  const early = startSignalMonitoringAggregatesDrainerV1({ database: database(false), interval_ms: 60_000, find: async () => { asked++; return null; } });
  await settle(); await early.close();
  assert.equal(asked, 0);
  const skipped: string[][] = [];
  const current = startSignalMonitoringAggregatesDrainerV1({ database: database(true), interval_ms: 15,
    find: async (_database, skip = []) => { skipped.push([...skip]); return skipped.length === 1 ? behind("w1") : null; }, refresh: async args => kept(args, false) });
  for (let waits = 0; waits < 100 && skipped.length < 2; waits++) await settle();
  await current.close();
  assert.deepEqual(skipped.slice(0, 2), [[], []]);
});

test("the page asks with the brand's time zone in its canonical spelling", () => {
  assert.equal(signalMonitoringTimezoneV1("America/Mexico_City"), "America/Mexico_City");
  assert.equal(signalMonitoringTimezoneV1("america/mexico_city"), "America/Mexico_City");
  assert.equal(signalMonitoringTimezoneV1(null), "UTC");
  // One that cannot be read is asked as it is: the reader falls back for it the same way the page's does.
  assert.equal(signalMonitoringTimezoneV1("Not/A_Zone"), "Not/A_Zone");
});

test("while the labels kept per mention are being written again in this worker, no view is computed", async () => {
  let busy = true, looked = 0; const computed: string[] = [];
  const drainer = startSignalMonitoringAggregatesDrainerV1({ database: database(true), interval_ms: 15, busy_elsewhere: () => busy,
    find: async () => { looked++; return behind("w1"); }, refresh: async args => { computed.push(args.workspace_id); return kept(args); } });
  for (let waits = 0; waits < 5; waits++) await settle();
  // Not even the look is made: the other read has the sessions.
  assert.deepEqual([looked, computed.length], [0, 0]);
  busy = false;
  for (let waits = 0; waits < 100 && !computed.length; waits++) await settle();
  await drainer.close();
  assert.ok(computed.length >= 1 && computed.every(workspace => workspace === "w1"));
  // One that starts while this step was looking is waited for too.
  let asked = 0; const late: string[] = [];
  const other = startSignalMonitoringAggregatesDrainerV1({ database: database(true), interval_ms: 60_000, busy_elsewhere: () => asked++ > 0,
    find: async () => behind("w2"), refresh: async args => { late.push(args.workspace_id); return kept(args); } });
  await settle(); await other.close();
  assert.deepEqual(late, []);
});

test("after it starts, the worker asks for every view not looked at since then, not only the ones something moved", async () => {
  const since: Array<Date | null | undefined> = [];
  const drainer = startSignalMonitoringAggregatesDrainerV1({ database: database(true), interval_ms: 60_000, now: () => Date.parse("2026-12-12T15:00:00.000Z"),
    find: async (_database, _skip, started) => { since.push(started); return null; } });
  await settle(); await drainer.close();
  // A new version of the server may compute a view from other things than the one that kept it: nothing in the data
  // says so, so each kept view is looked at once, and one that is still right is only confirmed.
  assert.deepEqual(since.map(at => at?.toISOString()), ["2026-12-12T15:00:00.000Z"]);
});
