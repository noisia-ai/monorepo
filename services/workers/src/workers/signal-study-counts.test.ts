import test from "node:test";
import assert from "node:assert/strict";
import { SIGNAL_STUDY_DEFAULT_TEMPLATE_V1, resolveSignalStudyAxesV1, studySubjects, studyTarget } from "@noisia/query-engine";
import { subjectMatrix, topicDirection } from "./signal-study-counts";

const subject = { kind: "own_brand" as const, name: "One", own_brand: "One", category: "drinks", competitors: ["Two", "Three"], alternatives: [] };
const rows = ["own_brand", "competitor_brand_s02", "competitor_brand_s03", "competitor_as_product_s02", "competitor_brand_s03",
  "category", "competitor_brand", "competitor_brand_s03"].map((target, i) => ({
    root_id: String(i), ...studyTarget(target, subject), use: "literal",
    direction: ["trigger", "barrier", "mixed", "trigger", "barrier", "trigger", "barrier", "none"][i]!
  }));
const axes = new Map(rows.map(row => [row.root_id, resolveSignalStudyAxesV1(subject, row)]));
test("a motive counts the actual brand direction once, with a denominator per brand", () => {
  const matrix = subjectMatrix(studySubjects(subject), rows, axes);
  assert.deepEqual(matrix(["0", "1", "1", "2", "4", "5", "6", "7"]), {
    s01: { mentions: 1, trigger: 1, barrier: 0, tension: 0, share_of_directed: 1 },
    s02: { mentions: 1, trigger: 0, barrier: 1, tension: 0, share_of_directed: .5 },
    s03: { mentions: 2, trigger: 0, barrier: 1, tension: 1, share_of_directed: 1 },
  });
  assert.deepEqual(matrix([]).s02, { mentions: 0, trigger: 0, barrier: 0, tension: 0, share_of_directed: 0 });
});

test("topic direction crosses all directed roots once, applies the minimum and uses the stance verbs", () => {
  const rule = { ...SIGNAL_STUDY_DEFAULT_TEMPLATE_V1.topic_direction!, min_mentions: 2 };
  const topics = Array.from({ length: 8 }, (_, i) => "key" + i);
  const roots = new Set(axes.keys());
  const membership = new Map([["0", [...topics, "key0", "small"]], ["5", topics], ["1", topics], ["7", topics]]);
  const result = topicDirection(roots, membership, axes, rule, false);
  assert.equal(result.length, 8);
  assert.deepEqual(result[7], { topic_key: "key7", mentions: 2, trigger: 2, barrier: 0, tension: 0, verbs: rule.consumption });
  assert.equal(result[0]!.mentions, 2);
  assert.deepEqual(topicDirection(roots, membership, axes, rule, true)[0]!.verbs, rule.position);
});
