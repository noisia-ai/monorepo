import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { createHash, randomUUID } from "node:crypto";
import test from "node:test";
import type { PoolClient } from "pg";
import { createMassLabelingProductDatabaseFixtureV1 } from "./signal-mass-labeling-product-database.synthetic.fixture";
import { seed, scalar } from "./signal-import-finalization.synthetic.fixture";
import { collection, sourceWindows } from "../source-discovery";
import { ensureSourceCategory, provisionMonid } from "../source-provision";
import { bindSources } from "../source-authority";

async function waitForLock(db: PoolClient, pid: number) {
  const end = Date.now() + 6000;
  do {
    if (await scalar<boolean>(db, "SELECT cardinality(pg_blocking_pids($1))>0", [pid])) return;
    await new Promise((done) => setTimeout(done, 10));
  } while (Date.now() < end);
  assert.fail("expected provisioning to wait");
}

test(
  "Monid serializes setup and takes the account before retiring a plan during import",
  {
    skip: process.env.NOISIA_MFP_PG_CI !== "true",
    timeout: 180000,
  },
  async () => {
    const { database, cleanup } = await createMassLabelingProductDatabaseFixtureV1();
    const db = await database.connect(),
      left = await database.connect(),
      right = await database.connect();
    try {
      const { organization, brand, workspace, actor } = await seed(db);
      const revision = randomUUID(),
        engagement = randomUUID(),
        account = randomUUID();
      await db.query(
        `INSERT INTO brand_os_profiles(organization_id,brand_id,name,status,version,metadata)
    VALUES($1,$2,'Synthetic','active',1,jsonb_build_object('snapshot_hash','sha256:'||repeat('0',64)))`,
        [organization, brand],
      );
      await db.query(
        `INSERT INTO signal_connector_accounts(id,provider,account_key,credential_fingerprint,active,
    cycle_start,cycle_end,request_limit,delivery_limit,byte_limit,window_limit,parallelism,page_micro_usd,tranche_micro_usd,tariff_revision)
    VALUES($1,'monid',$2,$3,true,now()-interval '1 day',now()+interval '1 day',100,10000,1000000000,100,2,1000,7200,1)`,
        [account, randomUUID(), createHash("sha256").update(account).digest("hex")],
      );
      await db.query(
        `INSERT INTO brand_engagements(id,brand_id,kind,title,created_by_user_id)
    VALUES($1,$2,'brand_study','Synthetic engagement',$3)`,
        [engagement, brand, actor],
      );
      await db.query(
        `INSERT INTO brand_engagement_brief_revisions(id,engagement_id,revision,template_key,template_version,
    answers,content_digest,provenance,created_by_user_id) VALUES($1,$2,1,'synthetic',1,'{}','sha256:'||repeat('1',64),'human',$3)`,
        [revision, engagement, actor],
      );
      await db.query(
        "UPDATE brand_engagements SET status='approved',approved_revision=1,approved_by_user_id=$2,approved_at=now() WHERE id=$1",
        [engagement, actor],
      );
      const pid = await scalar<number>(right, "SELECT pg_backend_pid()", []);
      const windows = sourceWindows(new Date(), 1);
      const lock = "SELECT FROM signal_connector_accounts WHERE id=$1 FOR UPDATE";
      async function setup(client: PoolClient, network: string) {
        const config = {
          ...collection({ networks: [network], keywords: "Nube", history_months: ["m1"] }, "Nube", "es-MX"),
          windows,
        };
        await provisionMonid(client, workspace, revision, config);
        await bindSources(
          client,
          workspace,
          revision,
          config.channels.map((c) => c.network),
        );
        // Dispatch locks the account even when no connection needed inserting.
        await client.query(lock, [account]);
      }
      await left.query("BEGIN");
      await setup(left, "x");
      await left.query("COMMIT");
      for (const network of ["x", "instagram"]) {
        await left.query("BEGIN");
        await left.query(lock, [account]);
        await right.query("BEGIN");
        const pending = setup(right, network)
          .then(() => right.query("COMMIT"))
          .catch(async (e) => {
            await right.query("ROLLBACK");
            return e;
          });
        await waitForLock(db, pid);
        const imported = await left
          .query("SELECT FROM signal_acquisition_plans WHERE workspace_id=$1 AND status='current' FOR SHARE", [
            workspace,
          ])
          .then(() => left.query("COMMIT"))
          .catch(async (e) => {
            await left.query("ROLLBACK");
            return e;
          });
        const provisioned = await pending;
        for (const result of [imported, provisioned]) if (result instanceof Error) throw result;
      }
      await left.query("BEGIN");
      await setup(left, "facebook");
      await right.query("BEGIN");
      const second = setup(right, "facebook");
      await waitForLock(db, pid);
      await left.query("COMMIT");
      await second;
      await right.query("COMMIT");
      assert.equal(
        await scalar(db, "SELECT count(*)::int FROM signal_acquisition_plans WHERE workspace_id=$1", [workspace]),
        3,
      );

      // A daily collector also reads the brief. An approval holding the
      // engagement must still be able to lock the account and publish.
      const { scheduleConnectors } = await import("../signal-connectors");
      await db.query(
        `WITH g AS (
           INSERT INTO signal_ingestion_changes(workspace_id,organization_id,brand_id,actor_id,enabled)
           VALUES($1,$2,$3,$4,true) RETURNING id
         ) UPDATE signal_connector_connections c SET daily_grant=g.id,daily_until=now()+interval '10 days'
         FROM g, signal_acquisition_query_versions q JOIN signal_acquisition_plans p ON p.id=q.plan_id
         WHERE c.query_id=q.id AND c.workspace_id=$1 AND p.status='current'`,
        [workspace, organization, brand, actor],
      );
      await left.query("BEGIN");
      await left.query("SELECT FROM brand_engagements WHERE id=$1 FOR UPDATE", [engagement]);
      const collector = scheduleConnectors({
        query: database.query.bind(database),
        connect: (async () => ({ query: right.query.bind(right), release() {} })) as unknown as typeof database.connect,
      });
      try {
        await waitForLock(db, pid);
        await left.query(lock + " NOWAIT", [account]);
      } finally {
        await left.query("ROLLBACK");
        await collector;
      }
      const { approveBrandEngagementBriefV1 } = await import("../brand-engagements");
      const { advanceSourcePlans, sourcePanel } = await import("../source-plans");
      const flags = ["NOISIA_AGENT_SOURCES_ENABLED", "NOISIA_CONNECTORS_ENABLED", "NOISIA_CONNECTOR_TRAFFIC_ENABLED"];
      const before = flags.map((k) => process.env[k]);
      for (const k of flags) process.env[k] = "true";
      try {
        const connection = {
          connect: async () => ({ query: right.query.bind(right), release() {} }),
          query: right.query.bind(right),
        } as unknown as typeof database;
        async function nextApproval(id: string, n: number) {
          await db.query(
            `INSERT INTO brand_engagement_brief_revisions(engagement_id,revision,template_key,template_version,
           answers,content_digest,provenance,created_by_user_id)
           VALUES($1,$2,'synthetic',1,$3,$4,'human',$5)`,
            [
              id,
              n,
              { networks: ["tiktok"], keywords: "Nube " + n, history_months: ["m1"] },
              "sha256:" + randomUUID().replaceAll("-", "").repeat(2),
              actor,
            ],
          );
          return () =>
            approveBrandEngagementBriefV1({
              database: connection,
              actor_user_id: actor,
              brand_id: brand,
              engagement_id: id,
              revision: n,
              chat: true,
            });
        }
        await (
          await nextApproval(engagement, 2)
        )();
        await db.query("UPDATE brands SET industry='Retail' WHERE id=$1", [brand]);
        const taxonomy = "signal-taxonomy:" + workspace + ":topic";
        const category = "SELECT count(*)::int FROM intelligence_entities WHERE brand_id=$1 AND entity_type='category' AND status='active'";
        const due = () => db.query("UPDATE signal_source_plans SET next_check=now() WHERE workspace_id=$1", [workspace]);
        const producer = process.env.NOISIA_WORKSPACE_NUMERIC_PRODUCER_ENABLED;
        try {
          process.env.NOISIA_WORKSPACE_NUMERIC_PRODUCER_ENABLED = "true";
          await due();
          await left.query("BEGIN");
          await left.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [taxonomy]);
          // At the category check, advance holds SHARE on the workspace. The
          // native engine already owns the taxonomy and needs the workspace.
          let engine: Promise<unknown> | undefined;
          const cycle = {
            ...connection,
            connect: async () => ({
              release() {},
              query(sql: string, args: unknown[]) {
                if (!engine && /signal-taxonomy|FROM intelligence_entities/.test(sql)) {
                  engine = left.query("SELECT FROM signal_workspaces WHERE id=$1 FOR UPDATE", [workspace])
                    .then(() => left.query("COMMIT")).catch((error) => error);
                }
                return right.query(sql, args).catch((error) => {
                  if (error.code === "40P01") deadlock = error;
                  throw error;
                });
              },
            }),
          } as unknown as typeof database;
          let deadlock: Error | undefined;
          await advanceSourcePlans(cycle);
          assert.ok(engine);
          const result = await engine;
          if (result instanceof Error) throw result;
          if (deadlock) throw deadlock;
          assert.equal(await scalar(db, category, [brand]), 0);
          await due();
          await advanceSourcePlans(connection);
          assert.equal(await scalar(db, category, [brand]), 1);
          await right.query("BEGIN");
          await ensureSourceCategory(right, workspace, brand, organization);
          assert.equal(await scalar(left, "SELECT pg_try_advisory_xact_lock(hashtextextended($1,0))", [taxonomy]), true);
          await right.query("ROLLBACK");
        } finally {
          await left.query("ROLLBACK");
          await right.query("ROLLBACK");
          if (producer === undefined) delete process.env.NOISIA_WORKSPACE_NUMERIC_PRODUCER_ENABLED;
          else process.env.NOISIA_WORKSPACE_NUMERIC_PRODUCER_ENABLED = producer;
        }
        const leftPid = await scalar<number>(left, "SELECT pg_backend_pid()", []);
        let n = 2;
        for (const state of ["queued", "waiting", "paused_budget", "reconciliation_required", "other engagement"]) {
          const old = (
            await db.query(
              "SELECT id,source_revision_id FROM signal_connector_runs WHERE workspace_id=$1 AND status='queued'",
              [workspace],
            )
          ).rows;
          assert.equal(old.length, 1, state);
          const other = state === "other engagement";
          const target = other ? randomUUID() : engagement;
          if (other)
            await db.query(
              "INSERT INTO brand_engagements(id,brand_id,kind,title,created_by_user_id) VALUES($1,$2,'brand_study','Second',$3)",
              [target, brand, actor],
            );
          else await db.query("UPDATE signal_connector_runs SET status=$2 WHERE id=$1", [old[0].id, state]);
          const approve = await nextApproval(target, other ? 1 : ++n);
          await left.query("BEGIN");
          if (other)
            await left.query("SELECT FROM signal_source_plans WHERE revision_id=$1 FOR UPDATE", [
              old[0].source_revision_id,
            ]);
          else await left.query("SELECT FROM signal_connector_runs WHERE id=$1 FOR UPDATE", [old[0].id]);
          const pending = approve().catch((e) => e);
          await waitForLock(db, pid);
          assert.deepEqual(await scalar(db, "SELECT pg_blocking_pids($1)", [pid]), [leftPid]);
          const reserved = await left
            .query(lock, [account])
            .then(() => left.query("COMMIT"))
            .catch(async (e) => {
              await left.query("ROLLBACK");
              return e;
            });
          const result = await pending;
          if (reserved instanceof Error) throw reserved;
          if (result instanceof Error) throw result;
          assert.equal(
            await scalar(db, "SELECT reason FROM signal_connector_runs WHERE id=$1", [old[0].id]),
            "superseded",
            state,
          );
        }
        // A GET must work while another operator edits the same session and holds the setup lock.
        await left.query("BEGIN");
        await left.query("SELECT FROM onboarding_agent_sessions FOR UPDATE");
        await left.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
          "workspace-manual-import-setup:" + workspace,
        ]);
        await left.query("SELECT FROM signal_source_plans WHERE workspace_id=$1 FOR UPDATE", [workspace]);
        await right.query("SET lock_timeout='400ms'");
        try {
          assert.ok(await sourcePanel(connection, workspace, actor));
        } finally {
          await right.query("RESET lock_timeout");
          await left.query("ROLLBACK");
        }
        await db.query(
          "UPDATE signal_source_plans SET next_check=now() WHERE workspace_id=$1 AND NOT state?'cancelled'",
          [workspace],
        );
        await left.query("BEGIN");
        await left.query(lock, [account]);
        const advance = advanceSourcePlans(connection);
        const finishedWithoutAccount = await Promise.race([advance.then(() => true), delay(2000, false, { ref: false })]);
        await left.query("COMMIT");
        await advance;
        assert.ok(finishedWithoutAccount, "a read-only cycle must not wait for the shared Monid account");
        // Settlement writes the run twice. PostgreSQL checks its plan FK on the
        // second write while approval already holds the plan and wants the account.
        const sending = await scalar<string>(
          db, "SELECT id FROM signal_connector_runs WHERE workspace_id=$1 AND status='queued'", [workspace],
        );
        assert.ok(sending);
        await db.query("UPDATE signal_connector_runs SET status='sending' WHERE id=$1", [sending]);
        await db.query(
          "UPDATE signal_source_plans SET next_check=now() WHERE workspace_id=$1 AND NOT state?'cancelled'",
          [workspace],
        );
        await left.query("BEGIN");
        await left.query("UPDATE signal_connector_runs SET recovery_cursor=NULL WHERE id=$1", [sending]);
        await left.query(lock, [account]);
        const approving = (await nextApproval(engagement, ++n))();
        try {
          await waitForLock(db, pid);
          assert.deepEqual(await scalar(db, "SELECT pg_blocking_pids($1)", [pid]), [leftPid]);
          await left.query("SET LOCAL lock_timeout='400ms'");
          await left.query(
            "UPDATE signal_connector_runs SET page=page+1,generation=generation+1,status='importing' WHERE id=$1",
            [sending],
          );
        } finally {
          await left.query("ROLLBACK");
          await approving;
        }

        // Recover a valid but unprepared revision without waiting behind a busy shared account.
        process.env.NOISIA_AGENT_SOURCES_ENABLED = "false";
        await (
          await nextApproval(engagement, ++n)
        )();
        process.env.NOISIA_AGENT_SOURCES_ENABLED = "true";
        await left.query("BEGIN");
        await left.query(lock, [account]);
        const recovery = advanceSourcePlans(connection);
        const finished = await Promise.race([recovery.then(() => true), delay(2000, false, { ref: false })]);
        await left.query("COMMIT");
        await recovery;
        assert.equal(finished, true, "busy Monid account cannot stall recovery");
        assert.equal(
          await scalar(
            db,
            "SELECT count(*)::int FROM signal_source_plans WHERE NOT state?'cancelled' AND workspace_id=$1 AND revision_id IN (SELECT id FROM brand_engagement_brief_revisions WHERE engagement_id=$2 AND revision=$3)",
            [workspace, engagement, n],
          ),
          0,
        );
        await advanceSourcePlans(connection);
        assert.equal(
          await scalar(
            db,
            "SELECT count(*)::int FROM signal_source_plans WHERE NOT state?'cancelled' AND workspace_id=$1 AND revision_id IN (SELECT id FROM brand_engagement_brief_revisions WHERE engagement_id=$2 AND revision=$3)",
            [workspace, engagement, n],
          ),
          1,
        );
        const { monidConnector } = await import("../../../services/workers/src/providers/monid");
        const { reserveConnector, dueConnectors, settleConnector } = await import("../signal-connectors");
        let when = 0;
        const adapter = monidConnector(account, {
          send: async () => Response.json({ runId: "synthetic", cost: { value: "0.00038" }, output: {
            data: [{ id: "test", text: "Nube #Alba", language: "en", region: "PE", createdAt: when, url: "https://example.test/nube" }],
          } }),
          sleep: async () => {},
        });
        const held = await reserveConnector(database, (await dueConnectors(database))[0]!, new Map([[adapter.format, adapter]]));
        assert.ok(held);
        when = Date.parse(held.input.from) + 1;
        const page = await adapter.fetch(held.input);
        // A human publisher has taken the plan lock, but has not yet committed.
        await left.query("BEGIN");
        await left.query(`UPDATE signal_acquisition_plans SET status='retired',retired_at=clock_timestamp(),
          effective_to=clock_timestamp(),retired_by_user_id=$2 WHERE workspace_id=$1 AND status='current'`, [workspace, actor]);
        const settlement = settleConnector(connection, held, { page: { ...page, cursor: "stop" } });
        try {
          await waitForLock(db, pid);
          assert.deepEqual(await scalar(db, "SELECT pg_blocking_pids($1)", [pid]), [leftPid]);
        } finally {
          await left.query("COMMIT");
          await settlement;
        }
        assert.deepEqual((await db.query("SELECT status,page,reason FROM signal_connector_runs WHERE id=$1", [held.run.id])).rows,
          [{ status: "importing", page: 1, reason: null }]);
        assert.equal(await scalar(db, "SELECT count(*)::int FROM import_batches WHERE connector_run_id=$1", [held.run.id]), 1);
      } finally {
        flags.forEach((k, i) => {
          if (before[i] === undefined) delete process.env[k];
          else process.env[k] = before[i];
        });
      }
    } finally {
      await left.query("ROLLBACK");
      await right.query("ROLLBACK");
      db.release();
      left.release();
      right.release();
      await cleanup();
    }
  },
);
