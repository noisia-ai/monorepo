import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import type { Pool } from "pg";
import { createProcessingPolicyIdentitiesV1 } from "./signal-processing-policy.fixture";
import * as reads from "../studio-brand-context";

test("reconciliation follows an active grant, while proposals require the team's approved brand context", {
  skip: process.env.NOISIA_MFP_PG_CI !== "true"
}, async () => {
  const { openDatabase } = await import(new URL("../../../scripts/dev-corpus/guard.mjs", import.meta.url).href);
  const database: Pool = await openDatabase();
  const db = await database.connect();
  try {
    await db.query("BEGIN");
    // CI puts public before pg_temp. Resolve the synthetic relations only in this transaction.
    await db.query("SET LOCAL search_path = pg_temp, public, extensions");
    const { first, second, foreign, actors } = await createProcessingPolicyIdentitiesV1({ database, scoped: db });
    for (const table of ["signal_semantic_context_generations", "brand_engagements",
      "signal_mass_labeling_topics", "signal_listening_configurations"]) {
      await db.query(`CREATE TEMP TABLE ${table} ON COMMIT DROP AS TABLE public.${table} WITH NO DATA`);
    }
    const workspaceId = first.workspace_id, brandId = first.brand_id;
    const scope = { brand_id: brandId, engagement_id: randomUUID(), actor_user_id: actors.internal };
    await db.query("UPDATE brands SET industry_sub='Synthetic, other', display_name='Example' WHERE id=$1", [brandId]);
    await db.query("INSERT INTO brand_engagements(id,brand_id) VALUES ($1,$2)", [scope.engagement_id,brandId]);
    const latest = randomUUID();
    await db.query(`INSERT INTO signal_semantic_context_generations(id,workspace_id,generation_version)
      VALUES ($1,$2,2),(gen_random_uuid(),$2,1)`, [latest,workspaceId]);
    await db.query(`INSERT INTO signal_mass_labeling_topics(workspace_id,topic_key) VALUES ($1,'one'),($1,'two')`, [workspaceId]);
    await db.query(`INSERT INTO signal_listening_configurations(workspace_id,revision,configuration)
      VALUES ($1,2,'{"questions":[{"key":"b"},{"key":"a"}]}'),($1,1,'{"questions":[]}')`, [workspaceId]);
    for (const id of [actors.firstAdmin,actors.internal,actors.secondAdmin,actors.foreignAdmin,actors.suspended,actors.noGrant]) {
      const actor = { id }, allowed = id === actors.firstAdmin || id === actors.internal;
      assert.deepEqual((await reads.readMutationWorkspaces(db,{ actor,brandId })).rows,
        allowed ? [{ workspace_id: workspaceId }] : []);
      assert.deepEqual((await reads.readContextHead(db,{ actor,workspaceId })).rows,
        allowed ? [{ generation_id: latest }] : []);
    }
    for (const candidate of [scope, { ...scope, actor_user_id: actors.firstAdmin }, { ...scope, brand_id: second.brand_id },
      { ...scope, brand_id: foreign.brand_id }, { ...scope, engagement_id: randomUUID() }]) {
      const allowed = candidate === scope;
      assert.deepEqual((await reads.readProposalHint(db,candidate)).rows, allowed ? [{ hint: "Synthetic" }] : []);
      assert.deepEqual((await reads.readProposalName(db,candidate)).rows, allowed ? [{ name: "Example" }] : []);
      assert.deepEqual((await reads.readProposalWorkspace(db,candidate)).rows, allowed ? [{ id: workspaceId }] : []);
      assert.deepEqual((await reads.readProposalTopics(db,candidate,workspaceId,["one"])).rows, allowed ? [{ topic_key: "one" }] : []);
      assert.deepEqual((await reads.readProposalQuestions(db,candidate,workspaceId)).rows, allowed ? [{ key: "b" },{ key: "a" }] : []);
    }
    assert.equal((await reads.readProposalQuestions(db,scope,foreign.workspace_id)).rowCount, 0);
  } finally {
    await db.query("ROLLBACK");
    db.release();
    await database.end();
  }
});
