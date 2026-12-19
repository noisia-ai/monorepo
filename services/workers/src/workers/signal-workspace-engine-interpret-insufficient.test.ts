import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  SIGNAL_WORKSPACE_MASS_LABELING_INTERPRETATION_CONFIGURATION_V1 as configuration,
  SIGNAL_WORKSPACE_ENGINE_CONFIG_V1,
  SIGNAL_WORKSPACE_EMBEDDING_PROFILE_V1,
  batchSignalWorkspaceInterpretationV1,
  buildSignalWorkspaceInterpretationRepairBatchV1,
  decideSignalWorkspaceInterpretationInsufficiencyV1,
  recoverSignalWorkspaceInterpretationDecisionV1,
  signalWorkspaceInterpretationReferenceIdV1,
  signalWorkspaceEmbeddingDigestV1,
  signalWorkspaceInterpretationUniverseDigestV1,
  type SignalWorkspaceInterpretationClusterV1,
  type SignalWorkspaceInterpretationBatchV1,
} from "@noisia/query-engine";
import type {
  SignalWorkspaceEngineInsufficiencyDecisionV1,
  SignalWorkspaceEngineInterpretationCallV1,
  SignalWorkspaceEngineLeaseV1,
} from "@noisia/db";
import { interpretWorkspaceEngineV1 } from "./signal-workspace-engine-interpret";
import { sendWorkspaceInterpretationV1 } from "../providers/workspace-interpretation";
import type { WorkspaceEngineStorageV1 } from "./signal-workspace-engine-storage";

// A group the model cannot name must not leave a brand without a map.
//
// The answers below have the shape of the two receipts that stopped a real map at 7 of 178 groups: the first answer
// calls the group "mixed" and gives it no name, no definition and no citation; the repair gives two entries for that
// one group, one with a name and no citations and one with citations and no name. Both are complete, well-formed
// messages, and both are refused by the validator. Every text here is invented.

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const sha = (text: string | Uint8Array) => `sha256:${createHash("sha256").update(text).digest("hex")}`;
type Args = Parameters<typeof interpretWorkspaceEngineV1>[0];
type Stores = NonNullable<Args["stores"]>;
type Checkpoint = Awaited<ReturnType<Stores["checkpoints"]>>["items"][number];
type Exception = Awaited<ReturnType<Stores["quarantine"]>>;
type Entry = Record<string, unknown>;

function group(n: number): SignalWorkspaceInterpretationClusterV1 {
  return {
    cluster_id: `guided:${String(n).padStart(3, "0")}`, lane: "guided", cluster_digest: sha(`members${n}`),
    root_count: 40, chunk_count: 40, terms: ["sabor"],
    representatives: Array.from({ length: 30 }, (_, r) => {
      const text = `Comentario inventado ${n} ${r}`;
      const ref = { root_id: id(n * 100 + r), chunk_index: 0, start: 0, end: text.length, chunk_sha256: sha(text) };
      return { ...ref, ref_id: signalWorkspaceInterpretationReferenceIdV1(ref), text, strength: 0.9,
        selection_reason: r === 29 ? "low_affiliation_boundary" : "high_affiliation" };
    }),
  };
}
const named = (g: SignalWorkspaceInterpretationClusterV1): Entry => ({
  cluster_id: g.cluster_id, cluster_digest: g.cluster_digest, status: "coherent",
  name: "Opiniones sobre el sabor", definition: "Conversaciones inventadas sobre el sabor.",
  citations: g.representatives.map((_, r) => `r${r + 1}`),
  inclusion: [{ text: "Lo que sostienen los representantes", citations: g.representatives.map((_, r) => `r${r + 1}`) }],
  exclusion: [],
});
/** The first answer of the real receipt: "mixed", and nothing else. */
const unnamed = (g: SignalWorkspaceInterpretationClusterV1): Entry => ({
  cluster_id: g.cluster_id, cluster_digest: g.cluster_digest, status: "mixed",
  name: null, definition: null, citations: [], inclusion: [], exclusion: [],
});
/** The repair of the real receipt: two entries for the one group, neither of them whole. */
const twice = (g: SignalWorkspaceInterpretationClusterV1): Entry[] => [
  { ...unnamed(g), name: "Opiniones mezcladas", definition: "Dos conversaciones inventadas en un mismo grupo." },
  { ...unnamed(g), citations: g.representatives.slice(0, 24).map((_, r) => `r${r + 1}`) },
];
const message = (interpretations: Entry[], beside: Record<string, unknown> = {}) => Buffer.from(JSON.stringify({
  id: "msg_synthetic", model: configuration.model, type: "message", role: "assistant", stop_reason: "end_turn",
  usage: { input_tokens: 100, output_tokens: 10 }, content: [{ type: "text", text: JSON.stringify({ interpretations, ...beside }) }],
}));

/** `size` groups make batches of four and a last one of a single group. Eight batches travel in one wave.
 * `refused` says which batches come back refused twice, and which of their groups cannot be named.
 * `cut` says which batches get a message that stops before its end: as their first answer, as their repair, or both. */
function world(size = 13, refused: Array<[batch: number, groups: number[]]> = [[1, [0]], [3, [0]]],
  cut: Record<number, "original" | "repair" | "both" | "wrapped"> = {}) {
  const groups = Array.from({ length: size }, (_, n) => group(n + 1));
  const context = { workspace_id: id(1), execution_id: id(2), context_digest: sha("context"),
    data: { interests: [], brand_os: { context_digest: sha("context"), seeds: [], locale: { primary_locale: "es-MX" } } } };
  const plan = [...batchSignalWorkspaceInterpretationV1(context, groups, configuration)];
  assert.deepEqual(plan.map(batch => batch.clusters.length), [...Array.from({ length: (size - 1) / 4 }, () => 4), 1]);
  // By default the second batch has one group that cannot be named among three that can, and the last batch is that group alone.
  const lost = refused.flatMap(([batch, picked]) => picked.map(index => plan[batch]!.clusters[index]!.cluster_id));
  const lease: SignalWorkspaceEngineLeaseV1 = {
    workspace_id: context.workspace_id, execution_id: context.execution_id, execution_token: id(3), input_digest: sha("snapshot"),
    snapshot: {
      contract_version: "workspace-topic-engine-v1", workspace_id: context.workspace_id, taxonomy_profile_id: id(4),
      preparation_run_id: id(5), embedding_run_id: id(6), input_revision: "1", embedding_profile: SIGNAL_WORKSPACE_EMBEDDING_PROFILE_V1,
      context_digest: context.context_digest, catalog_digest: sha("catalog"), prototype_plan_digest: sha("guides"),
      expected_roots: groups.length * 40, expected_chunks: groups.length * 40, expected_guides: 0, parent_execution_id: null,
      context_refs: [], engine_config: { ...SIGNAL_WORKSPACE_ENGINE_CONFIG_V1, profile_version: "workspace-bertopic-mass-labeling-v3" },
      claude_cap_micro_usd: 10_000_000,
      interpretation_config: { call_configuration: configuration, budget_timezone: "UTC", daily_cap_micro_usd: 10_000_000 },
    },
  };
  const files = new Map<string, Buffer>(), calls = new Map<string, SignalWorkspaceEngineInterpretationCallV1>(),
    batches = new Map<string, SignalWorkspaceInterpretationBatchV1>(), keys = new Map<string, string>();
  const checkpoints: Checkpoint[] = [], done = new Set<string>(), exceptions = new Map<string, Exception & { resolved: boolean }>();
  const decisions: SignalWorkspaceEngineInsufficiencyDecisionV1[] = [], sent: string[] = [], waves: number[] = [];
  const materialized: Array<{ cluster_id: string; status: string; name: string | null }> = [];
  const shares: Array<{ units: number; insufficient: number } | undefined> = [];
  const reviewed = new Set<string>();
  // The ledger's own rule, state by state as the database keeps it. A first request is accounted for when its groups
  // are kept, or, for a repair only, when it was set down for repair. Otherwise it holds back whatever comes next,
  // unless it travels in the same wave and is reserved, in flight or answered; or ended without an answer and is the
  // one being retried; or ended without an answer in this wave and has its successor (or, while a successor of this
  // wave is being reserved, is waiting for its own). A request that never left holds nothing back.
  const live = ["reserved", "in_flight", "response_persisted", "settled"];
  function heldBack(asked: { digest: string; repair: boolean; retry: boolean; wave: string[]; send?: string }) {
    const wave = !asked.repair && asked.wave.includes(asked.digest) ? asked.wave : [];
    return [...calls.values()].some(call => {
      if (call.editorial_repair || call.call_id === asked.send || call.state === "definitely_not_sent") return false;
      if (wave.includes(call.request_digest) && live.includes(call.state)) return false;
      if (asked.retry && call.state === "terminal_confirmed" && call.request_digest === asked.digest) return false;
      if (wave.includes(call.request_digest) && call.state === "terminal_confirmed" && ((asked.retry && !asked.send)
        || [...calls.values()].some(next => next.retry_of_call_id === call.call_id && live.includes(next.state)))) return false;
      return !(batches.get(call.call_id)!.clusters.every(g => done.has(g.cluster_id)) || asked.repair && reviewed.has(call.call_id));
    });
  }
  const inTheAir = () => [...calls.values()].some(call => ["in_flight", "response_persisted", "outcome_unknown"].includes(call.state));
  let next = 100, completed = 0, crashOnDecidedCheckpoint = false;
  const storeBytes = (bytes: Buffer) => {
    const storage_key = `fixture/${sha(bytes).slice(7)}`; files.set(storage_key, bytes);
    return { storage_key, sha256: sha(bytes), size_bytes: bytes.length, media_type: "application/json" };
  };
  const storage: WorkspaceEngineStorageV1 = {
    put: async a => storeBytes(await readFile(a.file)),
    get: async a => { const bytes = files.get(a.stored.storage_key)!; assert.equal(sha(bytes), a.stored.sha256);
      await writeFile(a.destination, bytes, { flag: "wx" }); },
  };
  const answer = (batch: SignalWorkspaceInterpretationBatchV1) => {
    const stopped = cut[plan.findIndex(item => item.clusters[0]!.cluster_id === batch.clusters[0]!.cluster_id)];
    // A message the provider ended at the output limit: complete and metered, and its text is not a whole answer.
    if (stopped === "both" || stopped === (batch.editorial_repair ? "repair" : "original")) return Buffer.from(JSON.stringify({
      id: "msg_synthetic", model: configuration.model, type: "message", role: "assistant", stop_reason: "max_tokens",
      usage: { input_tokens: 100, output_tokens: 10 }, content: [{ type: "text", text: "{\"interpretations\":[{\"cluster_id\":\"gui" }] }));
    // Every group whole, and a word beside them that the answer may not carry: only what wraps them is wrong.
    if (stopped === "wrapped") return message(batch.clusters.map(named), { note: "synthetic remark beside the answer" });
    return message(batch.clusters.flatMap(g =>
      !lost.includes(g.cluster_id) ? [named(g)] : batch.editorial_repair ? twice(g) : [unnamed(g)]));
  };
  const text = (call: SignalWorkspaceEngineInterpretationCallV1) => files.get(call.response!.storage_key)!.toString();
  const record: NonNullable<Stores["systemInsufficiency"]> = async a => {
    const exception = [...exceptions.values()].find(item => item.exception_id === a.exception_id)!;
    assert.equal(exception.resolved, false);
    // Like the table's guard: the two answers are the batch's own, and nothing for this batch is still in the air.
    assert.equal(sha(a.original_response), exception.original_response_sha256);
    assert.equal(sha(a.repair_response), exception.repair_response_sha256);
    assert.equal(a.batch.request_digest, exception.repair_request_digest);
    assert.ok([...calls.values()].filter(call => [exception.original_request_digest, exception.repair_request_digest]
      .includes(call.request_digest)).every(call => call.state === "settled"));
    const prior = decisions.find(decision => decision.exception_id === a.exception_id);
    if (prior) return { ...prior, replayed: true };
    const decided = decideSignalWorkspaceInterpretationInsufficiencyV1(a);
    const decision: SignalWorkspaceEngineInsufficiencyDecisionV1 = {
      decision_id: id(next++), workspace_id: lease.workspace_id, execution_id: lease.execution_id, exception_id: a.exception_id,
      unit_key: decided.unit_key, original_call_id: exception.original_call_id, repair_call_id: exception.repair_call_id,
      original_response_sha256: exception.original_response_sha256, repair_response_sha256: exception.repair_response_sha256,
      input_digest: lease.input_digest, fit_checkpoint_digest: sha("fit"), reason: decided.reason, provenance: "system",
      created_by_user_id: id(7), created_at: "2026-12-19T00:00:00.000Z",
    };
    decisions.push(decision);
    return { ...decision, replayed: false };
  };
  const stores: Stores = {
    context: async () => ({ actor_user_id: id(7), context }),
    fit: async () => ({ checkpoint_digest: sha("fit"), model_version_id: id(12), model_artifact_id: id(10), output_artifact_id: id(11),
      result_kind: "computational_grouping", interpretation_manifest: { unit_count: groups.length, unit_digest: sha("units") } }),
    checkpoints: async a => {
      const rows = checkpoints.filter(row => !a.after_artifact_id || row.artifact_id > a.after_artifact_id)
        .sort((x, y) => x.artifact_id.localeCompare(y.artifact_id));
      return { items: rows, next_artifact_id: rows.at(-1)?.artifact_id ?? a.after_artifact_id ?? null, done: true };
    },
    recoverable: async () => [...calls.values()].map(call => call.request_digest),
    exceptions: async () => [...exceptions.values()].filter(item => !item.resolved),
    insufficiencyDecisions: async () => [...decisions],
    recoveryCalls: async () => [...calls.values()].map(call => ({ ...call, call_configuration: configuration,
      unit_keys: batches.get(call.call_id)!.clusters.map(g => g.cluster_id),
      checkpointed_unit_keys: batches.get(call.call_id)!.clusters.map(g => g.cluster_id).filter(key => done.has(key)),
      is_global_consolidation: false })),
    registerUnits: async () => ({ replayed: false }),
    recoveryReview: async a => { reviewed.add(a.call_id); return { replayed: false }; },
    pauseRecovery: async a => ({ execution_id: lease.execution_id, status: "failed", recovery_status: a.reason,
      recovered_units: done.size, pending_units: groups.length - done.size }),
    reserve: async a => {
      const old = calls.get(keys.get(a.idempotency_key) ?? "");
      if (old) return old;
      if ("wave" in a && Array.isArray(a.wave) && a.wave.length) waves.push(a.wave.length);
      const wave = "wave" in a && Array.isArray(a.wave) ? a.wave as string[] : [];
      // A successor is refused when its request ended without an answer twice, and while anything is in the air.
      if (a.retry_of_call_id) {
        assert.ok(["definitely_not_sent", "terminal_confirmed"].includes(calls.get(a.retry_of_call_id)!.state));
        if ([...calls.values()].filter(call => call.request_digest === a.request_digest && call.state === "terminal_confirmed").length > 1)
          throw Error("workspace_engine_interpretation_transport_retry_exhausted");
      }
      if (heldBack({ digest: a.request_digest, repair: Boolean(a.editorial_repair), retry: Boolean(a.retry_of_call_id), wave }))
        throw Error("workspace_engine_interpretation_receipt_recovery_required");
      if ((a.editorial_repair || a.retry_of_call_id) && inTheAir()) throw Error("workspace_engine_interpretation_outcome_unknown");
      const batch = a.editorial_repair
        ? buildSignalWorkspaceInterpretationRepairBatchV1(batches.get(a.editorial_repair.source_call_id)!, a.editorial_repair)
        : plan.find(item => item.request_digest === a.request_digest)!;
      assert.equal(batch.request_digest, a.request_digest);
      const call: SignalWorkspaceEngineInterpretationCallV1 = {
        call_id: id(next++), workspace_id: lease.workspace_id, execution_id: lease.execution_id, attempt_token: id(next++),
        retry_of_call_id: a.retry_of_call_id ?? null, state: "reserved", reserved_micro_usd: batch.reserved_micro_usd, settled_micro_usd: null,
        request_digest: batch.request_digest, interpretation_revision_digest: null,
        editorial_repair: batch.editorial_repair ?? null, response: null,
      };
      calls.set(call.call_id, call); batches.set(call.call_id, batch); keys.set(a.idempotency_key, call.call_id);
      return call;
    },
    sent: async a => { const call = calls.get(a.call_id)!; assert.equal(call.state, "reserved");
      // The same rule holds again when a request is about to leave.
      if (heldBack({ digest: call.request_digest, repair: Boolean(call.editorial_repair), retry: Boolean(call.retry_of_call_id),
        wave: "wave" in a && Array.isArray(a.wave) ? a.wave as string[] : [], send: call.call_id }))
        throw Error("workspace_engine_interpretation_receipt_recovery_required");
      // And the database's own rule for a successor: it leaves only when nothing else of the run is in the air.
      if (call.retry_of_call_id && calls.get(call.retry_of_call_id)!.state === "terminal_confirmed" && inTheAir())
        throw Error("Provider terminal transport requires exact current checkpoint and no unresolved calls.");
      call.state = "in_flight";
      sent.push(call.call_id); return { call, send_authorized: true }; },
    response: async a => { const call = calls.get(a.call_id)!; call.response = { ...a.response, complete: a.response.complete ?? true };
      call.state = "response_persisted"; return call; },
    settle: async a => { const call = calls.get(a.call_id)!; assert.ok(call.response); call.state = "settled";
      call.settled_micro_usd = 450; return call; },
    fail: async () => { throw Error("unexpected ledger failure"); },
    quarantine: async a => {
      const prior = exceptions.get(a.repair_call_id);
      if (prior) return { ...prior, replayed: true };
      const unit_keys = [...a.unit_keys].sort();
      const exception = { exception_id: id(next++), original_call_id: a.original_call_id, repair_call_id: a.repair_call_id,
        original_request_digest: a.original_request_digest, repair_request_digest: a.repair_request_digest,
        original_response_sha256: a.original_response_sha256, repair_response_sha256: a.repair_response_sha256,
        batch_digest: a.batch_digest, unit_keys, unit_digest: signalWorkspaceInterpretationUniverseDigestV1(unit_keys),
        diagnostic_code: "workspace_engine_interpretation_repair_invalid" as const, created_at: "2026-12-19T00:00:00.000Z",
        replayed: false, resolved: false };
      exceptions.set(a.repair_call_id, exception);
      return exception;
    },
    checkpoint: async a => {
      const call = calls.get(a.call_id)!, batch = batches.get(a.call_id)!, body = files.get(a.artifact.storage_key)!.toString();
      const packet = JSON.parse(body);
      if (a.insufficiency_decision_id) {
        // Like the database: the decision is read again from the two answers kept in the checkpoint.
        const decision = decisions.find(item => item.decision_id === a.insufficiency_decision_id)!;
        assert.equal(a.insufficiency_packet, body);
        assert.equal(decision.repair_call_id, a.call_id);
        assert.equal(packet.operator_insufficiency.decision_id, decision.decision_id);
        assert.equal(packet.operator_insufficiency.original_response, text(calls.get(decision.original_call_id)!));
        assert.equal(packet.operator_insufficiency.repair_response, text(call));
        assert.equal(signalWorkspaceEmbeddingDigestV1(packet.interpretations), signalWorkspaceEmbeddingDigestV1(
          recoverSignalWorkspaceInterpretationDecisionV1({ batch, unit_key: decision.unit_key, reason: decision.reason,
            original_response: packet.operator_insufficiency.original_response,
            repair_response: packet.operator_insufficiency.repair_response })));
        if (crashOnDecidedCheckpoint) { crashOnDecidedCheckpoint = false; throw Error("synthetic crash before the checkpoint"); }
        exceptions.get(a.call_id)!.resolved = true;
      } else assert.equal(packet.operator_insufficiency, undefined);
      const row: Checkpoint = { ...storeBytes(Buffer.from(body)), artifact_id: id(next++), artifact_key: `interpretation-${call.call_id}.json`,
        call_id: call.call_id, request_digest: call.request_digest, call_configuration: configuration,
        unit_keys: batch.clusters.map(g => g.cluster_id), interpretation_revision_digest: null,
        insufficiency_decision_id: a.insufficiency_decision_id ?? null };
      checkpoints.push(row);
      for (const key of row.unit_keys) { assert.equal(done.has(key), false); done.add(key); }
      return { artifact_id: row.artifact_id, replayed: false, interpreted_units: done.size };
    },
    materialize: async a => {
      materialized.length = 0;
      for await (const proposal of a.proposals) materialized.push(...JSON.parse(proposal.body).interpretations);
      return { contract_version: "workspace-topic-materialization-v1", execution_id: lease.execution_id, output_catalog_profile_id: id(8),
        output_catalog_revision: 1, topic_count: materialized.length, discovered_topic_count: materialized.length,
        mapping_digest: sha("mapping"), interpretation_units_digest: sha("units"), replayed: false,
        mapping: materialized.map(row => ({ unit_key: row.cluster_id, status: row.status })) as never };
    },
    persist: async () => ({ artifact_id: id(9), replayed: false }),
    complete: async a => { completed++; shares.push(a.interpretation_share); return { execution_id: lease.execution_id, model_version_id: id(12),
      output_catalog_profile_id: id(8), topic_count: materialized.length }; },
    completePartial: async () => { throw Error("unexpected partial completion"); },
  };
  /** `decides` is the engine as it is now; without it, the engine as it was when the real map stopped. */
  async function run(decides: boolean) {
    const directory = await mkdtemp(join(tmpdir(), "interpret-insufficient-"));
    try {
      return await interpretWorkspaceEngineV1({
        database: {} as Args["database"], lease, clusters: groups, directory, storage, heartbeat: async () => {},
        fit: { model_artifact_id: id(10), output_artifact_id: id(11), coverage: { roots: groups.length * 40, chunks: groups.length * 40, guides: 0 },
          result_kind: "computational_grouping", model_configuration: {}, runtime_kind: "python",
          artifact_format: "workspace-model-bundle-v1", license_key: null },
        stores: decides ? { ...stores, systemInsufficiency: record } : stores, provider_enabled: true,
        send: async a => sendWorkspaceInterpretationV1({ ...a, api_key: "synthetic-key-for-unit-test",
          fetch_impl: async () => new Response(answer(a.batch), { status: 200 }) }),
      });
    } finally { await rm(directory, { recursive: true, force: true }); }
  }
  /** The state a run leaves when it is stopped in the middle of a wave: the batches of that wave reserved together,
   * and then each one answered, still reserved and never sent, or ended at the provider without an answer. Batches
   * of the plan beyond `left` were never asked. */
  async function interrupt(left: Array<"answered" | "reserved" | "terminal">) {
    const wave = plan.slice(0, left.length).map(batch => batch.request_digest);
    // As in the run: the whole wave is reserved first, and what became of each request comes after.
    const reservedCalls = [];
    for (const batch of plan.slice(0, left.length)) reservedCalls.push(await stores.reserve({ database: {} as Args["database"],
      workspace_id: lease.workspace_id, execution_id: lease.execution_id, actor_user_id: id(7), execution_token: lease.execution_token,
      idempotency_key: batch.batch_key, request_digest: batch.request_digest, configuration, reserved_micro_usd: batch.reserved_micro_usd,
      budget_timezone: "UTC", daily_cap_micro_usd: 10_000_000, unit_keys: batch.clusters.map(g => g.cluster_id), wave }));
    for (const [index, call] of reservedCalls.entries()) {
      if (left[index] === "terminal") call.state = "terminal_confirmed";
      if (left[index] === "answered") {
        call.response = { ...storeBytes(answer(plan[index]!)), http_status: 200, provider_request_id: "req_synthetic", complete: true };
        call.state = "settled"; call.settled_micro_usd = 450;
      }
    }
    waves.length = 0;
  }
  /** The successor a run reserved for a request that ended without an answer, before it was stopped again. */
  async function successor(index: number, ended = false) {
    const batch = plan[index]!, prior = [...calls.values()].find(call => call.request_digest === batch.request_digest)!;
    const call = await stores.reserve({ database: {} as Args["database"], workspace_id: lease.workspace_id, execution_id: lease.execution_id,
      actor_user_id: id(7), execution_token: lease.execution_token, idempotency_key: `${batch.batch_key}:retry:${prior.call_id}`,
      request_digest: batch.request_digest, configuration, reserved_micro_usd: batch.reserved_micro_usd, budget_timezone: "UTC",
      daily_cap_micro_usd: 10_000_000, unit_keys: batch.clusters.map(g => g.cluster_id), retry_of_call_id: prior.call_id,
      // Reserved as the worker reserves it: with the wave it travels in.
      wave: plan.map(item => item.request_digest) });
    if (ended) call.state = "terminal_confirmed";
    waves.length = 0;
    return call;
  }
  return { groups, plan, lost, refused, shares, interrupt, successor, calls, batches, checkpoints, done, exceptions, decisions, sent, waves, materialized, run,
    completed: () => completed, crashNext: () => { crashOnDecidedCheckpoint = true; } };
}

function assertMap(w: ReturnType<typeof world>) {
  assert.equal(w.completed(), 1);
  assert.equal(w.done.size, w.groups.length);
  assert.equal(w.materialized.length, w.groups.length);
  // Only the groups that could not be named are without a topic. Their neighbours keep theirs.
  assert.deepEqual(w.materialized.filter(row => row.status === "insufficient").map(row => row.cluster_id).sort(), [...w.lost].sort());
  for (const row of w.materialized) {
    if (w.lost.includes(row.cluster_id)) assert.equal(row.name, null);
    else { assert.equal(row.status, "coherent"); assert.equal(row.name, "Opiniones sobre el sabor"); }
  }
  assert.equal([...w.exceptions.values()].filter(item => !item.resolved).length, 0);
  // One decision for each refused batch, however many of its groups were lost.
  assert.equal(w.decisions.length, w.refused.length);
  assert.equal(new Set(w.decisions.map(decision => decision.exception_id)).size, w.refused.length);
  for (const decision of w.decisions) {
    assert.equal(decision.provenance, "system");
    assert.equal(decision.reason, "repair_invalid");
    assert.ok(w.lost.includes(decision.unit_key));
  }
}

test("a group the model cannot name is declared insufficient inside its wave and the map is completed", async () => {
  const w = world();
  await w.run(true);
  // The four batches were reserved together, as one wave, before the first was sent.
  assert.deepEqual(w.waves, [4, 4, 4, 4]);
  // Four first answers and the one repair each of the two refused batches is allowed. Nothing else is paid.
  assert.equal(w.sent.length, 6);
  assert.equal(w.calls.size, 6);
  assertMap(w);
});

test("Resume on a run that stopped at that group goes on from the stored answers without paying for them again", async () => {
  const w = world();
  // The engine as it was: the first refused batch is put apart and the run stops with no map.
  await assert.rejects(w.run(false), /workspace_engine_interpretation_output_invalid/u);
  assert.equal(w.completed(), 0);
  assert.equal(w.done.size, 8);
  assert.equal(w.sent.length, 5);
  assert.equal([...w.exceptions.values()].filter(item => !item.resolved).length, 1);
  const stopped = [...w.exceptions.values()][0]!;
  const paid = new Set(w.calls.keys());
  // Resume, with the engine as it is now.
  await w.run(true);
  // The batch that stopped the run is settled from its two stored answers: nothing is asked for it again.
  const again = [...w.calls.values()].filter(call => !paid.has(call.call_id));
  assert.equal(again.length, 1);
  assert.equal(w.sent.length, 6);
  assert.ok(![stopped.original_request_digest, stopped.repair_request_digest].includes(again[0]!.request_digest));
  // The one new call is the repair the other refused batch had never been given: which of the two stopped the run
  // depends on which answer of the wave came back first.
  const other = [w.plan[1]!, w.plan[3]!].find(batch => batch.request_digest !== stopped.original_request_digest)!;
  assert.equal(again[0]!.editorial_repair?.source_request_digest, other.request_digest);
  assert.ok(w.lost.includes(w.decisions.find(decision => decision.exception_id === stopped.exception_id)!.unit_key));
  assertMap(w);
});

test("a decision the engine took before a crash is used again, not taken twice", async () => {
  const w = world();
  w.crashNext();
  await assert.rejects(w.run(true), /synthetic crash before the checkpoint/u);
  assert.equal(w.decisions.length, 1);
  const sends = w.sent.length, calls = w.calls.size;
  await w.run(true);
  // The stored decision resolves its batch; only the repair the other batch still lacked is sent.
  assert.equal(w.calls.size, calls + 1);
  assert.equal(w.sent.length, sends + 1);
  assertMap(w);
});

test("many groups the model cannot name, in one wave and in the next, still leave a whole map", async () => {
  // Thirty-seven groups: ten batches, eight in the first wave and two in the second. Five batches come back refused
  // twice: three in the first wave, one of them with two lost groups and one with all four, and both of the second.
  const w = world(37, [[1, [0]], [3, [1, 2]], [6, [0, 1, 2, 3]], [8, [3]], [9, [0]]]);
  assert.equal(w.lost.length, 9);
  await w.run(true);
  assert.deepEqual(w.waves, [...Array.from({ length: 8 }, () => 8), 2, 2]);
  // Ten first answers and one repair for each refused batch. No batch is asked a third time.
  assert.equal(w.sent.length, 15);
  assert.equal(w.calls.size, 15);
  assertMap(w);
  assert.equal(w.materialized.filter(row => row.status === "coherent").length, 28);
  // The run is finished with the count of what was lost: 9 of 37 here.
  assert.deepEqual(w.shares, [{ units: 37, insufficient: 9 }]);
});

test("an answer cut at the output limit gets its one repair and, cut again, does not stop the map either", async () => {
  // Seventeen groups, five batches, one wave. The second batch is refused at first and its repair is cut: its three
  // readable groups are kept from the first answer. The third is cut both times: nothing of it can be read. The
  // fourth is cut at first and whole in its repair: nothing is lost and nothing is declared.
  const w = world(17, [[1, [0]]], { 1: "repair", 2: "both", 3: "original" });
  await w.run(true);
  assert.equal(w.completed(), 1);
  assert.equal(w.materialized.length, 17);
  assert.deepEqual(w.materialized.filter(row => row.status === "insufficient").map(row => row.cluster_id).sort(),
    [w.lost[0]!, ...w.plan[2]!.clusters.map(g => g.cluster_id)].sort());
  assert.equal(w.materialized.filter(row => row.status === "coherent" && row.name === "Opiniones sobre el sabor").length, 12);
  assert.equal(w.decisions.length, 2);
  for (const decision of w.decisions) { assert.equal(decision.provenance, "system"); assert.equal(decision.reason, "repair_invalid"); }
  assert.equal([...w.exceptions.values()].filter(item => !item.resolved).length, 0);
  // Five first answers and one repair for each of the three batches that needed it.
  assert.equal(w.sent.length, 8);
  // Resume has nothing left to ask for the batches that were cut.
  const calls = w.calls.size;
  assert.equal(calls, 8);
});

test("Resume after a wave that was interrupted sends what was left as a wave and repairs after it", async () => {
  // Four batches were reserved together and the worker was stopped. The second had its answer, refused, and waits
  // for its repair. The first and the last were never sent. The third ended at the provider without an answer.
  // The ledger refuses the repair while the other three are unaccounted for, so asking for it first stopped every
  // Resume at the same place.
  const w = world();
  await w.interrupt(["reserved", "answered", "terminal", "reserved"]);
  assert.equal(w.calls.size, 4);
  await w.run(true);
  // The three that had no answer are sent, the third through its one successor; the answer that was already paid
  // is not asked for again. Then one repair for each of the two refused batches.
  assert.equal(w.calls.size, 7);
  assert.equal(w.sent.length, 5);
  assert.equal([...w.calls.values()].filter(call => call.retry_of_call_id).length, 1);
  assertMap(w);
});

test("when every group can be read and only the envelope is wrong, no group is lost and the decision says so", async () => {
  const w = world(9, [], { 1: "wrapped" });
  await w.run(true);
  assert.equal(w.completed(), 1);
  assert.equal(w.sent.length, 4);
  assert.equal(w.materialized.length, 9);
  assert.equal(w.materialized.filter(row => row.status === "coherent" && row.name === "Opiniones sobre el sabor").length, 9);
  assert.equal(w.decisions.length, 1);
  assert.equal(w.decisions[0]!.reason, "envelope_invalid");
  assert.equal(w.decisions[0]!.provenance, "system");
  // The decision sits on the first group of its batch and takes nothing from it.
  assert.equal(w.decisions[0]!.unit_key, w.plan[1]!.clusters[0]!.cluster_id);
  assert.deepEqual(w.shares, [{ units: 9, insufficient: 0 }]);
  assert.equal([...w.exceptions.values()].filter(item => !item.resolved).length, 0);
});

test("a request left without an answer does not hold back the batches that were never asked", async () => {
  // Two batches of four were reserved and the worker was stopped: the first ended at the provider without an answer
  // and the second never left. The other two were never asked. A new request is refused while the first is
  // unaccounted for, so its successor is reserved before anything new, and the wave then goes out whole.
  const w = world();
  await w.interrupt(["terminal", "reserved"]);
  await w.run(true);
  assert.equal([...w.calls.values()].filter(call => call.retry_of_call_id).length, 1);
  // Two left, one successor, two never asked, and the repair of each of the two refused batches.
  assert.equal(w.calls.size, 7);
  assert.equal(w.sent.length, 6);
  assertMap(w);
});

test("two requests left without an answer do not wait for each other", async () => {
  const w = world();
  await w.interrupt(["terminal", "reserved", "terminal", "reserved"]);
  await w.run(true);
  assert.equal([...w.calls.values()].filter(call => call.retry_of_call_id).length, 2);
  assert.equal(w.calls.size, 8);
  assert.equal(w.sent.length, 6);
  assertMap(w);
});

test("a second Resume uses the successor the first one reserved, and asks for no other", async () => {
  const w = world();
  await w.interrupt(["terminal", "reserved", "reserved", "reserved"]);
  const kept = await w.successor(0);
  await w.run(true);
  const successors = [...w.calls.values()].filter(call => call.retry_of_call_id);
  assert.deepEqual(successors.map(call => call.call_id), [kept.call_id]);
  assert.ok(w.sent.includes(kept.call_id));
  assertMap(w);
});

test("a request that ended twice without an answer stops the run under its own code before anything is sent", async () => {
  const w = world();
  await w.interrupt(["terminal", "reserved", "reserved", "reserved"]);
  await w.successor(0, true);
  await assert.rejects(w.run(true), /workspace_engine_interpretation_transport_retry_exhausted/u);
  // The ledger refuses to send past it, so nothing of the wave leaves and nothing more is reserved.
  assert.equal(w.sent.length, 0);
  assert.equal(w.calls.size, 5);
  assert.equal(w.completed(), 0);
});
