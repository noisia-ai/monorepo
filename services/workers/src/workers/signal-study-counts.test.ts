import test from "node:test";
import assert from "node:assert/strict";
import { resolveSignalStudyAxesV1, studySubjects, studyTarget } from "@noisia/query-engine";
import { subjectMatrix } from "./signal-study-counts";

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
