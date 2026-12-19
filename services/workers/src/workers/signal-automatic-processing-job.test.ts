import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SIGNAL_WORKSPACE_EMBEDDING_PROFILE_V1 } from "@noisia/query-engine";
import { signalAutomaticProcessingAvailableV1, startSignalAutomaticProcessingDrainerV1 } from "./signal-automatic-processing-job";
import { startMassLabelingExtensionDrainerV2 } from "./signal-mass-labeling-extension-job";

const database = (ready: boolean) => ({ query: async () => ({ rows: [{ ready }] }) }) as never;
const settle = () => new Promise(resolve => setTimeout(resolve, 20));
const nothingOwed = async () => [];
const keys = { TYPESAFE_API_KEY: "key-of-the-test", VOYAGE_API_KEY: "key-of-the-test", NOISIA_WORKSPACE_EMBEDDINGS_PROVIDER_ENABLED: "true", NOISIA_SIGNAL_LISTENING_ENABLED: "true" };

test("each turn starts what there is to start, with the worker's own profile of vectors and what it can send today", async () => {
  const turns: Array<Record<string, unknown>> = [];
  const drainer = startSignalAutomaticProcessingDrainerV1({ database: database(true), interval_ms: 60_000, env: keys, carry: nothingOwed,
    advance: async args => { turns.push(args as never); return [{ workspace_id: "w", step: "extension", target: "7", outcome: "requested", code: null }]; } });
  await settle(); await drainer.close();
  assert.equal(turns.length, 1);
  assert.equal(turns[0]!.embedding_profile, SIGNAL_WORKSPACE_EMBEDDING_PROFILE_V1);
  assert.deepEqual(turns[0]!.available, { vectors: true, classification: true, listening: true });
});

test("before its tables exist, and with the worker's switch off, it does nothing", async () => {
  let turns = 0;
  const advance = async () => { turns++; return []; };
  const missing = startSignalAutomaticProcessingDrainerV1({ database: database(false), interval_ms: 60_000, env: keys, advance, carry: nothingOwed });
  await settle(); await missing.close();
  const off = startSignalAutomaticProcessingDrainerV1({ database: database(true), interval_ms: 60_000, env: { ...keys, NOISIA_AUTOMATIC_PROCESSING_ENABLED: "false" }, advance, carry: nothingOwed });
  await settle(); await off.close();
  assert.equal(turns, 0);
  // On unless it says false: the switch of each brand is in the database, and that one is on without a row too.
  const on = startSignalAutomaticProcessingDrainerV1({ database: database(true), interval_ms: 60_000, env: keys, advance, carry: nothingOwed });
  await settle(); await on.close();
  assert.equal(turns, 1);
});

test("a turn that fails does not stop the worker, and the next one runs", async () => {
  let turns = 0;
  const drainer = startSignalAutomaticProcessingDrainerV1({ database: database(true), interval_ms: 15, env: keys, carry: nothingOwed,
    advance: async () => { turns++; if (turns === 1) throw new Error("connection lost"); return []; } });
  await new Promise(resolve => setTimeout(resolve, 80)); await drainer.close();
  assert.ok(turns >= 2);
});

test("what the worker can send is said step by step, by its own keys and switches", () => {
  assert.deepEqual(signalAutomaticProcessingAvailableV1(keys), { vectors: true, classification: true, listening: true });
  assert.deepEqual(signalAutomaticProcessingAvailableV1({}), { vectors: false, classification: false, listening: false });
  assert.deepEqual(signalAutomaticProcessingAvailableV1({ ...keys, NOISIA_JEV_PROVIDER_ENABLED: "false" }), { vectors: true, classification: false, listening: false });
  assert.deepEqual(signalAutomaticProcessingAvailableV1({ ...keys, NOISIA_MASS_LABELING_ENABLED: "false" }), { vectors: true, classification: false, listening: true });
  assert.deepEqual(signalAutomaticProcessingAvailableV1({ ...keys, NOISIA_SIGNAL_LISTENING_ENABLED: undefined }), { vectors: true, classification: true, listening: false });
  assert.deepEqual(signalAutomaticProcessingAvailableV1({ ...keys, VOYAGE_API_KEY: " " }), { vectors: false, classification: true, listening: true });
});

test("the worker that adds loads to the map starts this turn with its own, and a test's world gets only what it passes", async () => {
  const source = readFileSync(new URL("./signal-mass-labeling-extension-job.ts", import.meta.url), "utf8");
  assert.match(source, /options\.automatic === false \|\| options\.automatic === undefined && \(options\.database \|\| options\.run\) \? null\s+: startSignalAutomaticProcessingDrainerV1\(options\.automatic \?\? \{\}\)/u);
  assert.match(source, /async close\(\) \{ clearInterval\(timer\); await automatic\?\.close\(\); if \(active\) await active; \}/u);
  // The worker starts it as it starts the rest: no options, so with the turn that leaves the requests.
  assert.match(readFileSync(new URL("../queues/data-os.ts", import.meta.url), "utf8"), /const massLabelingExtensionDrainer = startMassLabelingExtensionDrainerV2\(\);/u);
  let turns = 0;
  const both = startMassLabelingExtensionDrainerV2({ database: database(false), interval_ms: 60_000, run: async () => ({ status: "idle" }),
    automatic: { database: database(true), interval_ms: 60_000, env: keys, carry: nothingOwed, advance: async () => { turns++; return []; } } });
  await settle(); await both.close();
  assert.equal(turns, 1);
});

test("a turn first hands over what the served maps owe; off means untouched; and a hand-over that breaks does not stop the turn", async () => {
  const order: string[] = [];
  const carry = async () => { order.push("carry"); return [{ workspace_id: "w", map_id: "m", status: "carried" as const, answers_carried: 3 }]; };
  const advance = async () => { order.push("advance"); return []; };
  const on = startSignalAutomaticProcessingDrainerV1({ database: database(true), interval_ms: 60_000, env: keys, carry, advance });
  await settle(); await on.close();
  assert.deepEqual(order, ["carry", "advance"]);
  // With the worker's switch off nothing is looked at: neither part of the turn runs.
  const off = startSignalAutomaticProcessingDrainerV1({ database: database(true), interval_ms: 60_000, env: { ...keys, NOISIA_AUTOMATIC_PROCESSING_ENABLED: "false" }, carry, advance });
  await settle(); await off.close();
  assert.deepEqual(order, ["carry", "advance"]);
  // The hand-over breaks: the steps of the turn are started all the same.
  const broken = startSignalAutomaticProcessingDrainerV1({ database: database(true), interval_ms: 60_000, env: keys, advance,
    carry: async () => { order.push("carry breaks"); throw new Error("connection lost"); } });
  await settle(); await broken.close();
  assert.deepEqual(order, ["carry", "advance", "carry breaks", "advance"]);
});

test("a pass hands the answers over to its map before it reads anything, keeps its lease while it does, and never goes on without it", async () => {
  const { processSignalListeningRunV1, SignalListeningRunWaitsV1 } = await import("./signal-listening-job");
  const W = "11111111-1111-4111-8111-111111111111", MAP = "22222222-2222-4222-8222-222222222222", RUN = "33333333-3333-4333-8333-333333333333";
  const run = { id: RUN, lease_token: "lease", workspace_id: W, plan: { planner: "listening_v1", configuration_id: "44444444-4444-4444-8444-444444444444", map_id: MAP },
    receipt: { claims: 1 }, cap_micro_usd: 1_000_000, spent_micro_usd: 0, pages: 0 } as never;
  const GOES_ON = /listening_plan_invalid|after the hand-over/u;
  const start = (carry: (args: Record<string, unknown>) => Promise<unknown>, onRenew?: () => void) => {
    const sent: string[] = [];
    // What comes after the hand-over ends the test (the plan here is not a whole one): the source is not what is looked at.
    const query = async (sql: string) => {
      sent.push(sql);
      if (!sql.startsWith("UPDATE signal_listening_runs SET lease_until")) throw new Error("after the hand-over");
      onRenew?.();
      return { rows: [{}], rowCount: 1 };
    };
    const database = { query, connect: async () => ({ query, release() {} }) } as never;
    return { sent, done: processSignalListeningRunV1({ database, run, client: {} as never, store_raw: (async () => "") as never, max_in_flight: 1, page_size: 1,
      lease_renewal_ms: 5, carry: carry as never }) };
  };
  // Done: asked for this map and this pass, and while it lasted the pass said it was still at it.
  const asked: Array<Record<string, unknown>> = [];
  // Complete on lease writes, not on a race between a timer and a loaded CI runner.
  let count = 0, release!: () => void;
  const handover = new Promise<void>(resolve => { release = resolve; });
  const timeout = setTimeout(release, 5000);
  try {
    const long = start(async args => {
      asked.push(args);
      await handover;
      return { status: "carried", answers_carried: 9 };
    }, () => { if (++count === 2) release(); });
    await assert.rejects(long.done, GOES_ON);
    assert.deepEqual(asked.map(args => [args.workspace_id, args.map_id, args.during_run_id]), [[W, MAP, RUN]]);
    const renewed = long.sent.filter(sql => sql.startsWith("UPDATE signal_listening_runs SET lease_until")).length;
    assert.ok(renewed >= 2, "a hand-over that takes longer than the lease does not lose the pass to another worker");
    const first = long.sent.findIndex(sql => !sql.startsWith("UPDATE signal_listening_runs SET lease_until"));
    assert.ok(first === -1 || first >= 2, "and nothing else is read before it ends");
  } finally { clearTimeout(timeout); }
  // It could not be done now: the pass does not go on, and says it waits.
  for (const status of ["busy", "moved", "not_ready"]) {
    const waits = start(async () => ({ status, answers_carried: 0 }));
    await assert.rejects(waits.done, (error: unknown) => error instanceof SignalListeningRunWaitsV1 && error.code === `listening_carry_${status}`);
    assert.equal(waits.sent.some(sql => !sql.startsWith("UPDATE signal_listening_runs SET lease_until")), false, "nothing is read, so nothing is asked");
  }
  // It breaks: the pass waits too, it does not fail and it does not go on.
  const broken = start(async () => { throw new Error("statement timeout"); });
  await assert.rejects(broken.done, (error: unknown) => error instanceof SignalListeningRunWaitsV1 && error.code === "listening_carry_failed");
  // A map that extends nothing, or one handed over before, goes straight on.
  for (const status of ["not_needed", "done_before"]) await assert.rejects(start(async () => ({ status, answers_carried: 0 })).done, GOES_ON);
  // The worker lets a pass that waits go, to be taken again, as it does when no connection is free.
  const source = readFileSync(new URL("./signal-listening-job.ts", import.meta.url), "utf8");
  assert.match(source, /if \(signalListeningCycleWaitsForConnectionV1\(error\) \|\| error instanceof SignalListeningRunWaitsV1\) \{\s+console\.warn\([^\n]+\);\s+await releaseSignalListeningRunV1\(database, run\)\.catch\(\(\) => undefined\);\s+return;/u);
});
