import assert from "node:assert/strict";
import test from "node:test";
import type { Pool } from "pg";
import { surveyTransaction, type SurveyBatch } from "../agent-survey-batches";
import { createProcessingPolicyIdentitiesV1 } from "./signal-processing-policy.fixture";

test("survey checkpoints require a matching live grant and leave no response after withdrawal", {
  skip: process.env.NOISIA_MFP_PG_CI !== "true"
}, async t => {
  const { openDatabase } = await import(new URL("../../../scripts/dev-corpus/guard.mjs", import.meta.url).href);
  const database: Pool = await openDatabase();
  const scoped = await database.connect();
  const flag = process.env.NOISIA_AGENT_TOOLS_ENABLED;
  t.after(() => {
    if (flag === undefined) delete process.env.NOISIA_AGENT_TOOLS_ENABLED;
    else process.env.NOISIA_AGENT_TOOLS_ENABLED = flag;
  });
  try {
    await scoped.query("BEGIN");
    const { first, actors, foreign } = await createProcessingPolicyIdentitiesV1({ database, scoped });
    const scope = { organization: first.organization_id, workspace: first.workspace_id, brand: first.brand_id,
      actor: actors.firstAdmin, batch: "a".repeat(64) };
    const read = (overrides = {}) => surveyTransaction(scoped, { ...scope, ...overrides }, "read", row => ({ result: row }));
    delete process.env.NOISIA_AGENT_TOOLS_ENABLED;
    await assert.rejects(read(), /disabled/u);
    process.env.NOISIA_AGENT_TOOLS_ENABLED = "true";
    const record: SurveyBatch = { state: "staged", fingerprint: "synthetic", pending: [["sample"]], headers: ["Texto"], parts: [] };
    await surveyTransaction(scoped, scope, "write", () => ({ save: record, result: true }));
    assert.deepEqual(await read(), record);
    for (const change of [{ actor: actors.foreignAdmin }, { actor: actors.viewer }, { actor: actors.suspended },
      { brand: foreign.brand_id }, { organization: foreign.organization_id }, { workspace: foreign.workspace_id }]) {
      await assert.rejects(read(change), /denied/u);
    }
    await assert.rejects(surveyTransaction(scoped, scope, "classify", () => ({ result: true })), /denied/u);
    await surveyTransaction(scoped, scope, "write", () => ({ save: { state: "withdrawn" }, result: true }));
    assert.deepEqual(await read(), { state: "withdrawn" });
  } finally {
    await scoped.query("ROLLBACK");
    scoped.release();
    await database.end();
  }
});
