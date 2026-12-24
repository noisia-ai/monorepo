import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import type { Pool } from "pg";
import { createProcessingPolicyIdentitiesV1 } from "./signal-processing-policy.fixture";
import * as reads from "../studio-interests";
import { readOperatorIds, readOperatorSummaries, readOperatorDetail } from "../studio-mention-operator";

test("operator detail, interest progress and semantic control keep the same authorized roots and actor", {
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
    for (const table of ["mentions", "signal_topic_consolidation_snapshots",
      "signal_topic_catalog_executions", "taxonomy_terms", "signal_semantic_resolution_runs",
      "signal_semantic_resolution_child_batches", "record_feature_values"]) {
      await db.query(`CREATE TEMP TABLE ${table} ON COMMIT DROP AS TABLE public.${table} WITH NO DATA`);
    }
    const w = first.workspace_id, root = randomUUID(), alias = randomUUID(), run = randomUUID();
    const digest = "sha256:" + "a".repeat(64);
    await db.query("ALTER TABLE taxonomy_terms ADD PRIMARY KEY(id)");
    await db.query("INSERT INTO mentions(id,canonical_mention_id,workspace_id,inclusion_status) VALUES ($1,$1,$3,'included'),($2,$1,$3,'included')",
      [root,alias,w]);
    await db.query(`INSERT INTO record_feature_values(subject_type,subject_id,organization_id,brand_id,feature_key)
      VALUES ('mention',$1,$2,$3,'private')`, [root,foreign.organization_id,foreign.brand_id]);
    await db.query("INSERT INTO signal_topic_consolidation_snapshots(id,workspace_id,snapshot_digest) VALUES ($1,$2,$3)", [run,w,digest]);
    const topic = { taxonomy_term_id: root, definition: { definition_digest: digest, definition_revision: 1 } };
    await db.query(`INSERT INTO taxonomy_terms(id,term_key,status,metadata) VALUES ($1,'demo','active',$2::jsonb)`,
      [root,JSON.stringify({ topic: topic.definition })]);
    await db.query("INSERT INTO signal_topic_catalog_executions(generation_id,workspace_id,status) VALUES ($1,$2,'completed')", [run,w]);
    // The assignment function takes the migrated composite type and the status function
    // pins search_path to public. Seed these two historical rows only on disposable CI.
    await db.query("SET LOCAL session_replication_role = replica");
    await db.query(`INSERT INTO public.signal_classification_generations(
        id,workspace_id,taxonomy_profile_id,generation_key,generation_version,status,
        input_population_digest,identity_catalog_digest,denominator,operation_id,created_by_user_id,
        definition_digest,finalized_digest,finalized_at,input_contract,preparation_run_id,embedding_run_id,
        input_revision,input_snapshot,input_digest)
      VALUES ($1,$2,gen_random_uuid(),'synthetic-interest',1,'ready',$4,$4,1,gen_random_uuid(),$5,
        $4,$4,now(),'workspace-topic-classification-v1',gen_random_uuid(),gen_random_uuid(),1,$3::jsonb,$4)`,
    [run,w,JSON.stringify({ interest_term_key: "demo", topics: [topic] }),digest,actors.internal]);
    await db.query(`INSERT INTO public.signal_interest_decision_owners_v1(workspace_id,organization_id,actor_user_id,
      generation_id,source_execution_id,taxonomy_term_id,term_key,definition_digest,source_input_digest,
      source_input_revision,source_context_digest,processing_admission_id,hard_cap_micro_usd,expected_roots)
      VALUES ($1,$2,$3,$4,gen_random_uuid(),$5,'demo',$6,$6,1,$6,gen_random_uuid(),1,1)`,
    [w,first.organization_id,actors.internal,run,root,digest]);
    await db.query("SET LOCAL session_replication_role = origin");
    await db.query("INSERT INTO signal_semantic_resolution_runs(id,workspace_id,status) VALUES ($1,$2,'completed')", [run,w]);
    await db.query(`INSERT INTO signal_semantic_resolution_child_batches(id,workspace_id,run_id,ordinal,resume_idempotency_key)
      VALUES ($1,$2,$3,1,$4)`, [randomUUID(),w,run,digest]);
    const filters = { inclusion_status: "included" as const, resolution_state: null, review_status: null,
      eligibility_status: null, minimum_quality_score: null, quality_flag: null, latest_governance_action: null,
      provenance_source_id: null };
    for (const workspaceId of [w,second.workspace_id,foreign.workspace_id]) {
      const own = workspaceId === w;
      const scope = { workspace_id: workspaceId, actor_user_id: actors.internal, term_key: "demo" };
      const control = { workspaceId, runId: run, actorUserId: actors.internal, childOrdinal: 1 };
      assert.deepEqual((await readOperatorIds(db, { workspaceId, filters })).rows.map(r => r.mention_id), own ? [root] : []);
      const summaries = await readOperatorSummaries(db, { workspaceId, mentionIds: [root,alias] });
      assert.deepEqual(summaries.rows.map(r => r.mention_id), own ? [root] : []);
      const detail = await readOperatorDetail(db, { workspaceId, mentionId: alias });
      assert.deepEqual(detail.rows.map(r => r.canonical_mention_id), own ? [root] : []);
      assert.ok(!JSON.stringify(detail.rows).includes("private"));
      assert.deepEqual((await reads.readSelectionDigest(db, workspaceId, run)).rows.map(r => r.snapshot_digest), own ? [digest] : []);
      const candidate = await reads.readInterestCandidate(db,scope,run,"demo");
      assert.deepEqual(candidate.rows.map(r => r.taxonomy_term_id), own ? [root] : []);
      for (const status of [reads.readInterestStatusV1, reads.readInterestStatusV2]) {
        assert.deepEqual((await status(db,scope)).rows.map(r => r.result.status), own ? ["open"] : []);
        assert.equal((await status(db,{ ...scope, actor_user_id: actors.foreignAdmin })).rowCount, 0);
      }
      assert.deepEqual((await reads.readLatestResolution(db,workspaceId)).rows.map(r => r.run_id), own ? [run] : []);
      assert.deepEqual((await reads.resumeResolution(db,control,digest)).rows, own ? [{ replayed: true }] : []);
      if (own) assert.deepEqual((await reads.cancelResolution(db,control,digest)).rows, [{ status: "completed" }]);
      else {
        await db.query("SAVEPOINT denied");
        await assert.rejects(reads.cancelResolution(db,control,digest), { code: "P0002" });
        await db.query("ROLLBACK TO SAVEPOINT denied");
      }
    }
  } finally {
    await db.query("ROLLBACK");
    db.release();
    await database.end();
  }
});
