import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import type { Pool } from "pg";
import { seedConnector } from "./signal-connector.synthetic.fixture";
import { withBrandContextSyntheticRollbackV1 } from "./signal-brand-context.rollback.fixture";
import { dispatchAndBegin } from "./signal-import-finalization.synthetic.fixture";
import { createSignalSentioneCsvIngester } from "../sentione-csv-ingest";
import { scheduleSignalWorkspaceCorpusPreparationV1 } from "../signal-workspace-corpus-preparation";
import {
  connectorObject,
  dueConnectors,
  reserveConnector,
  scheduleConnectors,
  settleConnector,
} from "../signal-connectors";
import type { ConnectorAdapter } from "../signal-connector-contract";
import { setIngestion, readIngestion, ingestionAlert, reviewVocabulary } from "../continuous-ingestion";

test("daily connector grants", { skip: process.env.NOISIA_MFP_PG_CI !== "true" }, async (t) => {
  const { openDatabase } = await import(new URL("../../../scripts/dev-corpus/guard.mjs", import.meta.url).href);
  const physical: Pool = await openDatabase(),
    connection = await physical.connect();
  const saved = Date.now,
    clock = Math.floor(saved() / 60000) * 60000,
    account = randomUUID();
  Date.now = () => clock;
  try {
    await withBrandContextSyntheticRollbackV1({
      client: connection,
      verify: async (db) => {
        assert.equal((await db.query("SELECT id FROM signal_connector_accounts WHERE id=$1", [account])).rowCount, 0);
      },
      run: async ({ database: pool, scoped: db }) => {
        const { workspace, actor, brand, organization, query, source } = await seedConnector(db, account, true);
        const s = { actor, brand, organization };
        const state = () => readIngestion(pool, s);
        const grant = async () =>
          (await db.query("SELECT auto_actor,auto_until FROM signal_connector_connections WHERE query_id=$1", [query]))
            .rows[0];
        const runs = async () =>
          (await db.query("SELECT * FROM signal_connector_runs WHERE query_id=$1 ORDER BY created_at", [query])).rows;
        async function check(name: string, f: () => Promise<void>) {
          await t.test(name, async () => {
            await db.query("BEGIN");
            try {
              await f();
            } finally {
              Date.now = () => clock;
              await db.query("ROLLBACK");
            }
          });
        }
        await check("client cannot enable or inspect, wrong organization fails closed", async () => {
          const client = randomUUID();
          await db.query(
            `INSERT INTO users(id,email,full_name,user_type,primary_role,organization_id,status)
      VALUES($1,$2,'Client','client','client_admin',$3,'active')`,
            [client, client + "@example.test", organization],
          );
          for (const bad of [
            { ...s, actor: client },
            { ...s, organization: randomUUID() },
            { ...s, brand: randomUUID() },
          ]) {
            await assert.rejects(setIngestion(pool, bad, true), /ingestion_forbidden/);
            await assert.rejects(readIngestion(pool, bad), /ingestion_forbidden/);
          }
          assert.equal((await grant()).auto_actor, null);
        });
        await check("no approval, no grant or purchase", async () => {
          const other = await seedConnector(db, randomUUID(), "unreviewed");
          const scope = { actor: other.actor, brand: other.brand, organization: other.organization };
          await setIngestion(pool, scope, true);
          await scheduleConnectors(pool);
          assert.equal((await readIngestion(pool, scope)).status, "waiting");
          assert.equal(
            (await db.query("SELECT auto_actor FROM signal_connector_connections WHERE query_id=$1", [other.query]))
              .rows[0].auto_actor,
            null,
          );
          assert.equal(
            (await db.query("SELECT 1 FROM signal_connector_runs WHERE workspace_id=$1", [other.workspace])).rowCount,
            0,
          );
        });
        await check("expired auto_until never authorizes a purchase, live grants renew", async () => {
          await setIngestion(pool, s, true);
          await db.query(
            "UPDATE signal_connector_connections SET auto_until=now()-interval '1 minute' WHERE query_id=$1",
            [query],
          );
          await scheduleConnectors(pool);
          assert.equal((await runs()).length, 0);
          assert.equal((await state()).status, "expired");
          await setIngestion(pool, s, false);
          await setIngestion(pool, s, true);
          await db.query(
            "UPDATE signal_connector_connections SET auto_until=now()+interval '1 day' WHERE query_id=$1",
            [query],
          );
          await scheduleConnectors(pool);
          assert.ok(+(await grant()).auto_until > clock + 28 * 86400000);
          const job = (await dueConnectors(pool)).find((j) => j.account === account)!;
          await db.query(
            "UPDATE signal_connector_connections SET auto_until=now()-interval '1 minute' WHERE query_id=$1",
            [query],
          );
          assert.equal(await reserveConnector(pool, job, adapters), null);
          assert.equal((await runs())[0].status, "failed");
        });
        await check("three consecutive failed days alert the team once and recovery clears the alert", async () => {
          await setIngestion(pool, s, true);
          for (let i = 3; i >= 1; i--) {
            Date.now = () => clock - i * 86400000;
            await scheduleConnectors(pool);
            const job = (await dueConnectors(pool)).find((j) => j.account === account);
            assert.ok(job);
            const held = await reserveConnector(pool, job, adapters);
            assert.ok(held);
            await settleConnector(pool, held, { error: "rejected" });
            await db.query(
              "UPDATE signal_connector_runs SET commanded_at=now()-$2*interval '1 day' WHERE id=$1 AND status='failed'",
              [job.id, i],
            );
            assert.equal(await ingestionAlert(pool, s), i === 1);
          }
          Date.now = () => clock;
          assert.equal((await state()).status, "failing");
          await db.query(
            "UPDATE signal_connector_runs SET commanded_at=now()-interval '5 days' WHERE query_id=$1 AND commanded_at=now()-interval '3 days'",
            [query],
          );
          assert.equal(await ingestionAlert(pool, s), false);
          await db.query(
            "UPDATE signal_connector_runs SET commanded_at=now()-interval '3 days' WHERE query_id=$1 AND commanded_at=now()-interval '5 days'",
            [query],
          );
          await scheduleConnectors(pool);
          await scheduleConnectors(pool);
          assert.equal(await ingestionAlert(pool, s), true);
          await db.query("UPDATE signal_connector_runs SET status='empty' WHERE query_id=$1 AND status='queued'", [
            query,
          ]);
          assert.equal(await ingestionAlert(pool, s), false);
        });
        await check("turning off invalidates a queued job even after turning on again", async () => {
          await setIngestion(pool, s, true);
          await scheduleConnectors(pool);
          const job = (await dueConnectors(pool)).find((j) => j.account === account)!;
          await setIngestion(pool, s, false);
          await setIngestion(pool, s, true);
          assert.equal(await reserveConnector(pool, job, adapters), null);
          assert.equal((await runs())[0].status, "failed");
          assert.equal(
            (await db.query("SELECT 1 FROM signal_connector_attempts WHERE run_id=$1", [job.id])).rowCount,
            0,
          );
        });
        await check("a post-only adapter can still collect on a brief with comments", async () => {
          await setIngestion(pool, s, true);
          await scheduleConnectors(pool);
          const held = await reserveConnector(
            pool,
            (await dueConnectors(pool)).find((j) => j.account === account)!,
            new Map([[adapter.format, { ...adapter, supports: (i) => !i.filters.comments }]]),
          );
          assert.ok(held);
          assert.deepEqual(held.input.filters, {});
        });
        await check("revoking authority between scheduling and dispatch prevents a send", async () => {
          await setIngestion(pool, s, true);
          await scheduleConnectors(pool);
          await db.query("UPDATE users SET primary_role='analyst' WHERE id=$1", [actor]);
          assert.equal(
            await reserveConnector(pool, (await dueConnectors(pool)).find((j) => j.account === account)!, adapters),
            null,
          );
          assert.equal((await runs())[0].status, "failed");
        });
        await check(
          "insights manager, approved manual query, rolling 48h, canonical batch, engine revision, vocabulary and stop",
          async () => {
            await db.query("UPDATE users SET primary_role='insights_manager' WHERE id=$1", [actor]);
            assert.equal((await state()).enabled, false);
            await setIngestion(pool, s, true);
            await setIngestion(pool, s, true);
            assert.equal((await grant()).auto_actor, actor);
            assert.equal((await state()).status, "daily");
            await scheduleConnectors(pool);
            await scheduleConnectors(pool);
            assert.equal((await runs()).length, 1);
            const held = await reserveConnector(
              pool,
              (await dueConnectors(pool)).find((j) => j.account === account)!,
              adapters,
            );
            assert.ok(held);
            assert.equal(+new Date(held.input.until), clock - 600000);
            assert.equal(+new Date(held.input.until) - Date.parse(held.input.from), 48 * 3600000);
            assert.equal(held.input.publishedUntil, held.input.until);
            assert.deepEqual(held.input.filters.comments, { topPosts: 2, perPost: 7 });
            await settleConnector(pool, held, { page: await held.adapter.fetch(held.input) });
            const batch = (
              await db.query("SELECT id,worker_job_id FROM import_batches WHERE connector_run_id=$1", [held.run.id])
            ).rows[0];
            const revision = async () =>
              Number(
                (
                  await db.query(
                    "SELECT input_revision FROM signal_corpus_preparation_input_state WHERE workspace_id=$1",
                    [workspace],
                  )
                ).rows[0].input_revision,
              );
            const before = await revision();
            await dispatchAndBegin(db, batch.id, batch.worker_job_id);
            const obj = () => connectorObject(pool, batch.id, workspace, source);
            const reader = createSignalSentioneCsvIngester(pool);
            const file = await obj();
            const checked = await reader.inspectSentioneCsvStream({
              stream: file.stream,
              connectorFormat: file.format,
            });
            const { stats, fileHash } = await reader.ingestSentioneCsvStream({
              workspaceId: workspace,
              dataSourceId: source,
              importBatchId: batch.id,
              sourceFileName: "connector.csv",
              sourceTimezone: "UTC",
              connectorFormat: file.format,
              stream: (await obj()).stream,
            });
            await db.query("SELECT * FROM complete_signal_workspace_import_v1($1,$2,$3,$4,$5,$6,$7,$8)", [
              batch.id,
              batch.worker_job_id,
              fileHash,
              stats.record_count,
              stats.included_count,
              stats.excluded_count,
              stats.duplicate_count,
              checked.sizeBytes,
            ]);
            await dueConnectors(pool);
            assert.ok((await revision()) > before);
            await db.query(
              "UPDATE signal_corpus_preparation_input_state SET updated_at=clock_timestamp()-interval '4 seconds' WHERE workspace_id=$1",
              [workspace],
            );
            // The scheduler may see other CI fixtures. Verify this workspace's outbox after both ticks.
            for (let tick = 0; tick < 2; tick++)
              await scheduleSignalWorkspaceCorpusPreparationV1({ database: pool, limit: 32 });
            assert.deepEqual(
              (
                await db.query(
                  "SELECT status,dispatch_status FROM signal_corpus_preparation_runs WHERE workspace_id=$1",
                  [workspace],
                )
              ).rows,
              [{ status: "queued", dispatch_status: "pending" }],
            );
            const live = await state();
            assert.equal(live.last?.status, "accepted");
            assert.deepEqual(live.networks, [{ network: "forum", count: 1 }]);
            assert.doesNotMatch(JSON.stringify(live), /price|usd|money|spent|query_text/i);
            await assert.rejects(
              reviewVocabulary(pool, async () => {
                throw Error("interrupted");
              }),
              /interrupted/,
            );
            const requests: unknown[] = [];
            for (let i = 0; i < 2; i++)
              await reviewVocabulary(pool, async (_db, event) => {
                requests.push(event);
              });
            assert.deepEqual(requests, [{ workspace, batch: batch.id, tool: "fuentes__vocabulario" }]);
            await setIngestion(pool, s, false);
            assert.equal((await grant()).auto_actor, null);
            await db.query("UPDATE signal_connector_runs SET commanded_at=now()-interval '3 days' WHERE query_id=$1", [
              query,
            ]);
            await scheduleConnectors(pool);
            assert.equal((await runs()).length, 1);
            assert.deepEqual(
              (
                await db.query("SELECT enabled FROM signal_ingestion_changes WHERE workspace_id=$1 ORDER BY id", [
                  workspace,
                ])
              ).rows,
              [{ enabled: true }, { enabled: false }],
            );
            assert.deepEqual((await state()).networks, live.networks);
          },
        );
      },
    });
  } finally {
    Date.now = saved;
    connection.release();
    await physical.end();
  }
});
const adapter: ConnectorAdapter = {
  provider: "sentione",
  format: "sentione-listen-v2",
  adapter: "listen-search-v2",
  syntax: "lql-v2",
  parallel: 2,
  maxRows: 50,
  maxBytes: 10000,
  count: false,
  days: 7,
  supports: () => true,
  fetch: async (input) => {
    const row = {
      id: "demo",
      text: "Synthetic connector import with sufficient text",
      published: input.from,
      type: "post",
      platform: "forum",
    };
    return { rows: [row, row], bytes: 1200, delivered: 2, cursor: null };
  },
};
const adapters = new Map([[adapter.format, adapter]]);
