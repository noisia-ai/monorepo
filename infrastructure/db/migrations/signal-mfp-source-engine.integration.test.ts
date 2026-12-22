import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import type { Pool } from "pg";
import { SIGNAL_WORKSPACE_EMBEDDING_PROFILE_V1 as profile } from "@noisia/query-engine";
import { withBrandContextSyntheticRollbackV1 } from "./signal-brand-context.rollback.fixture";
import { seedSignalTopicEditorialRenewalSourceV1 } from "./signal-topic-editorial-renewal.synthetic.fixture";
import { fixtureSha } from "./signal-workspace-topic-projection.fixture";
import * as engine from "../signal-workspace-engine";
import { createBrandEngagementV1, approveBrandEngagementBriefV1 } from "../brand-engagements";
import { advanceSourcePlans } from "../source-plans";
import { sourceActor } from "../source-authority";
import { advanceSourceProcessing } from "../source-processing";
import { admitSignalWorkspaceNumericUpdateV1 } from "../signal-workspace-numeric-producer";
import { connectorObject, dueConnectors, reserveConnector, settleConnector } from "../signal-connectors";
import { monidConnector } from "../../../services/workers/src/providers/monid";
import { dispatchAndBegin } from "./signal-import-finalization.synthetic.fixture";
import { createSignalSentioneCsvIngester } from "../sentione-csv-ingest";
import { requestSignalWorkspaceCorpusPreparationStoreV1 } from "../signal-workspace-corpus-preparation-management";
import { signalWorkspaceCorpusPreparationJobV1 } from "../../../services/workers/src/workers/signal-workspace-corpus-preparation";
import {
  quoteSignalWorkspaceEmbeddingsStoreV1,
  requestSignalWorkspaceEmbeddingsStoreV1,
} from "../signal-workspace-embeddings-management";
import { embedSyntheticRunV1 } from "./signal-client-workspace-entry.synthetic.fixture";
import { createMfpSyntheticNumericCheckpointV1 } from "../../../scripts/dev-corpus/incremental-editorial-fixture";

test(
  "the service advances the first Monid batch under the existing native analysis actor",
  {
    skip: process.env.NOISIA_MFP_PG_CI !== "true",
    timeout: 180000,
  },
  async (t) => {
    const { openDatabase } = await import(new URL("../../../scripts/dev-corpus/guard.mjs", import.meta.url).href);
    const pool: Pool = await openDatabase(),
      client = await pool.connect();
    const done = Error("source fixture complete");
    const original = process.env;
    process.env = {
      ...original,
      NOISIA_AGENT_SOURCES_ENABLED: "true",
      NOISIA_CONNECTORS_ENABLED: "true",
      NOISIA_CONNECTOR_TRAFFIC_ENABLED: "true",
      NOISIA_WORKSPACE_NUMERIC_PRODUCER_ENABLED: "true",
      NOISIA_WORKSPACE_INTERPRETATION_ENABLED: "true",
      ANTHROPIC_API_KEY: "synthetic",
    };
    t.after(async () => {
      process.env = original;
      client.release();
      await pool.end();
    });
    await withBrandContextSyntheticRollbackV1({
      client,
      verify: async (db) => assert.equal((await db.query("SELECT FROM organizations")).rowCount, 0),
      run: async ({ database, scoped }) => {
        const query = (sql: string, params?: unknown[]) => scoped.query(sql, params);
        await assert.rejects(
          seedSignalTopicEditorialRenewalSourceV1({
            database,
            scoped,
            query,
            cleanup: async () => {},
            projection: {
              model_configuration: { fixture: true, versions: { python: "source-test" } },
              onCheckpoint: async (f) => {
                const { workspace_id: workspace, actor_user_id: actor } = f.access;
                await engine.persistSignalWorkspaceEngineArtifactV1({
                  database,
                  lease: f.lease,
                  artifact: {
                    artifact_key: "guide-vectors.npy",
                    artifact_type: "engine_output",
                    title: "Synthetic guides",
                    storage_key: "workspace-engine/" + workspace + "/" + f.lease.execution_id + "/guide-vectors.npy",
                    sha256: fixtureSha("guide"),
                    size_bytes: 5,
                    media_type: "application/octet-stream",
                    metadata: { filename: "guide-vectors.npy" },
                  },
                });
                await engine.failSignalWorkspaceEngineV1({
                  database,
                  lease: f.lease,
                  error_code: "workspace_engine_interpretation_daily_authority_expired",
                });
                const brand = (await query("SELECT brand_id FROM signal_workspaces WHERE id=$1", [workspace])).rows[0]
                  .brand_id;
                const categories = async () =>
                  (await query(
                    `SELECT id, canonical_name FROM intelligence_entities
                     WHERE brand_id=$1 AND entity_type='category' AND status='active' ORDER BY id`,
                    [brand],
                  )).rows;
                const parentCategories = await categories();
                const key = randomUUID();
                await query(
                  `INSERT INTO signal_connector_accounts(provider,account_key,credential_fingerprint,active,
      cycle_start,cycle_end,request_limit,delivery_limit,byte_limit,window_limit,parallelism,page_micro_usd,
      tranche_micro_usd,tariff_revision) VALUES('monid',$1,$2,true,now()-interval '1 day',now()+interval '1 day',
       100,10000,1000000000,100,2,1000,100000,1)`,
                  [key, fixtureSha(key).slice(7)],
                );
                const owner = { database, actor_user_id: actor, brand_id: brand, chat: true };
                const engagement = await createBrandEngagementV1({
                  ...owner,
                  kind: "brand_study",
                  title: "Bike",
                  template_key: "brand_study",
                  template_version: 1,
                  answers: { networks: ["tiktok"], keywords: "Bike", history_months: ["m3"] },
                });
                await approveBrandEngagementBriefV1({ ...owner, engagement_id: engagement.id, revision: 1 });
                assert.deepEqual(await categories(), parentCategories, "preserve the existing native analysis context");
                const job = (await dueConnectors(database))[0];
                assert.ok(job, "first capture");
                const adapter = monidConnector(key, {
                  send: async () =>
                    Response.json({
                      runId: "synthetic",
                      cost: { value: "0.00038" },
                      output: {
                        data: [
                          {
                            id: "new",
                            text: "Bike bicicleta de prueba",
                            language: "en",
                            createdAt: Date.now() - 86400000,
                            url: "https://example.test/bike",
                          },
                        ],
                      },
                    }),
                  sleep: async () => {},
                });
                const held = await reserveConnector(database, job, new Map([[adapter.format, adapter]]));
                assert.ok(held);
                await settleConnector(database, held, { page: await adapter.fetch(held.input) });
                await advanceSourcePlans(database);
                const batch = (
                  await query("SELECT id,data_source_id,worker_job_id FROM import_batches WHERE connector_run_id=$1", [
                    job.id,
                  ])
                ).rows[0];
                assert.ok(batch, "sealed batch");
                await dispatchAndBegin(scoped, batch.id, batch.worker_job_id);
                const reader = createSignalSentioneCsvIngester(database);
                const stored = await connectorObject(database, batch.id, workspace, batch.data_source_id);
                const inspection = await reader.inspectSentioneCsvStream({
                  connectorFormat: stored.format,
                  stream: stored.stream,
                });
                const imported = await reader.ingestSentioneCsvStream({
                  workspaceId: workspace,
                  dataSourceId: batch.data_source_id,
                  importBatchId: batch.id,
                  sourceFileName: "monid-v1",
                  sourceTimezone: "UTC",
                  connectorFormat: stored.format,
                  stream: (await connectorObject(database, batch.id, workspace, batch.data_source_id)).stream,
                });
                assert.equal(imported.stats.included_count, 1);
                await query("SELECT * FROM complete_signal_workspace_import_v1($1,$2,$3,1,1,0,0,$4)", [
                  batch.id,
                  batch.worker_job_id,
                  imported.fileHash,
                  inspection.sizeBytes,
                ]);
                await dueConnectors(database);
                // The outer rollback transaction keeps ON COMMIT DROP tables from the parent.
                await query(
                  "DROP TABLE pg_temp.corpus_preparation_snapshot_sources,pg_temp.corpus_preparation_snapshot_roots",
                );
                const prep = await requestSignalWorkspaceCorpusPreparationStoreV1({
                  ...f.access,
                  idempotency_key: randomUUID(),
                });
                const prepJob = (
                  await query("SELECT worker_job_id FROM signal_corpus_preparation_runs WHERE id=$1", [prep.run_id])
                ).rows[0]!.worker_job_id;
                await signalWorkspaceCorpusPreparationJobV1(
                  { id: prepJob, data: { run_id: prep.run_id }, updateProgress: async () => {} },
                  { database, page_size: 3 },
                );
                const quoted = await quoteSignalWorkspaceEmbeddingsStoreV1({ ...f.access, profile });
                const embedded = await requestSignalWorkspaceEmbeddingsStoreV1({
                  ...f.access,
                  profile,
                  preparation_run_id: quoted.preparation_run_id,
                  quote_digest: quoted.quote_digest,
                  idempotency_key: randomUUID(),
                  hard_cap_micro_usd: 1_000_000,
                  provider_available: true,
                });
                await embedSyntheticRunV1({ database, query }, embedded.run_id);
                const revision = held.run.source_revision_id!;
                let id = "";
                await advanceSourceProcessing(database, workspace, sourceActor, revision, async (args) => {
                  const receipt = await admitSignalWorkspaceNumericUpdateV1(args);
                  assert.equal(receipt.admitted, true, JSON.stringify(receipt));
                  id = receipt.execution_id!;
                  return receipt;
                });
                assert.ok(id);
                const lease = await engine.claimSignalWorkspaceEngineV1({
                  database,
                  execution_id: id,
                  worker_job_id: "workspace-engine-" + id + "-1",
                });
                assert.ok(lease);
                assert.equal(
                  (await query("SELECT actor_user_id FROM signal_topic_catalog_executions WHERE id=$1", [id])).rows[0]
                    .actor_user_id,
                  actor,
                );
                const numeric = await createMfpSyntheticNumericCheckpointV1({ database, lease });
                assert.equal(numeric.roots.length, 4);
                const projection = await import("../signal-workspace-incremental-projection");
                await projection.scheduleSignalWorkspaceIncrementalProjectionsV1({ database });
                const dispatch = (
                  await query(
                    "UPDATE signal_topic_classification_outbox SET status='dispatched',dispatched_at=clock_timestamp() WHERE execution_id=$1 AND dispatch_kind='incremental_projection' RETURNING worker_job_id",
                    [id],
                  )
                ).rows[0]!;
                const target = { ...f.access, execution_id: id, worker_job_id: String(dispatch.worker_job_id) };
                const derivation = await projection.readSignalWorkspaceIncrementalProjectionDerivationV1(target);
                await projection.persistSignalWorkspaceIncrementalProjectionUnitsPageV1({
                  ...target,
                  derivation_digest: derivation.derivation_digest,
                  units: numeric.components.flatMap((component) =>
                    component.units.map((unit) => ({ ...unit, component_key: component.component_key })),
                  ),
                });
                // Restore the transaction default after the import fixture checks its deferred triggers.
                await query("SET CONSTRAINTS trg_workspace_incremental_editorial_preparation_complete DEFERRED");
                await advanceSourceProcessing(database, workspace, sourceActor, revision);
                const { loadSignalWorkspaceIncrementalEditorialPreparationV1 } = await import(
                  "../signal-workspace-incremental-editorial-preparation"
                );
                const view = await loadSignalWorkspaceIncrementalEditorialPreparationV1({
                  ...f.access,
                  numeric_execution_id: id,
                });
                assert.ok(view?.is_current);
                assert.ok(view.preparation, "the service starts editorial preparation with the numeric actor");
                await query("SET CONSTRAINTS trg_workspace_incremental_editorial_preparation_complete IMMEDIATE");
                throw done;
              },
            },
          }),
          (error) => {
            if (error !== done) throw error;
            return true;
          },
        );
      },
    });
  },
);
