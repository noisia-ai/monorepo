import assert from "node:assert/strict";
import test from "node:test";
import { buildMassLabelingConsolidationRequestV1, parseMassLabelingConsolidationResponseV1, massLabelingTopicKeyRewriteRecordV1,
  type MassLabelingSourceGroupV1 } from "@noisia/query-engine";
import { createMassLabelingMapV1 } from "./signal-mass-labeling";

// Adopting a map reads the stored answer again. An answer whose topic keys the engine rewrote must be read with the
// same keys the map was built with, and what the checkpoint says about them must be what the answer gives.
// The checks run before the first query, so a database that refuses to connect shows which side of them a case ends on.

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const reached = new Error("reached_the_database");
const database = { connect: async () => { throw reached; }, query: async () => { throw reached; } } as never;
const groups: MassLabelingSourceGroupV1[] = Array.from({ length: 4 }, (_, index) => ({ group_id: `guided:synthetic_${index}`,
  cluster_digest: `sha256:${String(index).repeat(64)}`, name: `Synthetic topic ${index}`, definition: `Synthetic description ${index}.`,
  status: "coherent", source_artifact_id: id(10 + index) }));
const batch = buildMassLabelingConsolidationRequestV1({ workspace_id: id(1), source_engine_execution_id: id(2), source_groups: groups });

function stored(keys: string[], record?: (found: ReturnType<typeof massLabelingTopicKeyRewriteRecordV1>) => unknown) {
  const answer = { topics: groups.map((group, index) => ({ topic_key: keys[index]!, name: group.name!, definition: group.definition!, group_ids: [group.group_id] })),
    excluded_groups: [] };
  const raw_response = JSON.stringify({ model: batch.configuration.model, type: "message", role: "assistant", stop_reason: "end_turn",
    usage: { input_tokens: 100, output_tokens: 80 }, content: [{ type: "text", text: JSON.stringify(answer) }] });
  const output = parseMassLabelingConsolidationResponseV1(batch, raw_response).output;
  const found = massLabelingTopicKeyRewriteRecordV1(raw_response), said = record ? record(found) : found;
  const consolidation_raw = JSON.stringify({ contract_version: "workspace-mass-labeling-consolidation-v1", workspace_id: id(1),
    source_engine_execution_id: id(2), source_groups: batch.source_groups, source_groups_digest: batch.source_groups_digest,
    raw_response, output, ...(said ? { topic_key_rewrites: said } : {}) });
  return { output, adopt: () => createMassLabelingMapV1({ database, workspace_id: id(1), actor_user_id: id(3), source_engine_execution_id: id(2),
    assignments_artifact_id: id(4), assignments_raw: "synthetic assignments", consolidation_artifact_id: id(5), consolidation_raw,
    source_checkpoints: [], catalog: output.topics }) };
}

test("a stored answer with rewritten topic keys is adopted under the keys the map was built with", async () => {
  const misspelled = ["synthetic_0", "Synthetic_Uno", "synthetic_dós", "synthetic_3"];
  const f = stored(misspelled);
  assert.deepEqual(f.output.topics.map(topic => topic.topic_key), ["synthetic_0", "synthetic_3", "synthetic_dos", "synthetic_uno"]);
  await assert.rejects(f.adopt(), reached);
  // The checkpoint must say which keys were rewritten, and say it as the answer gives it.
  await assert.rejects(stored(misspelled, () => null).adopt(), /mass_labeling_consolidation_invalid/u);
  await assert.rejects(stored(misspelled, found => ({ ...found!, rewrites: found!.rewrites.slice(0, 1) })).adopt(), /mass_labeling_consolidation_invalid/u);
  await assert.rejects(stored(misspelled, found => ({ ...found!, rewrites: found!.rewrites.map(item => ({ ...item, to: `${item.to}_x` })) })).adopt(),
    /mass_labeling_consolidation_invalid/u);
  // Another version of the rewriting is not one this reader can check.
  await assert.rejects(stored(misspelled, found => ({ ...found!, contract_version: "workspace-mass-labeling-topic-key-rewrite-v2" })).adopt(),
    /mass_labeling_consolidation_invalid/u);
});

test("a stored answer with well-formed keys is adopted as before, with no record, and may not carry one", async () => {
  const formed = ["synthetic_0", "synthetic_1", "synthetic_2", "synthetic_3"];
  await assert.rejects(stored(formed).adopt(), reached);
  await assert.rejects(stored(formed, () => ({ contract_version: "workspace-mass-labeling-topic-key-rewrite-v1", decided_by: "engine",
    rewrites: [{ from: "Synthetic_1", to: "synthetic_1" }] })).adopt(), /mass_labeling_consolidation_invalid/u);
});
