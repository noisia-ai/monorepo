import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import type { PoolClient } from "pg";
import { createMassLabelingProductDatabaseFixtureV1 } from "./signal-mass-labeling-product-database.synthetic.fixture";
import { seed, scalar } from "./signal-import-finalization.synthetic.fixture";
import { collection, sourceWindows } from "../source-discovery";
import { provisionMonid } from "../source-provision";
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
    VALUES($1,'monid',$2,repeat('0',64),true,now()-interval '1 day',now()+interval '1 day',100,10000,1000000000,100,2,1000,7200,1)`,
        [account, randomUUID()],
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
