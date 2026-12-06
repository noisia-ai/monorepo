import assert from "node:assert/strict";
import test from "node:test";
import { studyBriefChoiceV1, studyContinueInputSchemaV1, studyCreateInputSchemaV1 } from "./signal-study-api";

const idempotency_key = "00000000-0000-4000-8000-000000000001";
const input = { name: "Sparkling water study", idempotency_key,
  subject: { kind: "category", name: "sparkling water", category: "sparkling water", own_brand: "Brand One", competitors: [], alternatives: [] } };

test("a study is created without a ceiling: the server sets it, and there is no least amount to ask for", () => {
  assert.equal(studyCreateInputSchemaV1.safeParse(input).success, true);
  assert.equal(studyCreateInputSchemaV1.safeParse({ ...input, cap_micro_usd: 1_000_000 }).success, true, "below what used to be the least");
  for (const cap_micro_usd of [0, -1, 0.5, 900_000_000]) assert.equal(studyCreateInputSchemaV1.safeParse({ ...input, cap_micro_usd }).success, false);
  assert.equal(studyCreateInputSchemaV1.safeParse({ ...input, workspace_id: "injected" }).success, false);
});

test("going on with a paused study sends only the action and the key of the click", () => {
  assert.equal(studyContinueInputSchemaV1.safeParse({ action: "continue", idempotency_key }).success, true);
  assert.equal(studyContinueInputSchemaV1.safeParse({ action: "continue" }).success, false);
  assert.equal(studyContinueInputSchemaV1.safeParse({ action: "continue", idempotency_key, cap_micro_usd: 50_000_000 }).success, false, "the ceiling is not the client's to send");
  assert.equal(studyContinueInputSchemaV1.safeParse({ action: "retry", idempotency_key }).success, false);
});

test("a study is offered to start from the approved revision of a brief, or from its latest one when nobody approved it", () => {
  assert.deepEqual(studyBriefChoiceV1({ status: "approved", approved_revision: 2, revision: 3 }), { approved: true, revision: 2 });
  assert.deepEqual(studyBriefChoiceV1({ status: "draft", approved_revision: null, revision: 4 }), { approved: false, revision: 4 },
    "the approval does not hold the study back");
  assert.equal(studyBriefChoiceV1({ status: "archived", approved_revision: 2, revision: 3 }), null);
  assert.equal(studyBriefChoiceV1({ status: "draft", approved_revision: null, revision: 0 }), null, "a brief with nothing written starts nothing");
});

