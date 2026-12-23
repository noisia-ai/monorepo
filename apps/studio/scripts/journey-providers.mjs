import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import test from "node:test";
import pg from "pg";
import { seed } from "../../../infrastructure/db/migrations/signal-import-finalization.synthetic.fixture.ts";
import { withBrandContextSyntheticRollbackV1 } from "../../../infrastructure/db/migrations/signal-brand-context.rollback.fixture.ts";
import { approveBrandEngagementBriefV1 } from "../../../infrastructure/db/brand-engagements.ts";
import { monidConnector } from "../../../services/workers/src/providers/monid.ts";
import {
  scheduleConnectors,
  dueConnectors,
  reserveConnector,
} from "../../../infrastructure/db/signal-connectors.ts";
import { setIngestion, refreshIngestion } from "../../../infrastructure/db/continuous-ingestion.ts";
import {
  prepareWorkspaceManualImportV1,
  loadWorkspaceManualImportSetupV1,
} from "../src/lib/data-os/workspace-manual-import-setup.ts";
import { reconcileSignalAcquisitionPlanDraftV1 } from "../src/lib/data-os/signal-acquisition-plan.ts";
import { WORKSPACE_MANUAL_IMPORT_SETUP_VERSION } from "../src/lib/data-os/workspace-manual-import-contract.ts";

const url = new URL(process.env.DATABASE_URL);
assert.equal(url.hostname, "127.0.0.1");
assert.equal(url.pathname, "/journey_ci");
for (const flag of [
  "NOISIA_AGENT_SOURCES_ENABLED",
  "NOISIA_CONNECTORS_ENABLED",
  "NOISIA_CONNECTOR_TRAFFIC_ENABLED",
])
  process.env[flag] = "true";
for (const first of ["Monid", "SentiOne", "Old draft", "Initial draft", "Monid before category", "Daily reservation"])
  test(first + " first keeps the approved network connections and daily grants", async () => {
    const concurrent = first === "Daily reservation";
    const pool = new pg.Pool({
      connectionString: concurrent ? new URL("/providers_ci", url).href : url.href,
      options: "-c search_path=public,extensions",
    });
    const client = await pool.connect();
    const account = randomUUID();
    try {
      const fixture = concurrent
        ? ({ run }) => run({ scoped: client, database: pool })
        : withBrandContextSyntheticRollbackV1;
      await fixture({
        client,
        verify: async (db) => {
          assert.equal(
            (await db.query("SELECT FROM signal_connector_accounts WHERE id=$1", [account])).rowCount,
            0,
          );
        },
        run: async ({ scoped: db, database }) => {
          const scope = await seed(db);
          const { workspace, organization, brand, actor } = scope;
          const context = {
            queryable: db,
            workspace: {
              id: workspace,
              organizationId: organization,
              status: "active",
              subject: { type: "brand", id: brand },
              timezone: "UTC",
            },
            actor: { id: actor, userType: "noisia_internal", organizationId: organization },
            access: "manual-import",
          };
          if (!concurrent && first !== "Monid before category")
            await db.query("UPDATE brands SET industry='Retail' WHERE id=$1", [brand]);
          await db.query(
            `INSERT INTO brand_os_profiles(organization_id,brand_id,name,status,version,metadata)
        VALUES($1,$2,'Synthetic','active',1,jsonb_build_object('snapshot_hash','sha256:'||repeat('0',64)))`,
            [organization, brand],
          );
          await db.query(
            `INSERT INTO signal_connector_accounts(id,provider,account_key,credential_fingerprint,active,
        cycle_start,cycle_end,request_limit,delivery_limit,byte_limit,window_limit,parallelism,page_micro_usd,tranche_micro_usd,tariff_revision)
        VALUES($1,'monid',$2,$3,true,now()-interval '1 day',now()+interval '30 days',100,10000,1000000000,100,2,1000,100000,1)`,
            [account, randomUUID(), createHash("sha256").update(account).digest("hex")],
          );
          const engagement = randomUUID();
          await db.query(
            `INSERT INTO brand_engagements(id,brand_id,kind,title,created_by_user_id)
        VALUES($1,$2,'brand_study','Synthetic engagement',$3)`,
            [engagement, brand, actor],
          );
          const networks = ["facebook", "instagram", "tiktok", "x"];
          await db.query(
            `INSERT INTO brand_engagement_brief_revisions(engagement_id,revision,template_key,template_version,
        answers,content_digest,provenance,created_by_user_id) VALUES($1,1,'synthetic',1,$2,'sha256:'||repeat('1',64),'human',$3)`,
            [engagement, { networks, keywords: "Nube" }, actor],
          );
          const manual = (queryable = db) =>
            prepareWorkspaceManualImportV1({
              ...context,
              queryable,
              idempotencyKey: randomUUID(),
              input: {
                contract_version: WORKSPACE_MANUAL_IMPORT_SETUP_VERSION,
                provider: "sentione",
                source_name: "SentiOne exports",
                category_name: "Retail",
                rights: { storage_and_analysis: true, external_ai_processing: false, retention_until: null },
              },
            });
          if (first === "SentiOne" || first === "Old draft") await manual();
          if (first === "Old draft" || first === "Initial draft") {
            const result = await reconcileSignalAcquisitionPlanDraftV1({
              ...context, idempotencyKey: randomUUID(),
              expectedCurrentVersion: first === "Old draft" ? 1 : null, expectedBrandOsRevision: null,
            });
            assert.ok(result.draft_plan && result.slots.length);
          }
          await approveBrandEngagementBriefV1({
            database,
            actor_user_id: actor,
            brand_id: brand,
            engagement_id: engagement,
            revision: 1,
            chat: true,
          });
          if (first === "Old draft" || first === "Initial draft") {
            const plans = await db.query("SELECT status FROM signal_acquisition_plans WHERE workspace_id=$1 ORDER BY plan_version", [workspace]);
            assert.deepEqual(plans.rows.map(p => p.status), first === "Old draft"
              ? ["retired", "discarded", "current"] : ["discarded", "current"]);
          }
          await setIngestion(database, scope, true);
          const connections = async () =>
            (
              await db.query(
                `SELECT p.id plan,c.id,c.project_ref network,c.daily_grant FROM signal_acquisition_plans p
        JOIN signal_acquisition_query_versions q ON q.plan_id=p.id AND q.status='current'
        JOIN signal_connector_connections c ON c.query_id=q.id AND c.active AND c.coverage_verified
        WHERE p.workspace_id=$1 AND p.status='current' ORDER BY 3`,
                [workspace],
              )
            ).rows;
          const before = await connections();
          assert.deepEqual(
            before.map((c) => c.network),
            networks,
          );
          assert.ok(before.every((c) => c.daily_grant));
          if (first === "SentiOne") {
            // A later source setup must never publish a pending human edit.
            await reconcileSignalAcquisitionPlanDraftV1({
              ...context,
              idempotencyKey: randomUUID(),
              expectedCurrentVersion: 2,
              expectedBrandOsRevision: null,
            });
          }
          if (concurrent) {
            await db.query("BEGIN");
            try {
              await assert.rejects(manual(), { code: "acquisition_setup_blocked" });
              await assert.rejects(
                pool.query("SELECT FROM signal_connector_runs WHERE workspace_id=$1 FOR UPDATE NOWAIT", [
                  workspace,
                ]),
                { code: "55P03" },
              );
            } finally {
              await db.query("ROLLBACK");
            }
          }
          const end = new Date(Date.now() - 12 * 3600000);
          await db.query(
            "UPDATE signal_connector_runs SET status='empty',until_at=$2 WHERE workspace_id=$1 AND status='queued'",
            [workspace, end],
          );
          await db.query(
            `UPDATE signal_source_plans SET state=jsonb_set(state,'{windows}',jsonb_build_array(
        state->'windows'->0 || jsonb_build_object('until',$2::text))) WHERE workspace_id=$1`,
            [workspace, end.toISOString()],
          );
          if (concurrent) {
            const reservation = await pool.connect();
            let setup;
            await db.query("BEGIN");
            try {
              await withBrandContextSyntheticRollbackV1({
                client: reservation,
                verify: async () => {},
                run: async ({ scoped, database: scheduler }) => {
                  await scoped.query("SELECT FROM signal_connector_accounts WHERE id=$1 FOR UPDATE", [account]);
                  setup = manual().catch((error) => error);
                  const deadline = Date.now() + 5000;
                  while (
                    !(
                      await scoped.query("SELECT 1 WHERE pg_backend_pid()=ANY(pg_blocking_pids($1))", [
                        client.processID,
                      ])
                    ).rowCount
                  ) {
                    assert.ok(Date.now() < deadline, "setup must wait for reservation");
                    await new Promise((resolve) => setTimeout(resolve, 10));
                  }
                  await scoped.query(
                    "SELECT FROM signal_acquisition_plans WHERE workspace_id=$1 AND status='current' FOR SHARE",
                    [workspace],
                  );
                  await scheduleConnectors(scheduler);
                  const adapter = monidConnector(account, {
                    send: async () => assert.fail("unexpected request"),
                    sleep: async () => {},
                  });
                  const [job] = await dueConnectors(scheduler);
                  assert.ok(job);
                  assert.ok(await reserveConnector(scheduler, job, new Map([[adapter.format, adapter]])));
                },
              });
              const result = await setup;
              if (result instanceof Error) throw result;
              assert.ok(result.configured);
            } finally {
              reservation.release();
              await db.query("ROLLBACK");
            }
            return;
          }
          await manual();
          if (first === "SentiOne") {
            await db.query("BEGIN");
            try {
              const stale = {
                query: async (sql, values) => {
                  const result = await db.query(sql, values);
                  if (sql.includes("l.approval_evidence_hash=")) {
                    await db.query(
                      `UPDATE signal_acquisition_plans SET status='retired',retired_at=now(),
                    effective_to=clock_timestamp(),retired_by_user_id=$2 WHERE workspace_id=$1 AND status='current'`,
                      [workspace, actor],
                    );
                  }
                  return result;
                },
              };
              await assert.rejects(manual(stale), { code: "acquisition_setup_blocked" });
            } finally {
              await db.query("ROLLBACK");
            }
          }
          await refreshIngestion(database);
          if (first === "Monid before category") {
            const current = await connections();
            assert.deepEqual(
              current.map((c) => [c.network, c.daily_grant]),
              before.map((c) => [c.network, c.daily_grant]),
            );
            const active = await db.query(
              `SELECT c.id FROM signal_source_plans p CROSS JOIN LATERAL jsonb_each(p.state->'targets') t
          JOIN signal_connector_connections c ON c.query_id=(t.value->>'query')::uuid
          WHERE p.workspace_id=$1 AND p.state->>'planVersion'='2'`,
              [workspace],
            );
            assert.deepEqual(new Set(active.rows.map((c) => c.id)), new Set(current.map((c) => c.id)));
          } else assert.deepEqual(await connections(), before);
          await scheduleConnectors(database);
          await scheduleConnectors(database);
          const daily = await db.query(
            `SELECT c.project_ref network,r.from_at FROM signal_connector_runs r
        JOIN signal_connector_connections c ON c.id=r.connection_id WHERE r.workspace_id=$1 AND r.automatic ORDER BY 1`,
            [workspace],
          );
          assert.deepEqual(
            daily.rows,
            networks.map((network) => ({ network, from_at: end })),
          );
          const setup = await loadWorkspaceManualImportSetupV1(context);
          assert.deepEqual(setup.plan_blockers, []);
          assert.ok(setup.configured);
          assert.equal(setup.sources.length, 1);
          if (first === "SentiOne") {
            const { discardSignalAcquisitionPlanDraftV1: discard } = await import("../src/lib/data-os/signal-acquisition-plan.ts");
            assert.equal(typeof discard, "function", "the team can discard the draft");
            const { rows: [pending] } = await db.query(
              "SELECT plan_version,draft_revision,draft_digest FROM signal_acquisition_plans WHERE workspace_id=$1 AND status='draft'",
              [workspace],
            );
            const command = {
              queryable: db, workspace: context.workspace, actor: context.actor, idempotencyKey: randomUUID(),
              expectedDraftVersion: pending.plan_version, expectedDraftRevision: pending.draft_revision,
              expectedDraftDigest: pending.draft_digest,
            };
            await assert.rejects(discard({ ...command, actor: { ...context.actor, userType: "client" } }),
              { code: "acquisition_management_forbidden" });
            await db.query("BEGIN");
            try {
              await assert.rejects(discard({ ...command, expectedDraftRevision: pending.draft_revision + 1 }),
                { code: "draft_cas_conflict" });
            } finally {
              await db.query("ROLLBACK");
            }
            await db.query("BEGIN");
            try {
              await assert.rejects(db.query(`UPDATE signal_acquisition_plans SET status='discarded',
                draft_revision=draft_revision+1,retired_at=clock_timestamp(),retired_by_user_id=$2
                WHERE workspace_id=$1 AND status='draft'`, [workspace, actor]), { code: "23514" });
            } finally {
              await db.query("ROLLBACK");
            }
            const result = await discard(command);
            assert.deepEqual(result, { plan_version: 3, status: "discarded" });
            assert.deepEqual(await discard(command), result);
            const next = await reconcileSignalAcquisitionPlanDraftV1({
              ...context, idempotencyKey: randomUUID(), expectedCurrentVersion: 2, expectedBrandOsRevision: null,
            });
            assert.equal(next.draft_plan.version, 4);
            await db.query("BEGIN");
            try {
              await assert.rejects(discard({ ...command, idempotencyKey: randomUUID() }), { code: "draft_cas_conflict" });
            } finally {
              await db.query("ROLLBACK");
            }
            assert.deepEqual(await connections(), before);
          }
          assert.deepEqual(setup.slots.map((s) => s.scope).sort(), ["category", "primary_brand"]);
        },
      });
    } finally {
      client.release();
      await pool.end();
    }
  });
