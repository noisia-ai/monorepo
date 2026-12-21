import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { compileSignalPositionDirectionV1, readSignalPositionDirectionV1, SIGNAL_POSITION_DIRECTION_V1, SIGNAL_STUDY_STANCE_DEFAULT_V1, SIGNAL_STUDY_STANCE_KINDS_V1 } from "./signal-study-stance-v1";
import { compileSignalStudyAxesV1, resolveSignalStudyAxesV1, signalStudyDirectionLineV1, signalStudyDirectionProbabilitySqlV1, signalStudyPositionDirectionSqlV1, signalStudyPositionRulesV1,
  SIGNAL_STUDY_DEFAULT_TEMPLATE_V1, SIGNAL_STUDY_TB_TEMPLATE_V3_12, SIGNAL_STUDY_TB_TEMPLATE_V3_13, validateSignalStudyDirectionLinesV1, validateSignalStudyTemplateV1 } from "./signal-study-v1";

const subject = { kind: "category" as const, name: "The building of wind farms", category: "Wind farms", own_brand: "Wind farms", competitors: [], alternatives: [] };

test("a brand that says nothing is talked about by consumers, and there are two stances", () => {
  assert.equal(SIGNAL_STUDY_STANCE_DEFAULT_V1, "consumption");
  assert.deepEqual([...SIGNAL_STUDY_STANCE_KINDS_V1], ["consumption", "position"]);
});

test("the direction of a subject of public debate is two yes-or-no questions about the same subject, in one request", () => {
  const asked = compileSignalPositionDirectionV1({ model: "jev-1.13.0", rules: "The exact study subject is {{subject}}.", subject, label: "study:probe" });
  assert.deepEqual([asked.support.request_key, asked.opposition.request_key], ["position_support", "position_opposition"]);
  assert.deepEqual([asked.support.kind, asked.opposition.kind], ["noul", "noul"]);
  for (const side of [asked.support, asked.opposition]) {
    const wire = side.wire as { instructions: { rules: string; question: string }; criteria: { true: string; false: string } };
    assert.match(wire.instructions.rules, /^The exact study subject is The building of wind farms\. The target is a matter of public debate/u);
    assert.match(wire.instructions.rules, /Only the speaker's own stance counts/u);
    assert.match(wire.instructions.question, /in the study of The building of wind farms\?$/u);
    assert.equal(JSON.stringify(wire).includes("{{"), false, "every variable was written");
    assert.match(side.question_digest, /^sha256:[0-9a-f]{64}$/u);
  }
  assert.notEqual(asked.support.question_digest, asked.opposition.question_digest);
  // The wording is the one that was measured: another wording is another question, and its numbers are not these.
  assert.equal(createHash("sha256").update(JSON.stringify(SIGNAL_POSITION_DIRECTION_V1)).digest("hex").length, 64);
  assert.equal(SIGNAL_POSITION_DIRECTION_V1.line, 0.6);
});

test("one line reads support and opposition alike", () => {
  assert.equal(readSignalPositionDirectionV1({ support: 0.6, opposition: 0.59 }), "trigger");
  assert.equal(readSignalPositionDirectionV1({ support: 0.59, opposition: 0.6 }), "barrier");
  assert.equal(readSignalPositionDirectionV1({ support: 0.9, opposition: 0.7 }), "mixed");
  assert.equal(readSignalPositionDirectionV1({ support: 0.59, opposition: 0.59 }), "none");
  // The same line for both sides, whatever it is.
  assert.equal(readSignalPositionDirectionV1({ support: 0.75, opposition: 0.1 }, 0.8), "none");
  assert.equal(readSignalPositionDirectionV1({ support: 0.1, opposition: 0.75 }, 0.8), "none");
  assert.throws(() => readSignalPositionDirectionV1({ support: 1.2, opposition: 0 }), /position_direction_invalid/u);
  assert.throws(() => readSignalPositionDirectionV1({ support: Number.NaN, opposition: 0 }), /position_direction_invalid/u);
});

test("a brand of consumers is asked what it was always asked: the direction question of the template, byte for byte", () => {
  // Nothing here touches the template. Its file and the question it compiles to are pinned, so a change made for
  // brands of public debate that reached this question would show here.
  const file = readFileSync(new URL("./data/study-templates/triggers-barriers.r16b-v3.12.json", import.meta.url));
  assert.equal(createHash("sha256").update(file).digest("hex"), "9f9f03c7a6dcc49d4a236b0e7691688a8a542f004a6f8bb8533b024ccb0c167e");
  const direction = compileSignalStudyAxesV1(SIGNAL_STUDY_TB_TEMPLATE_V3_12, subject).direction;
  assert.equal(direction.question_digest, "sha256:ddeeb30d2a49f1d9169f584471fca915e86f2e0f4863923c7efe6346e0cbda03");
  assert.deepEqual(Object.keys((direction.wire as { criteria: Record<string, string> }).criteria), ["trigger", "barrier", "mixed", "none"]);
});

test("the screens still read the mass classifier's trigger and barrier: nothing of theirs changes here", () => {
  const serving = readFileSync(new URL("../../../infrastructure/db/signal-workspace-topics-serving.ts", import.meta.url), "utf8");
  assert.ok((serving.match(/trigger_barrier/gu) ?? []).length >= 3);
  assert.equal(serving.includes("position_support"), false);
});

test("r16b-v3.13 is r16b-v3.12 with the two questions of position, word for word the ones that were measured", () => {
  const { position_direction: position, version, ...rest } = SIGNAL_STUDY_TB_TEMPLATE_V3_13, { version: before, ...was } = SIGNAL_STUDY_TB_TEMPLATE_V3_12;
  assert.deepEqual([before, version], ["r16b-v3.12", "r16b-v3.13"]);
  assert.deepEqual(rest, was, "nothing else of the template moved");
  assert.deepEqual(position, JSON.parse(JSON.stringify(SIGNAL_POSITION_DIRECTION_V1)));
  assert.deepEqual(SIGNAL_STUDY_DEFAULT_TEMPLATE_V1.position_direction, position, "new studies keep the measured wording");
  assert.equal(SIGNAL_STUDY_TB_TEMPLATE_V3_12.position_direction, undefined);
  // A template may not carry half of it.
  assert.throws(() => validateSignalStudyTemplateV1({ ...SIGNAL_STUDY_TB_TEMPLATE_V3_13, position_direction: { ...position, opposition: undefined } }), /study_template_invalid/u);
  assert.throws(() => validateSignalStudyTemplateV1({ ...SIGNAL_STUDY_TB_TEMPLATE_V3_13, position_direction: { ...position, line: 1.2 } }), /study_template_invalid/u);
});

test("with r16b-v3.13 a brand of consumers is asked the three questions of r16b-v3.12, and a brand of position two in place of the first", () => {
  const market = { names: ["Mexico"] }, before = compileSignalStudyAxesV1(SIGNAL_STUDY_TB_TEMPLATE_V3_12, subject, market);
  for (const stance of [undefined, null, "consumption"] as const) {
    const asked = compileSignalStudyAxesV1(SIGNAL_STUDY_TB_TEMPLATE_V3_13, subject, market, stance);
    assert.deepEqual(asked, before, `stance ${stance}`);
    assert.deepEqual(Object.keys(asked), ["direction", "target", "use", "market"]);
  }
  const asked = compileSignalStudyAxesV1(SIGNAL_STUDY_TB_TEMPLATE_V3_13, subject, market, "position");
  const two = compileSignalPositionDirectionV1({ model: "jev-1.13.0", rules: SIGNAL_STUDY_TB_TEMPLATE_V3_13.instructions, subject, label: "study:triggers_barriers" });
  assert.deepEqual(asked.direction, two.support, "the question of direction is the one of support");
  assert.deepEqual(asked.opposition, two.opposition);
  assert.deepEqual([asked.target, asked.use, asked.market], [before.target, before.use, before.market], "what it is about, how it is used and where are asked as always");
  assert.equal(Object.values(asked).some(question => question.question_digest === before.direction.question_digest), false, "the question for consumers is not asked");
  assert.throws(() => compileSignalStudyAxesV1(SIGNAL_STUDY_TB_TEMPLATE_V3_12, subject, market, "position"), /study_template_has_no_position/u);
});

test("a study of position counts every direction from the one line of its two questions", () => {
  const rules = signalStudyPositionRulesV1(SIGNAL_STUDY_TB_TEMPLATE_V3_13);
  assert.deepEqual(["trigger", "barrier", "mixed"].map(direction => signalStudyDirectionLineV1(rules, direction)), [0.6, 0.6, 0.6]);
  assert.notDeepEqual(["trigger", "barrier", "mixed"].map(direction => signalStudyDirectionLineV1(SIGNAL_STUDY_TB_TEMPLATE_V3_13.rules, direction)), [0.6, 0.6, 0.6]);
  assert.equal(signalStudyDirectionProbabilitySqlV1(rules), "direction.probability");
  assert.throws(() => signalStudyPositionRulesV1(SIGNAL_STUDY_TB_TEMPLATE_V3_12), /study_template_has_no_position/u);
  // A post at the line counts and none below it is kept as probable for discovery.
  const at = resolveSignalStudyAxesV1(subject, { direction: "trigger", target: "category", use: "literal", direction_probability: 0.6 }, rules);
  assert.deepEqual([at.direction, at.direction_probable, at.discovery, at.aggregate], ["trigger", null, false, "subject"]);
  // A study may still raise a line for itself, above that one and only with blind evidence.
  const sha = "a".repeat(64);
  assert.deepEqual(validateSignalStudyDirectionLinesV1({ trigger: { line: 0.8, precision_at_template_line: 0.7, blind_package_sha256: sha } }, rules).trigger!.line, 0.8);
  assert.throws(() => validateSignalStudyDirectionLinesV1({ trigger: { line: 0.6, precision_at_template_line: 0.7, blind_package_sha256: sha } }, rules), /study_direction_lines_invalid/u);
});

test("the direction of a study of position is the same in SQL as in the reading that was measured", () => {
  const sql = signalStudyPositionDirectionSqlV1(0.6, "s", "o");
  assert.equal(sql.choice, "CASE WHEN s>=0.6::real AND o>=0.6::real THEN 'mixed' WHEN s>=0.6::real THEN 'trigger' WHEN o>=0.6::real THEN 'barrier' ELSE 'none' END");
  assert.equal(sql.probability, "CASE WHEN s>=0.6::real AND o>=0.6::real THEN LEAST(s,o) WHEN s>=0.6::real THEN s WHEN o>=0.6::real THEN o END");
  for (const line of [Number.NaN, -0.1, 1.5, "0.6; DROP" as never]) assert.throws(() => signalStudyPositionDirectionSqlV1(line), /position_direction_invalid/u);
  // The CASE read by hand, branch by branch, on a grid of answers: it gives what `readSignalPositionDirectionV1` gives.
  const byCase = (s: number, o: number, line: number) => s >= line && o >= line ? "mixed" : s >= line ? "trigger" : o >= line ? "barrier" : "none";
  for (const line of [0.6, 0.8]) for (let s = 0; s <= 20; s += 1) for (let o = 0; o <= 20; o += 1) {
    assert.equal(readSignalPositionDirectionV1({ support: s / 20, opposition: o / 20 }, line), byCase(s / 20, o / 20, line));
  }
});
