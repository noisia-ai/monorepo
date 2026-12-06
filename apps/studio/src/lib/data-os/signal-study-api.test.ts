import assert from "node:assert/strict";
import test from "node:test";
import { studyContinueInputSchemaV1, studyCreateInputSchemaV1 } from "./signal-study-api";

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
