import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { buildMassLabelingConsolidationRequestV1, buildMassLabelingPlacementRepairRequestV1 as build,
  applyMassLabelingPlacementRepairV1 as apply, parseMassLabelingConsolidationResponseV1 as parse,
  canonicalMassLabelingTopicKeysV1 as canonical, diagnoseMassLabelingConsolidationResponseV1 as diagnose,
  massLabelingTopicKeyRewriteRecordV1 as rewriteRecord,
  MASS_LABELING_PLACEMENT_REPAIR_PROMPT_V1 } from "./signal-mass-labeling-consolidation-v1";
import { SIGNAL_WORKSPACE_MASS_LABELING_PRODUCT_CONFIGURATION_V2 as configuration } from "./signal-workspace-interpretation-v1";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const sha = (value: string) => `sha256:${createHash("sha256").update(value).digest("hex")}`;
const call = id(3);
const envelope = (value: unknown) => JSON.stringify({ model: configuration.model, type: "message", role: "assistant",
  stop_reason: "end_turn", usage: { input_tokens: 100, output_tokens: 80 }, content: [{ type: "text", text: JSON.stringify(value) }] });
type Topic = { topic_key: string; name: string; definition: string; group_ids: string[]; localization: unknown };
type Output = { topics: Topic[]; excluded_groups: Array<{ group_id: string; reason: string }>; category_lexicon: unknown };

/** Six groups, each in its own topic. Tests then place some of them twice, as the two real answers did. */
function fixture(change: (output: Output, group: (index: number) => string) => void) {
  const groups = Array.from({ length: 6 }, (_, index) => ({ group_id: `guided:synthetic_${index}`, cluster_digest: sha(`group${index}`),
    name: `Synthetic topic ${index}`, definition: `Synthetic description ${index}.`,
    status: index === 5 ? "insufficient" as const : "coherent" as const, source_artifact_id: id(index + 10) }))
    .map(group => group.status === "insufficient" ? { ...group, name: null, definition: null } : group);
  const category_context = { category: "Synthetic category", terms: ["Synthetic category", "Synthetic term"] };
  const batch = buildMassLabelingConsolidationRequestV1({ workspace_id: id(1), source_engine_execution_id: id(2),
    source_groups: groups, configuration, category_context });
  const output: Output = { topics: groups.slice(0, 5).map((group, index) => {
    const en = { name: group.name!, definition: group.definition! };
    return { topic_key: `synthetic_${index}`, ...en, group_ids: [group.group_id],
      localization: { original_language: "en", original: en, en, es: { name: `Tema sintético ${index}`, definition: `Descripción sintética ${index}.` } } };
  }), excluded_groups: [{ group_id: groups[5]!.group_id, reason: "No text to analyse." }], category_lexicon: category_context };
  change(output, index => groups[index]!.group_id);
  return { batch, raw: envelope(output), group: (index: number) => groups[index]!.group_id };
}
const answer = (placements: Array<{ group_id: string; option: string }>) => envelope({ placements });

test("one group left in a topic and in the excluded list is asked about once, and either choice gives a valid map", () => {
  const f = fixture((output, group) => { output.excluded_groups.push({ group_id: group(0), reason: "Listed here by mistake." }); });
  assert.throws(() => parse(f.batch, f.raw), /contract_invalid/u);
  const repair = build({ batch: f.batch, raw_response: f.raw, source_call_id: call })!;
  assert.deepEqual(repair.conflicts, [{ group_id: f.group(0), options: ["topic:synthetic_0", "excluded"] }]);
  const body = JSON.parse(repair.request_body), packet = JSON.parse(body.messages[0].content);
  assert.equal(body.model, "claude-sonnet-4-6"); assert.equal(body.system, MASS_LABELING_PLACEMENT_REPAIR_PROMPT_V1);
  assert.equal(packet.source_call_id, call); assert.equal(packet.source_response_sha256, sha(f.raw)); assert.equal(packet.conflicts.length, 1);
  assert.deepEqual(packet.conflicts[0].options[1], { option: "excluded", reason: "Listed here by mistake." });
  assert.equal(packet.conflicts[0].options[0].topic.group_count, 1);
  // Only the groups in question travel: nothing about the other topics or groups.
  assert.equal(repair.request_body.includes("Synthetic description 3"), false);
  assert.ok(repair.reserved_micro_usd > 0 && repair.reserved_micro_usd < f.batch.reserved_micro_usd);

  const kept = apply({ batch: f.batch, raw_response: f.raw, source_call_id: call, repair_raw_response: answer([{ group_id: f.group(0), option: "topic:synthetic_0" }]) });
  assert.equal(kept.output.topics.length, 5); assert.deepEqual(kept.output.excluded_groups.map(item => item.group_id), [f.group(5)]);
  assert.deepEqual(kept.receipt.removed_topic_keys, []); assert.deepEqual(kept.receipt.narrowed_topics, []);
  assert.equal(kept.receipt.decided_by, "model"); assert.deepEqual(kept.receipt.repaired_groups, [{ group_id: f.group(0), option: "topic:synthetic_0" }]);
  assert.equal(kept.receipt.source_response_sha256, sha(f.raw)); assert.equal(kept.receipt.request_digest, repair.request_digest);

  // Sent to the excluded list, its topic has no group left and leaves the map; the receipt says so.
  const dropped = apply({ batch: f.batch, raw_response: f.raw, source_call_id: call, repair_raw_response: answer([{ group_id: f.group(0), option: "excluded" }]) });
  assert.deepEqual(dropped.output.topics.map(topic => topic.topic_key), ["synthetic_1", "synthetic_2", "synthetic_3", "synthetic_4"]);
  assert.deepEqual(dropped.output.excluded_groups.map(item => item.group_id), [f.group(0), f.group(5)]);
  assert.deepEqual(dropped.receipt.removed_topic_keys, ["synthetic_0"]);
});

test("four groups each left in two topics are resolved by the answer, and topics that lose a group say so", () => {
  const f = fixture((output, group) => {
    output.topics[4]!.group_ids.push(group(0), group(1), group(2), group(3));
  });
  const repair = build({ batch: f.batch, raw_response: f.raw, source_call_id: call })!;
  assert.deepEqual(repair.conflicts.map(conflict => conflict.options), [0, 1, 2, 3].map(index => [`topic:synthetic_${index}`, "topic:synthetic_4"]));
  const repairRaw = answer([{ group_id: f.group(0), option: "topic:synthetic_4" }, { group_id: f.group(1), option: "topic:synthetic_1" },
    { group_id: f.group(2), option: "topic:synthetic_4" }, { group_id: f.group(3), option: "topic:synthetic_3" }]);
  const result = apply({ batch: f.batch, raw_response: f.raw, source_call_id: call, repair_raw_response: repairRaw });
  assert.deepEqual(result.output.topics.map(topic => [topic.topic_key, topic.group_ids]), [
    ["synthetic_1", [f.group(1)]], ["synthetic_3", [f.group(3)]], ["synthetic_4", [f.group(0), f.group(2), f.group(4)]]]);
  assert.deepEqual(result.receipt.removed_topic_keys, ["synthetic_0", "synthetic_2"]);
  // The definition was written with five groups and three remain.
  assert.deepEqual(result.receipt.narrowed_topics, [{ topic_key: "synthetic_4", groups_when_defined: 5, groups_now: 3 }]);
  assert.equal(result.output.topics[2]!.definition, "Synthetic description 4.");
  assert.deepEqual(result.usage, { input_tokens: 100, output_tokens: 80, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 });
});

test("the question and the merged map are pure functions of the two stored answers", () => {
  const f = fixture((output, group) => { output.topics[1]!.group_ids.push(group(0)); });
  const first = build({ batch: f.batch, raw_response: f.raw, source_call_id: call })!;
  const again = build({ batch: structuredClone(f.batch), raw_response: f.raw, source_call_id: call.toUpperCase() })!;
  assert.equal(again.request_body, first.request_body); assert.equal(again.request_digest, first.request_digest);
  // Another source call or another stored answer is another question.
  assert.notEqual(build({ batch: f.batch, raw_response: f.raw, source_call_id: id(4) })!.request_digest, first.request_digest);
  assert.notEqual(build({ batch: f.batch, raw_response: `${f.raw} `, source_call_id: call })!.request_digest, first.request_digest);
  const repairRaw = answer([{ group_id: f.group(0), option: "topic:synthetic_1" }]);
  const args = { batch: f.batch, raw_response: f.raw, source_call_id: call, repair_raw_response: repairRaw };
  const before = JSON.stringify(f.batch);
  assert.equal(JSON.stringify(apply(args)), JSON.stringify(apply(args))); assert.equal(JSON.stringify(f.batch), before);
  assert.equal(apply(args).receipt.response_sha256, sha(repairRaw));
});

test("a repair answer that does not settle every group with a supplied place fails, and the contract is not loosened", () => {
  const f = fixture((output, group) => { output.topics[1]!.group_ids.push(group(0)); output.excluded_groups.push({ group_id: group(2), reason: "Listed twice." }); });
  const args = { batch: f.batch, raw_response: f.raw, source_call_id: call };
  const good = [{ group_id: f.group(0), option: "topic:synthetic_1" }, { group_id: f.group(2), option: "excluded" }];
  assert.equal(apply({ ...args, repair_raw_response: answer(good) }).output.topics.length, 3);
  for (const placements of [
    good.slice(0, 1), [...good, good[0]!], [...good, { group_id: f.group(3), option: "topic:synthetic_3" }],
    [{ ...good[0]!, option: "topic:synthetic_4" }, good[1]!], [{ ...good[0]!, option: "topic:invented" }, good[1]!],
    [good[0]!, { ...good[1]!, option: "topic:synthetic_1" }], [],
  ]) assert.throws(() => apply({ ...args, repair_raw_response: answer(placements) }), /placement_repair_invalid/u);
  assert.throws(() => apply({ ...args, repair_raw_response: envelope({ placements: good, note: "extra" }) }), /placement_repair_invalid/u);
  assert.throws(() => apply({ ...args, repair_raw_response: JSON.stringify({ ...JSON.parse(answer(good)), stop_reason: "max_tokens" }) }), /placement_repair_invalid/u);
  assert.throws(() => apply({ ...args, repair_raw_response: JSON.stringify({ ...JSON.parse(answer(good)), model: "claude-opus-4-8" }) }), /placement_repair_invalid/u);
});

test("nothing is asked when groups in two places are not the answer's only fault", () => {
  const none = fixture(() => undefined);
  assert.equal(build({ batch: none.batch, raw_response: none.raw, source_call_id: call }), null);
  for (const change of [
    // A group in no place at all, beside one in two.
    (output: Output, group: (index: number) => string) => { output.topics[1]!.group_ids.push(group(0)); output.topics.splice(3, 1); },
    // The same place twice is not a choice.
    (output: Output, group: (index: number) => string) => { output.topics[0]!.group_ids.push(group(0)); },
    // A group without enough text cannot go in a topic, so it has no choice either.
    (output: Output, group: (index: number) => string) => { output.topics[0]!.group_ids.push(group(5)); },
    // A wording fault no placement can mend.
    (output: Output, group: (index: number) => string) => { output.topics[1]!.group_ids.push(group(0)); output.topics[2]!.definition += " changed"; },
    (output: Output, group: (index: number) => string) => { output.topics[1]!.group_ids.push(group(0)); output.topics[2]!.topic_key = "synthetic_3"; },
    (output: Output, group: (index: number) => string) => { output.topics[1]!.group_ids.push(group(0)); output.category_lexicon = { category: "Another", terms: ["x"] }; },
  ]) {
    const f = fixture(change);
    assert.throws(() => parse(f.batch, f.raw), /contract_invalid/u);
    assert.equal(build({ batch: f.batch, raw_response: f.raw, source_call_id: call }), null);
    assert.throws(() => apply({ batch: f.batch, raw_response: f.raw, source_call_id: call, repair_raw_response: answer([{ group_id: f.group(0), option: "topic:synthetic_1" }]) }), /placement_repair_invalid/u);
  }
  const f = fixture((output, group) => { output.topics[1]!.group_ids.push(group(0)); });
  assert.throws(() => build({ batch: f.batch, raw_response: f.raw, source_call_id: "not-a-call" }), /placement_repair_invalid/u);
  const changed = structuredClone(f.batch); changed.category_context!.terms.push("changed");
  assert.throws(() => build({ batch: changed, raw_response: f.raw, source_call_id: call }), /placement_repair_invalid/u);
});

test("a topic key spelled outside the alphabet is rewritten the same way by every reader, and nothing else is", () => {
  // The shape that left a real map without a catalog: one key with an accent and one with a capital among valid ones.
  const f = fixture(output => { output.topics[3]!.topic_key = "synthetic_tópico_3"; output.topics[4]!.topic_key = "syntheticTopic_4"; });
  const before = JSON.parse(JSON.parse(f.raw).content[0].text) as Output;
  const { output } = parse(f.batch, f.raw);
  assert.deepEqual(output.topics.map(topic => topic.topic_key), ["synthetic_0", "synthetic_1", "synthetic_2", "synthetic_topico_3", "synthetictopic_4"]);
  for (const topic of output.topics) {
    const source = before.topics.find(item => item.group_ids[0] === topic.group_ids[0])!;
    assert.equal(topic.name, source.name); assert.equal(topic.definition, source.definition);
    assert.deepEqual(topic.localization, source.localization); assert.deepEqual(topic.group_ids, source.group_ids);
  }
  // With no other fault there is nothing to ask.
  assert.equal(build({ batch: f.batch, raw_response: f.raw, source_call_id: call }), null);
  // The record for the checkpoint is read from the stored answer alone: the same every time, and none when no key changed.
  const record = rewriteRecord(f.raw);
  assert.deepEqual(record, { contract_version: "workspace-mass-labeling-topic-key-rewrite-v1", decided_by: "engine",
    rewrites: [{ from: "synthetic_tópico_3", to: "synthetic_topico_3" }, { from: "syntheticTopic_4", to: "synthetictopic_4" }] });
  assert.deepEqual(rewriteRecord(f.raw), record);
  assert.equal(rewriteRecord(fixture(() => undefined).raw), null);
  assert.equal(rewriteRecord("not an answer"), null);
  // An answer whose keys are all well formed is returned as it came, the same object.
  const whole = { topics: [{ topic_key: "one" }, { topic_key: "two_2" }], excluded_groups: [] };
  assert.equal(canonical(whole), whole);
  const rewritten = (keys: unknown[]) => (canonical({ topics: keys.map(topic_key => ({ topic_key })) }) as { topics: Array<{ topic_key: unknown }> })
    .topics.map(topic => topic.topic_key);
  // Accents, capitals, spaces and signs; a key that would not start with a letter; a key with nothing left.
  assert.deepEqual(rewritten(["Año Nuevo", "PRECIO-alto", "9_lives", "¡¿", "ok_key"]), ["ano_nuevo", "precio_alto", "t_9_lives", "t", "ok_key"]);
  // A rewritten key never takes one that is in use: the well-formed key keeps its place and the other gets a number.
  assert.deepEqual(rewritten(["café", "cafe", "Cafe", "cafe_2"]), ["cafe_3", "cafe", "cafe_4", "cafe_2"]);
  // Too long a key is cut to the contract's length.
  assert.equal((rewritten(["Á" + "a".repeat(200)])[0] as string).length, 120);
  // What is not a key is left for the contract to refuse.
  assert.deepEqual(rewritten([7, null, "fine"]), [7, null, "fine"]);
  assert.equal(canonical(null), null); assert.deepEqual(canonical({ placements: [] }), { placements: [] });
  // Two well-formed keys that are the same are still a fault.
  const twin = fixture(output => { output.topics[2]!.topic_key = "synthetic_3"; });
  assert.throws(() => parse(twin.batch, twin.raw), /contract_invalid/u);
});

test("keys outside the alphabet beside a group in two topics leave only the placement to ask about", () => {
  // The doubled group sits in a topic whose key is rewritten, so the places are offered and applied under the same key.
  const f = fixture((output, group) => { output.topics[1]!.topic_key = "Synthetic Uno"; output.topics[4]!.topic_key = "synthetic_cuatró";
    output.topics[1]!.group_ids.push(group(0)); });
  assert.throws(() => parse(f.batch, f.raw), /contract_invalid/u);
  const repair = build({ batch: f.batch, raw_response: f.raw, source_call_id: call })!;
  assert.deepEqual(repair.conflicts, [{ group_id: f.group(0), options: ["topic:synthetic_0", "topic:synthetic_uno"] }]);
  for (const option of repair.conflicts[0]!.options) {
    const applied = apply({ batch: f.batch, raw_response: f.raw, source_call_id: call, repair_raw_response: answer([{ group_id: f.group(0), option }]) });
    // A topic left without a group goes, as in any repair; the others are there under their rewritten keys.
    assert.deepEqual(applied.output.topics.map(topic => topic.topic_key).sort(), [...(option === "topic:synthetic_0" ? ["synthetic_0"] : []),
      "synthetic_2", "synthetic_3", "synthetic_cuatro", "synthetic_uno"]);
    assert.deepEqual(applied.receipt.removed_topic_keys, option === "topic:synthetic_0" ? [] : ["synthetic_0"]);
    assert.equal(applied.output.topics.find(topic => topic.group_ids.includes(f.group(0)))!.topic_key, option.slice("topic:".length));
    assert.equal(applied.output.topics.flatMap(topic => topic.group_ids).length, 5);
  }
});

test("the diagnosis of a refused answer counts what the contract found and repeats no word of the answer", () => {
  const f = fixture((output, group) => { output.topics[3]!.topic_key = "synthetic_tópico_3"; output.topics[1]!.group_ids.push(group(0));
    output.topics.splice(2, 1); output.topics[0]!.group_ids.push(group(5)); output.topics[0]!.name = ""; });
  const report = diagnose(f.batch, f.raw);
  assert.deepEqual({ envelope: report.envelope, output: report.output, stop_reason: report.stop_reason, topics: report.topics,
    excluded_groups: report.excluded_groups, source_groups: report.source_groups, rewritten: report.topic_keys_rewritten,
    twice: report.groups_in_more_than_one_place, missing: report.groups_missing, unknown: report.groups_unknown,
    insufficient: report.insufficient_groups_in_a_topic, lexicon: report.category_lexicon },
    { envelope: "ok", output: "schema_invalid", stop_reason: "end_turn", topics: 4, excluded_groups: 1, source_groups: 6, rewritten: 1,
      twice: 2, missing: 1, unknown: 0, insufficient: 1, lexicon: "ok" });
  assert.deepEqual(report.schema_issues, { "topics.[].name :: too_small": 1, "topics.[].name :: custom": 1 });
  const written = JSON.stringify(report);
  for (const word of ["Synthetic", "synthetic_", "sintétic", "tópico", "No text"]) assert.equal(written.includes(word), false, word);
  // What is not an answer at all is told apart from an answer the contract refuses.
  assert.equal(diagnose(f.batch, "not json").envelope, "not_json");
  const cut = JSON.parse(f.raw); cut.stop_reason = "max_tokens"; cut.content[0].text = cut.content[0].text.slice(0, 40);
  assert.deepEqual([diagnose(f.batch, JSON.stringify(cut)).stop_reason, diagnose(f.batch, JSON.stringify(cut)).output], ["max_tokens", "not_json"]);
});
