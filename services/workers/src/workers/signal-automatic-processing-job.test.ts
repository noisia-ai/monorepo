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

test("every turn first hands over what the served maps owe, whatever the worker's switch says", async () => {
  const order: string[] = [];
  const carry = async () => { order.push("carry"); return [{ workspace_id: "w", map_id: "m", status: "carried" as const, answers_carried: 3 }]; };
  const advance = async () => { order.push("advance"); return []; };
  const on = startSignalAutomaticProcessingDrainerV1({ database: database(true), interval_ms: 60_000, env: keys, carry, advance });
  await settle(); await on.close();
  assert.deepEqual(order, ["carry", "advance"]);
  // Upkeep that asks nothing of a provider: it goes on with the engine switched off for the worker.
  const off = startSignalAutomaticProcessingDrainerV1({ database: database(true), interval_ms: 60_000, env: { ...keys, NOISIA_AUTOMATIC_PROCESSING_ENABLED: "false" }, carry, advance });
  await settle(); await off.close();
  assert.deepEqual(order, ["carry", "advance", "carry"]);
});

test("a pass hands the answers over to its map before it reads anything, and says it is the one asking", () => {
  const source = readFileSync(new URL("./signal-listening-job.ts", import.meta.url), "utf8");
  const at = source.indexOf("await (args.carry ?? ensureSignalListeningAnswersCarriedV1)({ database, workspace_id: run.workspace_id, map_id, during_run_id: run.id });");
  assert.ok(at > 0);
  assert.ok(at < source.indexOf('const source = planner === "listening_v1" ? await createSignalListeningSourceV1(database, run)'), "before the source of any kind of pass is made");
  assert.ok(at > source.indexOf('error_code: "listening_run_claims_exhausted"'), "and after a pass that was taken too many times is ended");
});
