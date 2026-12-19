import assert from "node:assert/strict";
import { workspaceEngineFailureCauseV1 } from "./signal-workspace-engine-failure-cause";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, basename } from "node:path";
import test from "node:test";
import {
  SIGNAL_WORKSPACE_MASS_LABELING_EDITORIAL_CONFIGURATION_V1 as configuration,
  SIGNAL_WORKSPACE_EMBEDDING_PROFILE_V1,
  signalWorkspaceMassLabelingConfigV1,
  buildMassLabelingConsolidationRequestV1,
} from "@noisia/query-engine";
import type { SignalWorkspaceEngineLeaseV1, SignalWorkspaceEngineInterpretationCallV1 } from "@noisia/db";
import { WorkspaceInterpretationTransportErrorV1 } from "../providers/workspace-interpretation";
import { consolidateMassLabelingGroupsV1 } from "./signal-mass-labeling-consolidation";

const id = (number: number) => `00000000-0000-4000-8000-${String(number).padStart(12, "0")}`;
const sha = (body: string | Uint8Array) => `sha256:${createHash("sha256").update(body).digest("hex")}`;
type Conflict = { group_id: string; options: Array<{ option: string }> };
type Source = { topics: Array<{ topic_key: string; name: string; definition: string; group_ids: string[] }>;
  excluded_groups: Array<{ group_id: string; reason: string }> };

/** Five groups, one topic each. `change` places some of them twice, as a paid answer did; `decide` is the model's
 * reply to the follow-up. The ledger keeps one call per idempotency key, as the database does. */
async function fixture(change: (source: Source, groups: string[]) => void,
  decide: (conflicts: Conflict[]) => unknown = conflicts => ({ placements: conflicts.map(conflict => ({ group_id: conflict.group_id, option: conflict.options[0]!.option })) }),
  repairTransport: "ok" | "lost" | "denied_once" = "ok") {
  const directory = await mkdtemp(join(tmpdir(), "mass-placement-repair-test-"));
  const contextDigest = sha("context"), workspace = id(1), execution = id(2);
  const lease: SignalWorkspaceEngineLeaseV1 = {
    workspace_id: workspace, execution_id: execution, execution_token: id(3), input_digest: sha("input"),
    snapshot: {
      contract_version: "workspace-topic-engine-v1", workspace_id: workspace, taxonomy_profile_id: id(10),
      preparation_run_id: id(11), embedding_run_id: id(12), input_revision: "1",
      embedding_profile: SIGNAL_WORKSPACE_EMBEDDING_PROFILE_V1, context_digest: contextDigest, catalog_digest: sha("catalog"),
      prototype_plan_digest: sha("plan"), expected_roots: 1, expected_chunks: 1, expected_guides: 1,
      parent_execution_id: null, context_refs: [], engine_config: signalWorkspaceMassLabelingConfigV1(1),
      claude_cap_micro_usd: 2_000_000,
      interpretation_config: { call_configuration: configuration, budget_timezone: "UTC", daily_cap_micro_usd: 2_000_000 },
    },
  };
  const groupIds = Array.from({ length: 5 }, (_, index) => `guided:synthetic-${index}`);
  const packets = groupIds.map((group_id, index) => ({ artifact_id: id(700 + index), file: join(directory, `group-${index}.json`),
    body: JSON.stringify({ contract_version: "workspace-engine-interpretation-result-v1", execution_id: execution,
      context: { workspace_id: workspace, context_digest: contextDigest },
      clusters: [{ cluster_id: group_id, cluster_digest: sha(group_id) }],
      interpretations: [{ cluster_id: group_id, cluster_digest: sha(group_id), status: "coherent", name: `Tema ${index}`, definition: `Definición ${index}.` }] }) }));
  await Promise.all(packets.map(packet => writeFile(packet.file, packet.body)));
  const groupsOf = (checkpoints: Array<{ artifact_id: string; body: string }>) => checkpoints.flatMap(checkpoint =>
    JSON.parse(checkpoint.body).interpretations.map((result: Record<string, unknown>) => ({ group_id: result.cluster_id,
      cluster_digest: result.cluster_digest, name: result.name, definition: result.definition, status: result.status, source_artifact_id: checkpoint.artifact_id })));
  const batch = buildMassLabelingConsolidationRequestV1({ workspace_id: workspace, source_engine_execution_id: execution,
    source_groups: groupsOf(packets.map(({ artifact_id, body }) => ({ artifact_id, body }))) });
  const source: Source = { topics: groupIds.map((group_id, index) => ({ topic_key: `tema_${index}`, name: `Tema ${index}`,
    definition: `Definición ${index}.`, group_ids: [group_id] })), excluded_groups: [] };
  change(source, groupIds);
  const envelope = (value: unknown) => JSON.stringify({ model: configuration.model, type: "message", role: "assistant",
    stop_reason: "end_turn", usage: { input_tokens: 100, output_tokens: 80 }, content: [{ type: "text", text: JSON.stringify(value) }] });

  type Reservation = Parameters<NonNullable<Parameters<typeof consolidateMassLabelingGroupsV1>[0]["stores"]>["reserve"]>[0];
  const ledger = new Map<string, SignalWorkspaceEngineInterpretationCallV1>(), reservations: Reservation[] = [];
  const byId = (call_id: string) => { const found = [...ledger.values()].find(call => call.call_id === call_id); assert.ok(found); return found; };
  const files = new Map<string, Buffer>(), sends: string[] = [];
  const artifacts: Array<{ metadata: Record<string, unknown>; bytes: Buffer }> = [];
  let charges = 0, denied = false;
  const args: Parameters<typeof consolidateMassLabelingGroupsV1>[0] = {
    database: {} as never, lease, actor_user_id: id(6),
    proposals: packets.map(({ artifact_id, file }) => ({ artifact_id, file })), directory,
    expected_group_ids: groupIds, expected_cluster_digests: Object.fromEntries(groupIds.map(group => [group, sha(group)])),
    api_key: "synthetic-key", provider_enabled: true,
    storage: {
      async assertReady() {},
      async put(input) {
        const bytes = await readFile(input.file);
        assert.equal(sha(bytes), input.sha256);
        const key = `workspace-engine/${workspace}/${execution}/${basename(input.file)}`;
        files.set(key, bytes);
        return { storage_key: key, sha256: input.sha256, size_bytes: bytes.length, media_type: input.media_type };
      },
      async get(input) { await writeFile(input.destination, files.get(input.stored.storage_key)!); },
    },
    stores: {
      async verifySources(input) {
        const rebuilt = buildMassLabelingConsolidationRequestV1({ workspace_id: workspace, source_engine_execution_id: execution,
          source_groups: groupsOf(input.source_checkpoints) });
        return { source_groups: rebuilt.source_groups, source_groups_digest: rebuilt.source_groups_digest };
      },
      async reserve(input) {
        reservations.push(input);
        const existing = ledger.get(input.idempotency_key);
        if (existing) { assert.equal(existing.request_digest, input.request_digest); return existing; }
        const call: SignalWorkspaceEngineInterpretationCallV1 = { admission: null, call_id: id(40 + ledger.size), execution_id: execution,
          workspace_id: workspace, attempt_token: id(60 + ledger.size), retry_of_call_id: input.retry_of_call_id ?? null, state: "reserved",
          reserved_micro_usd: input.reserved_micro_usd, settled_micro_usd: null, request_digest: input.request_digest,
          interpretation_revision_digest: null, editorial_repair: null, placement_repair: input.placement_repair ?? null, response: null };
        ledger.set(input.idempotency_key, call);
        return call;
      },
      async sent(input) {
        const active = byId(input.call_id), allowed = active.state === "reserved";
        if (allowed) active.state = "in_flight";
        return { call: active, send_authorized: allowed };
      },
      async response(input) {
        const active = byId(input.call_id);
        active.state = "response_persisted"; active.response = { ...input.response, complete: input.response.complete ?? true };
        return active;
      },
      async settle(input) {
        const active = byId(input.call_id);
        if (active.state !== "settled") charges++;
        active.state = "settled"; active.settled_micro_usd = 1;
        return active;
      },
      async fail(input) { const active = byId(input.call_id); active.state = input.outcome; return active; },
      async persist(input) {
        artifacts.push({ metadata: input.artifact.metadata, bytes: files.get(input.artifact.storage_key)! });
        return { artifact_id: id(8), replayed: artifacts.length > 1 };
      },
    },
    send: async input => {
      const repair = input.placement_repair;
      if (repair && repairTransport === "denied_once" && !denied) {
        denied = true;
        throw new WorkspaceInterpretationTransportErrorV1("workspace_engine_mass_consolidation_not_sent", "definitely_not_sent");
      }
      if (!(await input.authorize_send()))
        throw new WorkspaceInterpretationTransportErrorV1("workspace_engine_mass_consolidation_send_not_authorized", "outcome_unknown");
      sends.push(repair ? "repair" : "source");
      if (repair && repairTransport === "lost")
        throw new WorkspaceInterpretationTransportErrorV1("workspace_engine_mass_consolidation_transport_failed", "outcome_unknown");
      const raw = envelope(repair ? decide(JSON.parse(JSON.parse(repair.repair.request_body).messages[0].content).conflicts) : source);
      const receipt = { bytes: Buffer.from(raw), sha256: sha(raw), http_status: 200, provider_request_id: null, complete: true };
      await input.persist_receipt(receipt);
      return receipt;
    },
  };
  return { args, groupIds, batch, reservations, artifacts, sends, charges: () => charges, calls: () => [...ledger.values()],
    cleanup: () => rm(directory, { recursive: true, force: true }) };
}

test("a group left in a topic and in the excluded list costs one short follow-up, and a replay spends nothing and gives the same artifact", async () => {
  const f = await fixture((source, groups) => { source.excluded_groups.push({ group_id: groups[0]!, reason: "Listed here by mistake." }); });
  try {
    const result = await consolidateMassLabelingGroupsV1(f.args);
    assert.equal(result.output.topics.length, 5); assert.deepEqual(result.output.excluded_groups, []);
    assert.deepEqual(f.sends, ["source", "repair"]); assert.equal(f.charges(), 2);
    const [source, repair] = f.calls();
    assert.equal(f.reservations.length, 2);
    // The follow-up goes through the same reservation: same stage and budget, its own digest, bound to the stored answer.
    assert.deepEqual(f.reservations[1]!.mass_labeling_stage, f.reservations[0]!.mass_labeling_stage);
    assert.deepEqual(f.reservations[1]!.configuration, f.reservations[0]!.configuration);
    assert.equal(f.reservations[1]!.execution_token, f.reservations[0]!.execution_token);
    assert.equal(f.reservations[1]!.retry_of_call_id, undefined);
    assert.notEqual(f.reservations[1]!.request_digest, f.batch.request_digest);
    assert.equal(f.reservations[1]!.idempotency_key, `mass-map-repair:${f.reservations[1]!.request_digest.slice(7)}`);
    assert.ok(f.reservations[1]!.reserved_micro_usd < f.reservations[0]!.reserved_micro_usd);
    assert.deepEqual(f.reservations[1]!.placement_repair, { contract_version: "workspace-mass-labeling-placement-repair-v1",
      source_call_id: source!.call_id, source_request_digest: f.batch.request_digest, source_response_sha256: source!.response!.sha256 });
    // The artifact stays tied to the answer it came from and names the repair, who decided and what changed.
    const artifact = f.artifacts[0]!, stored = JSON.parse(artifact.bytes.toString("utf8"));
    assert.equal(artifact.metadata.call_id, source!.call_id); assert.equal(artifact.metadata.response_sha256, source!.response!.sha256);
    assert.equal(artifact.metadata.placement_repair_call_id, repair!.call_id);
    assert.equal(artifact.metadata.placement_repair_response_sha256, repair!.response!.sha256);
    assert.equal(artifact.metadata.placement_repair_decided_by, "model"); assert.equal(artifact.metadata.placement_repair_group_count, 1);
    assert.equal(artifact.metadata.placement_repair_removed_topic_count, 0);
    assert.equal(sha(stored.raw_response), source!.response!.sha256); assert.equal(sha(stored.placement_repair.raw_response), repair!.response!.sha256);
    assert.deepEqual(stored.placement_repair.repaired_groups, [{ group_id: f.groupIds[0], option: "topic:tema_0" }]);
    assert.deepEqual(stored.output, result.output);

    await consolidateMassLabelingGroupsV1(f.args);
    await consolidateMassLabelingGroupsV1(f.args);
    assert.deepEqual(f.sends, ["source", "repair"]); assert.equal(f.charges(), 2); assert.equal(f.calls().length, 2);
    assert.equal(f.artifacts.length, 3);
    assert.ok(f.artifacts.every(item => item.bytes.equals(artifact.bytes)));
    assert.ok(f.artifacts.every(item => JSON.stringify(item.metadata) === JSON.stringify(artifact.metadata)));
  } finally { await f.cleanup(); }
});

test("four groups left in two topics each are placed by the follow-up's answer, and what each topic lost is on the receipt", async () => {
  const f = await fixture((source, groups) => { source.topics[4]!.group_ids.push(groups[0]!, groups[1]!, groups[2]!, groups[3]!); },
    conflicts => ({ placements: conflicts.map((conflict, index) => ({ group_id: conflict.group_id, option: conflict.options[index % 2]!.option })) }));
  try {
    const result = await consolidateMassLabelingGroupsV1(f.args);
    assert.deepEqual(result.output.topics.map(topic => [topic.topic_key, topic.group_ids.length]), [["tema_0", 1], ["tema_2", 1], ["tema_4", 3]]);
    const stored = JSON.parse(f.artifacts[0]!.bytes.toString("utf8"));
    assert.deepEqual(stored.placement_repair.removed_topic_keys, ["tema_1", "tema_3"]);
    assert.deepEqual(stored.placement_repair.narrowed_topics, [{ topic_key: "tema_4", groups_when_defined: 5, groups_now: 3 }]);
    assert.equal(stored.placement_repair.decided_by, "model"); assert.equal(f.artifacts[0]!.metadata.placement_repair_group_count, 4);
    assert.deepEqual(f.sends, ["source", "repair"]); assert.equal(f.charges(), 2);
  } finally { await f.cleanup(); }
});

test("a follow-up whose answer still breaks the contract stops the run, and no second follow-up is ever sent", async () => {
  const f = await fixture((source, groups) => { source.topics[1]!.group_ids.push(groups[0]!); },
    conflicts => ({ placements: [{ group_id: conflicts[0]!.group_id, option: "topic:tema_3" }] }));
  try {
    await assert.rejects(consolidateMassLabelingGroupsV1(f.args), /^Error: workspace_engine_mass_consolidation_repair_invalid$/u);
    await assert.rejects(consolidateMassLabelingGroupsV1(f.args), /^Error: workspace_engine_mass_consolidation_repair_invalid$/u);
    // Both answers were stored and charged; nothing was published and nothing more was asked.
    assert.deepEqual(f.sends, ["source", "repair"]); assert.equal(f.charges(), 2); assert.equal(f.calls().length, 2);
    assert.ok(f.calls().every(call => call.state === "settled" && call.response)); assert.equal(f.artifacts.length, 0);
  } finally { await f.cleanup(); }
});

test("a follow-up that left no answer is not sent again", async () => {
  const f = await fixture((source, groups) => { source.topics[1]!.group_ids.push(groups[0]!); }, undefined, "lost");
  try {
    await assert.rejects(consolidateMassLabelingGroupsV1(f.args), /transport_failed/u);
    await assert.rejects(consolidateMassLabelingGroupsV1(f.args), /^Error: workspace_engine_mass_consolidation_repair_unavailable$/u);
    assert.deepEqual(f.sends, ["source", "repair"]); assert.equal(f.calls().length, 2); assert.equal(f.calls()[1]!.state, "outcome_unknown");
    assert.equal(f.charges(), 1); assert.equal(f.artifacts.length, 0);
  } finally { await f.cleanup(); }
});

test("a follow-up stopped before it was sent keeps its reservation and is asked on the next pass", async () => {
  const f = await fixture((source, groups) => { source.topics[1]!.group_ids.push(groups[0]!); }, undefined, "denied_once");
  try {
    await assert.rejects(consolidateMassLabelingGroupsV1(f.args), /mass_consolidation_not_sent/u);
    assert.deepEqual(f.sends, ["source"]); assert.equal(f.calls()[1]!.state, "reserved"); assert.equal(f.charges(), 1);
    const result = await consolidateMassLabelingGroupsV1(f.args);
    assert.deepEqual(result.output.topics.map(topic => topic.group_ids.length), [1, 1, 1, 1, 1]);
    assert.deepEqual(f.sends, ["source", "repair"]); assert.equal(f.calls().length, 2); assert.equal(f.charges(), 2);
  } finally { await f.cleanup(); }
});

test("an answer with another fault, or an offline recovery, asks nothing", async () => {
  const other = await fixture(source => { source.topics.splice(2, 1); });
  try {
    await assert.rejects(consolidateMassLabelingGroupsV1(other.args), /mass_consolidation_contract_invalid/u);
    assert.deepEqual(other.sends, ["source"]); assert.equal(other.reservations.length, 1); assert.equal(other.artifacts.length, 0);
  } finally { await other.cleanup(); }
  const offline = await fixture((source, groups) => { source.topics[1]!.group_ids.push(groups[0]!); });
  try {
    // A live pass that stops right after paying the source answer leaves only that receipt behind.
    const stores = { ...offline.args.stores!, async reserve(input: Parameters<NonNullable<typeof offline.args.stores>["reserve"]>[0]) {
      if (input.placement_repair) throw new Error("stopped_before_repair");
      return offline.args.stores!.reserve(input);
    } };
    await assert.rejects(consolidateMassLabelingGroupsV1({ ...offline.args, stores }), /stopped_before_repair/u);
    const source = offline.calls()[0]!;
    assert.ok(source.response);
    await assert.rejects(consolidateMassLabelingGroupsV1({ ...offline.args, recovery_only: true, recovery_call: source }),
      /mass_consolidation_contract_invalid/u);
    assert.deepEqual(offline.sends, ["source"]); assert.equal(offline.calls().length, 1); assert.equal(offline.artifacts.length, 0);
  } finally { await offline.cleanup(); }
});

test("two keys spelled outside the alphabet beside one group in two topics: the paid answer is kept and one short follow-up settles it", async () => {
  // The shape of the answer that left a real map without a catalog: ninety-nine topics, two keys written with an
  // accent and a capital, and one group in two topics. The follow-up could not be asked because of the two keys.
  const f = await fixture((source, groups) => { source.topics[3]!.topic_key = "temá_3"; source.topics[4]!.topic_key = "Tema_4";
    source.topics[1]!.group_ids.push(groups[0]!); });
  try {
    // The run as it stopped: the long answer was paid and stored, and nothing else happened.
    const stopped = { ...f.args.stores!, async reserve(input: Parameters<NonNullable<typeof f.args.stores>["reserve"]>[0]) {
      if (input.placement_repair) throw new Error("stopped_before_repair");
      return f.args.stores!.reserve(input);
    } };
    await assert.rejects(consolidateMassLabelingGroupsV1({ ...f.args, stores: stopped }), /stopped_before_repair/u);
    assert.deepEqual(f.sends, ["source"]);
    // Resume: the stored answer is read again, not asked for again, and only the short follow-up is sent.
    const result = await consolidateMassLabelingGroupsV1(f.args);
    assert.deepEqual(f.sends, ["source", "repair"]); assert.equal(f.calls().length, 2);
    assert.deepEqual(result.output.topics.map(topic => topic.topic_key), ["tema_0", "tema_1", "tema_2", "tema_3", "tema_4"]);
    assert.deepEqual(result.output.topics.map(topic => topic.name), ["Tema 0", "Tema 1", "Tema 2", "Tema 3", "Tema 4"]);
    assert.equal(result.output.topics.flatMap(topic => topic.group_ids).length, 5);
    // The stored answer keeps its bytes, with the keys as the model wrote them; the map carries the rewritten ones.
    const [source] = f.calls(), stored = JSON.parse(f.artifacts[0]!.bytes.toString("utf8"));
    assert.equal(sha(stored.raw_response), source!.response!.sha256);
    assert.ok(stored.raw_response.includes("temá_3"));
    assert.deepEqual(stored.output, result.output);
    // The checkpoint says which keys the engine rewrote, and a later pass writes the same checkpoint, byte for byte.
    assert.deepEqual(stored.topic_key_rewrites, { contract_version: "workspace-mass-labeling-topic-key-rewrite-v1", decided_by: "engine",
      rewrites: [{ from: "temá_3", to: "tema_3" }, { from: "Tema_4", to: "tema_4" }] });
    await consolidateMassLabelingGroupsV1(f.args);
    assert.deepEqual(f.sends, ["source", "repair"]); assert.equal(f.calls().length, 2);
    assert.ok(f.artifacts.every(item => item.bytes.equals(f.artifacts[0]!.bytes)));
  } finally { await f.cleanup(); }
  // With the keys as its only fault, the answer needs no follow-up at all.
  const keys = await fixture(source => { source.topics[2]!.topic_key = "Tema Dos"; });
  try {
    const result = await consolidateMassLabelingGroupsV1(keys.args);
    assert.deepEqual(keys.sends, ["source"]); assert.equal(keys.charges(), 1);
    assert.deepEqual(result.output.topics.map(topic => topic.topic_key).sort(), ["tema_0", "tema_1", "tema_3", "tema_4", "tema_dos"]);
  } finally { await keys.cleanup(); }
});

test("an answer the contract refuses stops the run as before and the log says what was found, without a word of it", async () => {
  const f = await fixture(source => { source.topics.splice(2, 1); });
  const written: string[] = [], original = console.error;
  console.error = (...values: unknown[]) => { written.push(values.map(String).join(" ")); };
  try {
    // The error is the contract's own, as it always was: the operator's recovery of a stored answer depends on it.
    await assert.rejects(consolidateMassLabelingGroupsV1(f.args), (error: Error) => {
      assert.equal(error.message, "mass_consolidation_contract_invalid");
      // The same error carries, for the run's summary, which failure it was and what the contract counted.
      assert.deepEqual(workspaceEngineFailureCauseV1(error), { contract_version: "workspace-engine-failure-cause-v1",
        code: "mass_consolidation_contract_invalid", counts: { topics: 4, excluded_groups: 0, source_groups: 5, topic_keys_rewritten: 0,
          duplicate_topic_keys: 0, groups_in_more_than_one_place: 0, groups_missing: 1, groups_unknown: 0, insufficient_groups_in_a_topic: 0,
          topics_without_localization: 0, localization_differs_from_name: 0 } });
      return true;
    });
  } finally { console.error = original; await f.cleanup(); }
  assert.equal(written.length, 1);
  const entry = JSON.parse(written[0]!);
  assert.equal(entry.event, "mass_consolidation_refused");
  assert.equal(entry.cause, "mass_consolidation_contract_invalid");
  assert.equal(entry.execution_id, id(2)); assert.equal(entry.call_id, f.calls()[0]!.call_id);
  assert.deepEqual({ topics: entry.diagnosis.topics, missing: entry.diagnosis.groups_missing, twice: entry.diagnosis.groups_in_more_than_one_place,
    stop_reason: entry.diagnosis.stop_reason, output: entry.diagnosis.output }, { topics: 4, missing: 1, twice: 0, stop_reason: "end_turn", output: "schema_valid" });
  for (const word of ["Tema", "Definición", "tema_"]) assert.equal(written[0]!.includes(word), false, word);
});
