import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { signalConsumerAnswerSqlV1 } from "./signal-workspace-topics-serving";

/**
 * Topics and Monitoring read trigger and barrier from one answer per mention. For a brand of consumers it is the mass
 * classifier's; for a brand whose subject is a matter of position it is worked out from its two answers of support and
 * opposition. Rehearsed on a real brand: with the brand as it is, both screens and the list of examples came out equal
 * to the ones before this change.
 */
test("a brand of consumers reads the mass classifier's answer above 0.7, with the text it always had", () => {
  const cases: Array<[boolean, boolean, string]> = [
    [true, true, "COALESCE(review.trigger_barrier,prior.probabilities->'trigger_barrier')"], [true, false, "COALESCE(review.trigger_barrier,NULL::jsonb)"],
    [false, true, "COALESCE(NULL::jsonb,NULL::jsonb)"], [false, false, "COALESCE(NULL::jsonb,NULL::jsonb)"]];
  for (const [current, product, answer] of cases) {
    assert.deepEqual(signalConsumerAnswerSqlV1({ mass_consumer_category_current: current, mass_product: product }, "eligible"), { answer, joins: "", over: ">0.7", under: "<=0.7" });
  }
});

test("a brand of position reads its two answers for what the mention reads on the map, with one line for both sides", () => {
  const read = signalConsumerAnswerSqlV1({ mass_position: { support: 41, opposition: 42, line: 0.6 }, mass_consumer_category_current: true, mass_product: true }, "root");
  assert.equal(read.answer, "(CASE WHEN support.root_id IS NULL OR opposition.root_id IS NULL THEN NULL ELSE jsonb_build_object('choice',"
    + "CASE WHEN support.probability>=0.6::real AND opposition.probability>=0.6::real THEN 'mixed' WHEN support.probability>=0.6::real THEN 'trigger' WHEN opposition.probability>=0.6::real THEN 'barrier' ELSE 'none' END,"
    + "'probabilities',jsonb_build_object('trigger',support.probability,'barrier',opposition.probability,'mixed',LEAST(support.probability,opposition.probability),"
    + "'none',1-GREATEST(support.probability,opposition.probability)::numeric)) END)");
  assert.equal(read.joins, " LEFT JOIN signal_mass_labeling_items read_item ON read_item.workspace_id=$1::uuid AND read_item.map_id=$2::uuid AND read_item.root_id=root.root_id"
    + " LEFT JOIN signal_listening_answers support ON support.question_id=41 AND support.root_id=root.root_id AND support.workspace_id=$1::uuid AND support.input_sha=decode(substr(read_item.input_digest,8),'hex')"
    + " LEFT JOIN signal_listening_answers opposition ON opposition.question_id=42 AND opposition.root_id=root.root_id AND opposition.workspace_id=$1::uuid AND opposition.input_sha=support.input_sha");
  assert.deepEqual([read.over, read.under], [">=0.6", "<0.6"]);
  // The classifier's answer for consumers is never read for such a brand, whatever was asked before.
  assert.equal(read.answer.includes("trigger_barrier"), false);
  // Before its questions were ever asked they have no id: no answer joins, and every mention is unresolved.
  const unasked = signalConsumerAnswerSqlV1({ mass_position: { support: 0, opposition: 0, line: 0.6 } }, "eligible");
  assert.match(unasked.joins, /support\.question_id=0 AND support\.root_id=eligible\.root_id/u);
  for (const id of [1.5, -1, Number.NaN, "7; DROP" as never]) {
    assert.throws(() => signalConsumerAnswerSqlV1({ mass_position: { support: id, opposition: 42, line: 0.6 } }, "root"), /workspace_topics_position_invalid/u);
  }
  assert.throws(() => signalConsumerAnswerSqlV1({ mass_position: { support: 41, opposition: 42, line: 6 } }, "root"), /position_direction_invalid/u);
});

test("the counts, the examples and the scope of the screens all go through that one reading", () => {
  const source = readFileSync(new URL("./signal-workspace-topics-serving.ts", import.meta.url), "utf8");
  // The counts of Topics and Monitoring (one query for both) and the list of examples.
  assert.match(source, /const consumer = signalConsumerAnswerSqlV1\(ctx, "eligible"\);/u);
  assert.match(source, /const consumer=signalConsumerAnswerSqlV1\(ctx,"root"\);/u);
  assert.match(source, /\$\{consumer\.answer\} answer\s+FROM period_roots eligible/u);
  assert.match(source, /review\.root_id=eligible\.root_id\$\{consumer\.joins\}/u);
  assert.match(source, /review\.root_id=root\.root_id\$\{consumer\.joins\}/u);
  assert.match(source, /FROM reviewed_consumers WHERE probability\$\{consumer\.over\} AND/u);
  assert.match(source, /AND \$\{consumer\.answer\}->>'choice'=\$7/u);
  // Mentions that support and oppose at once are counted apart, and only for a brand of position.
  assert.match(source, /\$\{ctx\.mass_position \? `\s+'mixed',count\(\*\) FILTER\(WHERE matched AND answer->>'choice'='mixed'/u);
  // No count of a direction is left with the line of the classifier for consumers written into it.
  assert.equal((source.match(/\{probabilities,(?:trigger|barrier|none)\}'\)::double precision>0\.7/gu) ?? []).length, 0);
  assert.equal(source.includes("WHERE probability>0.7"), false);
  assert.equal((source.match(/\{probabilities,(?:trigger|barrier|mixed|none)\}'\)::double precision\$\{consumer\.over\}/gu) ?? []).length, 4);
  // Who is a person speaking is still read at its own line, which is not the one of the direction.
  assert.ok((source.match(/\{promotion,noul\}'\)::double precision<=0\.7/gu) ?? []).length >= 2);
  // The scope of a brand of consumers is the one it was: only a brand of position adds to it.
  assert.match(source, /\.\.\.\(ctx\.mass_position \? \{ mass_position: ctx\.mass_position \} : \{\}\) \}\);/u);
  // Suggestions for the lexicon look outside the lexicon, where the two questions are not asked: they are left as they were.
  assert.match(source, /COALESCE\(review\.trigger_barrier, \$\{ctx\.mass_product \? "prior\.probabilities->'trigger_barrier'" : "NULL::jsonb"\}\) answer/u);
});

test("a brand of position without a category is still read as one: nothing is asked yet, and never the other classifier", () => {
  const source = readFileSync(new URL("./signal-workspace-topics-serving.ts", import.meta.url), "utf8");
  const read = source.slice(source.indexOf("async function positionRead("), source.indexOf("export function signalConsumerAnswerSqlV1("));
  // Only the mark decides the kind of brand.
  assert.match(read, /if \(\(await readSignalStudyStanceV1\(client, workspace_id\)\)\.stance_kind !== "position"\) return null;/u);
  assert.match(read, /if \(!category\.trim\(\)\) return \{ support: 0, opposition: 0, line: SIGNAL_POSITION_DIRECTION_V1\.line \};/u);
  // With no question asked, no answer joins and every mention is unresolved.
  const unasked = signalConsumerAnswerSqlV1({ mass_position: { support: 0, opposition: 0, line: 0.6 }, mass_consumer_category_current: true, mass_product: true }, "eligible");
  assert.equal(unasked.answer.includes("trigger_barrier"), false);
});
