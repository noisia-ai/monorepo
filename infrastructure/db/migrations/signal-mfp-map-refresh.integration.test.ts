import assert from "node:assert/strict";
import test from "node:test";
import type { Pool } from "pg";
import { createProcessingPolicyIdentitiesV1 } from "./signal-processing-policy.fixture";

test("map edits queue only client revisions and roll back with the edit", {
  skip: process.env.NOISIA_MFP_PG_CI !== "true"
}, async () => {
  const { openDatabase } = await import(new URL("../../../scripts/dev-corpus/guard.mjs", import.meta.url).href);
  const database: Pool = await openDatabase();
  const scoped = await database.connect();
  try {
    await scoped.query("BEGIN");
    const { first, actors } = await createProcessingPolicyIdentitiesV1({ database, scoped });
    const pending = async () => (await scoped.query(
      "SELECT reason,revision::int FROM signal_map_refresh_queue WHERE workspace_id=$1 AND revision>completed_revision ORDER BY reason",
      [first.workspace_id])).rows;
    const save = (actor: string, revision: number) => scoped.query(
      `INSERT INTO signal_mass_labeling_study_policies(workspace_id,revision,category,lexicon_terms,
       candidate_language,lexicon_provenance,created_by_user_id) VALUES($1,$2,'Outdoor','{}','en','analyst',$3)`,
      [first.workspace_id, revision, actor]);
    await save(actors.internal, 1);
    assert.deepEqual(await pending(), []);
    await save(actors.firstAdmin, 2);
    await scoped.query("SAVEPOINT next_edit");
    await save(actors.firstAdmin, 3);
    await scoped.query(`INSERT INTO signal_defined_interest_selection_operations
      (workspace_id,actor_user_id,idempotency_key,request_digest,term_key,request,result_selection)
      VALUES($1,$2,'test-key-1','sha256:'||repeat('a',64),'shade','{}','{}')`, [first.workspace_id, actors.firstAdmin]);
    await scoped.query("UPDATE signal_map_refresh_queue SET completed_revision=1 WHERE workspace_id=$1 AND reason='category_lexicon'", [first.workspace_id]);
    assert.deepEqual(await pending(), [{ reason: "category_lexicon", revision: 2 }, { reason: "selection", revision: 1 }]);
    await scoped.query("ROLLBACK TO next_edit");
    assert.deepEqual(await pending(), [{ reason: "category_lexicon", revision: 1 }]);
  } finally {
    await scoped.query("ROLLBACK");
    scoped.release();
    await database.end();
  }
});
