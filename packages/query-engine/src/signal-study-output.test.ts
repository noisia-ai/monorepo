import test from "node:test";
import assert from "node:assert/strict";
import { compileSignalStudyAxesV1, SIGNAL_STUDY_TB_TEMPLATE_V3_13, studySubjects, studyTarget,
  SIGNAL_STUDY_DEFAULT_TEMPLATE_V1 as template, SIGNAL_STUDY_AGENT_TEMPLATE_V1 as guided,
  signalStudyInMotivePoolV1, planSignalStudyGroupingV1, resolveSignalStudyAxesV1, studyDominantDirection,
  studyHasBothDirections } from "./signal-study-v1";

const subject = { kind: "own_brand" as const, name: "One", own_brand: "One", category: "drinks", competitors: ["Two", "Three"], alternatives: [] };

test("both recipes discover without a direction filter and reserve two groups on the minority side", () => {
  for (const recipe of [guided, template]) {
    for (const direction of ["trigger", "barrier", "mixed", "none"]) {
      const axes = resolveSignalStudyAxesV1(subject, { direction, direction_probability: 1, use: "literal", target: "own_brand" }, recipe.rules);
      assert.ok(signalStudyInMotivePoolV1({ ...recipe, rules: { ...recipe.rules, group_directions: ["barrier"] } }, axes));
    }
    const plan = planSignalStudyGroupingV1([...Array(30).fill("pull"), ...Array(5000).fill("brake"), ...Array(300).fill("context")], recipe.rules);
    assert.equal(plan[0]?.groups, 2);
    assert.ok(plan.reduce((sum, part) => sum + part.groups, 0) <= recipe.rules.max_groups);
  }
});

test("dominance includes tension, and a sufficient base requires two genuinely measured motives on each side", () => {
  const { dominant_share, min_per_side } = template.rules.direction_balance!;
  const motives = [[6, 3, 1], [9, 0, 1], [3, 6, 1], [0, 8, 2], [5, 1, 4], [0, 0, 0]].map(([trigger, barrier, tension]) => ({
    dominant_direction: studyDominantDirection({ trigger: trigger!, barrier: barrier!, tension: tension! }, dominant_share) }));
  assert.deepEqual(motives.map(m => m.dominant_direction), ["up", "up", "down", "down", "mixed", "mixed"]);
  const base = { trigger: min_per_side, barrier: min_per_side };
  assert.equal(studyHasBothDirections(base, min_per_side, motives), true);
  assert.equal(studyHasBothDirections({ ...base, trigger: min_per_side - 1 }, min_per_side, []), false);
  assert.throws(() => studyHasBothDirections(base, min_per_side, motives.slice(1)), /study_direction_motives_insufficient/);
});

test("JEV distinguishes the named target in the capped axes pass while old target answers stay separate", () => {
  assert.deepEqual(studySubjects(subject), [
    { key: "s01", kind: "own", name: "One" }, { key: "s02", kind: "competitor", name: "Two" },
    { key: "s03", kind: "competitor", name: "Three" }]);
  const old = compileSignalStudyAxesV1(SIGNAL_STUDY_TB_TEMPLATE_V3_13, subject);
  const now = compileSignalStudyAxesV1(template, subject);
  assert.notEqual(now.target.question_digest, old.target.question_digest);
  assert.deepEqual(now.direction, old.direction);
  assert.deepEqual(now.use, old.use);
  assert.equal(now.target.wire.type, "choice");
  assert.match(String(now.target.wire.criteria.competitor_brand_s02), /Two/);
  assert.match(String(now.target.wire.criteria.competitor_as_product_s03), /Three/);
  assert.deepEqual(studyTarget("competitor_brand_s02", subject), { target: "competitor_brand", subject_key: "s02" });
  assert.deepEqual(studyTarget("competitor_as_product_s03", subject), { target: "competitor_as_product", subject_key: "s03" });
  assert.deepEqual(studyTarget("competitor_brand", subject), { target: "competitor_brand" });
  assert.throws(() => studyTarget("competitor_brand_s04", subject), /unknown_competitor/);
});
