import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { SignalWorkspaceEngineError } from "@noisia/db";
import { parseMassLabelingConsolidationResponseV1, buildMassLabelingPlacementRepairRequestV1 } from "@noisia/query-engine";
import { massLabelingReceiptRecoveryFixtureV2 } from "../../../../../packages/query-engine/src/signal-mass-labeling-receipt-recovery-v2.synthetic.fixture";
import { resumeWorkspacePaidGlobalConsolidationV2 } from "./workspace-paid-global-replay";

// Resume on a run whose one paid answer for the map was refused. Studio takes the path of the paid answer whenever
// the run stopped with that answer settled. That path mends one exact kind of answer; for any other it used to throw
// a bare error, the request was answered "temporarily unavailable", and the run never reached the ordinary Resume.

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const sha = (value: string) => `sha256:${createHash("sha256").update(value).digest("hex")}`;
// What the browser sends with one click, and sends again if it does not hear back.
const once = "resume-00000001";
type Dependencies = NonNullable<Parameters<typeof resumeWorkspacePaidGlobalConsolidationV2>[1]>;
type Stores = NonNullable<Dependencies["stores"]>;

function scene(change: (output: ReturnType<typeof massLabelingReceiptRecoveryFixtureV2>["output"]) => void = () => undefined) {
  const f = massLabelingReceiptRecoveryFixtureV2();
  const output = structuredClone(f.output); change(output);
  const raw = JSON.stringify({ ...f.envelope, content: [{ type: "text", text: JSON.stringify(output) }] });
  const checkpoint = "synthetic checkpoint body";
  const bodies = new Map([["answer", raw], ["checkpoint", checkpoint]]);
  const stored = (key: string) => ({ storage_key: key, sha256: sha(bodies.get(key)!), size_bytes: Buffer.byteLength(bodies.get(key)!), media_type: "application/json" });
  const recorded: unknown[] = [], retried: Array<{ execution_id: string; idempotency_key: string }> = [], read: string[] = [];
  const stores: Stores = {
    capabilities: (async () => ({ can_request_processing: true, can_edit_topics: true })) as never,
    source: (async () => ({ execution_id: id(2), call_id: f.call_id, request_digest: f.batch.request_digest, response_sha256: sha(raw),
      source_groups_digest: f.batch.source_groups_digest, configuration: f.batch.configuration, category_context: f.batch.category_context,
      response: stored("answer"), source_checkpoints: [{ artifact_id: id(20), content: stored("checkpoint"),
        metadata: { unit_keys: f.batch.source_groups.map(group => group.group_id) } }] })) as never,
    verify: (async () => ({ source_groups: f.batch.source_groups, source_groups_digest: f.batch.source_groups_digest })) as never,
    record: (async (decision: unknown) => { recorded.push(decision); return {}; }) as never,
    retry: (async (request: { execution_id: string; idempotency_key: string }) => {
      const { execution_id, idempotency_key } = request;
      retried.push({ execution_id, idempotency_key });
      return { execution_id, replayed: false };
    }) as never,
  };
  // The two reads the path makes itself: the run is a product run, and the request key was not used before.
  const database = { query: async (sql: string) => ({ rows: /signal_mass_labeling_product_engine_v2/u.test(sql) ? [{}] : [] }) } as never;
  const run = (override: Partial<Stores> = {}) => resumeWorkspacePaidGlobalConsolidationV2(
    { database, workspaceId: id(1), actorUserId: id(7), executionId: id(2), idempotencyKey: once },
    { stores: { ...stores, ...override }, readStored: async input => { read.push(input.stored.storage_key); return bodies.get(input.stored.storage_key)!; } });
  return { f, raw, recorded, retried, read, run };
}

test("an answer this recovery does not mend is resumed the ordinary way, with nothing decided for it", async () => {
  // The shape that left a real map waiting: a topic key written with an accent and a capital, and one group in two topics.
  const s = scene(output => {
    // Start from an answer the contract takes: drop the two singleton exclusions and the wording this recovery mends.
    output.excluded_groups = []; output.topics[2]!.definition = output.topics[2]!.localization.en.definition;
    output.topics[3]!.topic_key = "Synthetic_tres_é"; output.topics[1]!.group_ids.push(output.topics[0]!.group_ids[0]!);
  });
  // The answer is refused by the contract, and the engine's own short follow-up applies to it.
  assert.throws(() => parseMassLabelingConsolidationResponseV1(s.f.batch, s.raw), /contract_invalid/u);
  assert.equal(buildMassLabelingPlacementRepairRequestV1({ batch: s.f.batch, raw_response: s.raw, source_call_id: s.f.call_id })!.conflicts.length, 1);
  const resumed = await s.run();
  // The stored answer was read to see what it is. Nothing was recorded or bound for it, so the engine is free to ask
  // its one short follow-up, and the run is resumed once, for this run and with the request's own key.
  assert.deepEqual(s.read.sort(), ["answer", "checkpoint"]);
  assert.equal(s.recorded.length, 0);
  assert.deepEqual(s.retried, [{ execution_id: id(2), idempotency_key: once }]);
  assert.deepEqual(resumed, { execution_id: id(2), replayed: false });
});

test("an answer this recovery mends is still decided here before the run is resumed", async () => {
  const s = scene();
  await s.run();
  assert.equal(s.recorded.length, 1);
  assert.deepEqual((s.recorded[0] as { decision: unknown }).decision, s.f.decision);
  assert.deepEqual(s.retried, [{ execution_id: id(2), idempotency_key: once }]);
});

test("no error of this path leaves without a code", async () => {
  const other = scene(output => { output.topics[3]!.topic_key = "Synthetic_tres_é"; });
  // The ordinary Resume says by itself when a run may not be resumed, and its code is the one the screen gets.
  await assert.rejects(other.run({ retry: (async () => { throw new SignalWorkspaceEngineError("workspace_engine_retry_unavailable"); }) as never }),
    (error: unknown) => error instanceof SignalWorkspaceEngineError && error.code === "workspace_engine_retry_unavailable");
  // A bare error with a plain code keeps it; one with anything else gets this path's own. Neither is answered as
  // "temporarily unavailable", and no word of the message goes with it.
  await assert.rejects(scene().run({ verify: (async () => { throw new Error("mass_labeling_source_invalid"); }) as never }),
    (error: unknown) => error instanceof SignalWorkspaceEngineError && error.code === "mass_labeling_source_invalid");
  await assert.rejects(scene().run({ verify: (async () => { throw new Error("Synthetic words of a stored answer"); }) as never }),
    (error: unknown) => error instanceof SignalWorkspaceEngineError && error.code === "workspace_engine_global_receipt_replay_unavailable"
      && !/Synthetic/u.test(error.message));
  await assert.rejects(scene().run({ source: (async () => { throw new TypeError("Cannot read properties of undefined"); }) as never }),
    (error: unknown) => error instanceof SignalWorkspaceEngineError && error.code === "workspace_engine_global_receipt_replay_unavailable");
});
