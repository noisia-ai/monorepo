import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import pg from "pg";
import { SIGNAL_WORKSPACE_EMBEDDING_PROFILE_V1 as profile } from "@noisia/query-engine";
import { beginLegacyFixtureV1 } from "./signal-mfp-legacy-workspace.synthetic.fixture";
import { syntheticImportedWorkspaceFixtureV1, embedSyntheticRunV1 } from "./signal-client-workspace-entry.synthetic.fixture";
import { fixtureSha } from "./signal-workspace-topic-projection.fixture";
import { requestSignalWorkspaceCorpusPreparationStoreV1 } from "../signal-workspace-corpus-preparation-management";
import { signalWorkspaceCorpusPreparationJobV1 } from "../../../services/workers/src/workers/signal-workspace-corpus-preparation";
import { quoteSignalWorkspaceEmbeddingsStoreV1, requestSignalWorkspaceEmbeddingsStoreV1 } from "../signal-workspace-embeddings-management";
import { claimSignalWorkspaceEmbeddingRunV1, readSignalWorkspaceEmbeddingBatchV1 } from "../signal-workspace-embeddings";

test("incremental vectors | a sealed cut survives appends but never a withdrawal", {
  skip: process.env.NOISIA_MFP_PG_CI !== "true", timeout: 180_000,
}, async t => {
  const url = new URL(process.env.DATABASE_URL!);
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.pathname, "/noisia_mfp_ci");
  const pool = new pg.Pool({connectionString:url.href});
  const client = await pool.connect();
  try {
    const {transaction:tx} = await beginLegacyFixtureV1(client);
    const { query: q, database } = tx;
    const {access, workspace_id, source_id, actor_user_id, roots} = await syntheticImportedWorkspaceFixtureV1(tx,undefined,{root_count:140});
    async function append() {
      const id = randomUUID(), root = randomUUID(), text = "Synthetic addition " + root;
      await q(`INSERT INTO import_batches(id,workspace_id,data_source_id,source_system,source_file_name,source_file_hash,status,
        record_count,included_count,excluded_count,duplicate_count,imported_by_user_id)
        VALUES($1,$2,$3,'synthetic','fixture.txt',$4,'completed',1,1,0,0,$5)`, [id,workspace_id,source_id,fixtureSha(id),actor_user_id]);
      await q(`INSERT INTO mentions(id,workspace_id,data_source_id,canonical_mention_id,provider_record_id,external_id,source_system,
        source_file_id,text_hash,text_raw,text_clean,text_length,published_at,platform,resolved_platform,language,inclusion_status)
        VALUES($1,$2,$3,$1,$4,$4,'synthetic',$5,$6,$7,$7,$8,now(),'synthetic','synthetic','en','included')`,
        [root,workspace_id,source_id,"external-"+root,id,fixtureSha(text),text,text.length]);
      await q(`INSERT INTO signal_mention_import_memberships(workspace_id,mention_id,import_batch_id,data_source_id,ingestion_disposition)
        VALUES($1,$2,$3,$4,'included') ON CONFLICT(mention_id,import_batch_id) DO NOTHING`, [workspace_id,root,id,source_id]);
    }
    async function request() {
      await q("DROP TABLE IF EXISTS pg_temp.corpus_preparation_snapshot_sources,pg_temp.corpus_preparation_snapshot_roots");
      const prep = await requestSignalWorkspaceCorpusPreparationStoreV1({...access,idempotency_key:randomUUID()});
      const job = (await q("SELECT worker_job_id FROM signal_corpus_preparation_runs WHERE id=$1",[prep.run_id])).rows[0]!;
      await signalWorkspaceCorpusPreparationJobV1({id:job.worker_job_id,data:{run_id:prep.run_id},updateProgress:async()=>{}},{database,page_size:256});
      const quote = await quoteSignalWorkspaceEmbeddingsStoreV1({...access,profile});
      const run = await requestSignalWorkspaceEmbeddingsStoreV1({...access,profile,preparation_run_id:quote.preparation_run_id,
        quote_digest:quote.quote_digest,idempotency_key:randomUUID(),hard_cap_micro_usd:1_000_000,provider_available:true});
      return run.run_id;
    }
    await embedSyntheticRunV1(tx,await request());
    await append();
    const run_id = await request();
    await q("SAVEPOINT before_claim");
    const worker_job_id = (await q("SELECT worker_job_id FROM signal_workspace_embedding_runs WHERE id=$1",[run_id])).rows[0]!.worker_job_id;
    const lease = await claimSignalWorkspaceEmbeddingRunV1({database,run_id,worker_job_id});
    assert.ok(lease);
    const read = () => readSignalWorkspaceEmbeddingBatchV1({database,lease});
    const revision = async () => (await q("SELECT input_revision FROM signal_corpus_preparation_input_state WHERE workspace_id=$1",[workspace_id])).rows[0]!.input_revision;
    await t.test("only missing chunks cross the worker boundary", async () => {
      const page = await read();
      console.log("A15 vectors", {rows:page.items.length,inputs:page.inputs.length});
      assert.equal(page.items.length,1);
      assert.equal(page.inputs.length,1);
      assert.equal(page.done,true);
    });
    await t.test("display metadata does not revoke a text checkpoint",async()=>{
      const before = await revision();
      await q("UPDATE mentions SET language='es',country='ES' WHERE workspace_id=$1",[workspace_id]);
      assert.equal(await revision(),before);
      await read();
    });
    await t.test("a later load leaves the admitted batch executable",async()=>{
      await append();
      await read();
    });
    await t.test("withdrawal still stops the worker",async()=>{
      await q("ROLLBACK TO SAVEPOINT before_claim");
      const again = await claimSignalWorkspaceEmbeddingRunV1({database,run_id,worker_job_id});
      assert.ok(again);
      await q("UPDATE data_sources SET status='inactive' WHERE id=$1",[source_id]);
      await assert.rejects(readSignalWorkspaceEmbeddingBatchV1({database,lease:again}),/workspace_embedding_inputs_changed/);
    });
    await q("ROLLBACK TO SAVEPOINT before_claim");
    await append();
    await embedSyntheticRunV1(tx,run_id);
    const {counts,status} = (await q("SELECT counts,status FROM signal_workspace_embedding_runs WHERE id=$1",[run_id])).rows[0]!;
    assert.equal(status,"completed");
    assert.equal(counts.completed_roots,roots.length+1);
    assert.equal(counts.cache_hits,roots.length);
    assert.equal(counts.embedded_unique_chunks,1);
    const next = await request();
    await embedSyntheticRunV1(tx,next);
    assert.equal((await q("SELECT counts FROM signal_workspace_embedding_runs WHERE id=$1",[next])).rows[0]!.counts.embedded_unique_chunks,1);
  } finally {
    await client.query("ROLLBACK");client.release();await pool.end();
  }
});
