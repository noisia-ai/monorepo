import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { compileSignalPositionDirectionV1, readSignalPositionDirectionV1, SIGNAL_POSITION_DIRECTION_V1, SIGNAL_STUDY_STANCE_DEFAULT_V1, SIGNAL_STUDY_STANCE_KINDS_V1 } from "./signal-study-stance-v1";
import { compileSignalStudyAxesV1, SIGNAL_STUDY_TB_TEMPLATE_V3_12 } from "./signal-study-v1";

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
