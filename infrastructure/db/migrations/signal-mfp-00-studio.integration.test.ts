import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import pg from "pg";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { randomBytes } from "node:crypto";


// Migration-history tests rebuild public, so they must never use the main
// MFP database. Only the isolated Actions service owns these throwaway DBs.
const studio = resolve("apps/studio");

const history: Record<string, string> = {
  "signal-acquisition-plan": "ACQUISITION_PLAN",
  "signal-governed-brand-shadow": "GOVERNED_BRAND",
  "signal-semantic-context-pack": "SEMANTIC_CONTEXT",
  "signal-topic-discovery-review": "TOPIC_DISCOVERY_REVIEW",
};
const failures: string[] = [];
function run(file: string, url: string, env: Record<string, string>) {
  const result = spawnSync(process.execPath, ["--import", "tsx", "--test", "--test-reporter=tap", file], {
    cwd: studio, encoding: "utf8", timeout: 300_000, maxBuffer: 8_388_608,
    env: {
      // Storage tests intercept fetch and supply their own in-memory bytes.
      // A non-listening loopback URL keeps any missed transport local.
      SUPABASE_URL: "http://127.0.0.1:1", SUPABASE_SERVICE_ROLE_KEY: randomBytes(16).toString("hex"),
      SUPABASE_STORAGE_BUCKET_IMPORTS: "isolated-test",
      PATH: process.env.PATH, NODE_ENV: "test", DATABASE_URL: url, DATABASE_SSL: "false",
      NOISIA_DATA_OS_ENABLED: "true", NOISIA_DATA_OS_SERVING_ENABLED: "true",
      NOISIA_SIGNAL_WORKSPACE_API_ENABLED: "true", ...env,
    },
  });
  console.log("::group::" + file);
  console.log(result.stdout, result.stderr);
  console.log("::endgroup::");
  if (result.status !== 0 || !/^# tests [1-9]\d*$/m.test(result.stdout) || !/^# skipped 0$/m.test(result.stdout))
    failures.push(file);
}
test("all Studio database suites run against isolated PostgreSQL 17 databases", {
  skip: process.env.NOISIA_MFP_PG_CI !== "true",
}, async () => {
  const { openDatabase } = await import(new URL("../../../scripts/dev-corpus/guard.mjs", import.meta.url).href);
  const { studioTests } = await import(new URL("../../../apps/studio/scripts/test-studio.mjs", import.meta.url).href);
  assert.equal(process.env.GITHUB_ACTIONS, "true");
  assert.equal(process.env.NOISIA_MFP_PG_CI, "true");
  const url = new URL(process.env.DATABASE_URL!);
  assert.ok(!url.search && !url.hash);
  const db = await openDatabase();
  await db.end();
  url.pathname = "/postgres";
  const admin = new pg.Client({ connectionString: url.href });
  await admin.connect();
  async function create(prefix: string, migrated = false) {
    const name = prefix + "_" + randomBytes(6).toString("hex");
    assert.match(name, /^noisia_[a-z_]+_[0-9a-f]{12}$/);
    await admin.query("CREATE DATABASE " + name + (migrated ? " TEMPLATE noisia_mfp_ci" : ""));
    // A new database does not inherit ALTER DATABASE settings from its
    // template. Match the extension namespace used by db:smoke:migrations.
    await admin.query("ALTER DATABASE " + name + " SET search_path = public, extensions, pg_temp");
    const connectionString = new URL("/" + name, url).href;
    if (!migrated) {
      const seed = new pg.Client({connectionString});
      await seed.connect();
      try {
        await seed.query("CREATE SCHEMA IF NOT EXISTS extensions");
        await seed.query("CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions");
      } finally { await seed.end(); }
    }
    return connectionString;
  }
  try {
    for (const file of studioTests().postgres) {
      const key = file.split("/").pop()!.split(".")[0]!;
      const scenario = history[key];
      if (scenario) {
        const target = await create("noisia_migration_smoke");
        run(file, target, {
          [`NOISIA_SIGNAL_${scenario}_INTEGRATION_URL`]: target,
          [`NOISIA_SIGNAL_${scenario}_INTEGRATION_APPROVED`]: "true",
        });
      } else if (key === "workspace-manual-import-setup") {
        run(file, await create("noisia_manual_import_test",true), { NOISIA_MANUAL_IMPORT_SETUP_TEST_APPROVED: "true" });
      } else if (key === "workspace-topic-prototypes") {
        const imports = await create("noisia_national_import_test",true);
        // Retired by #675. While present it needs a completed embedding.
        const { signalMfpLegacyWorkspaceFixtureV1 } = await import(
          "./signal-mfp-legacy-workspace.synthetic.fixture"
        );
        const database = new pg.Pool({connectionString: imports});
        const scoped = await database.connect();
        const dir = mkdtempSync(resolve(tmpdir(), "studio-fixture-"));
        try {
          const query = scoped.query.bind(scoped);
          const fixture = await signalMfpLegacyWorkspaceFixtureV1({
            transaction: {database, scoped, query, cleanup: async () => {}},
          });
          const mention = (await query("SELECT text_clean FROM mentions WHERE workspace_id=$1 LIMIT 1",
            [fixture.workspace_id])).rows[0].text_clean;
          const target = resolve(dir, "target.json");
          writeFileSync(target, JSON.stringify({ workspace_id: fixture.workspace_id,
            actor_id: fixture.actor_user_id, mention }));
          run(file, imports, { NOISIA_TOPIC_PROTOTYPE_SERVICE_TARGET: target });
        } catch (cause) {
          const failure = cause as {code?:string;stack?:string};
          console.error("Could not prepare the isolated fixture",failure.code,
            failure.stack?.split("\n").filter(line=>line.trim().startsWith("at ")).slice(0,5));
          failures.push(file);
        } finally {
          scoped.release(); await database.end();
          rmSync(dir, {recursive:true});
        }
      } else {
        run(file, await create("noisia_national_import_test",true), { NOISIA_NATIONAL_IMPORT_TEST_APPROVED: "true" });
      }
    }
    const imports = await create("noisia_national_import_test", true);
    run("src/lib/data/admin-source-capture-scopes.test.tsx", imports, { ADMIN_SOURCE_SCOPES_TEST_DATABASE_URL: imports });
    const semantic = await create("noisia_migration_smoke");
    run("../../infrastructure/db/migrations/signal-semantic-review.integration.test.ts", semantic, {
      NOISIA_SIGNAL_SEMANTIC_REVIEW_INTEGRATION_APPROVED: "true",
      NOISIA_SIGNAL_SEMANTIC_REVIEW_INTEGRATION_URL: semantic,
    });
    run("src/lib/data-os/signal-semantic-review-api.test.ts", semantic, {
      NOISIA_SIGNAL_ADMIN_MENTION_OPERATOR_INTEGRATION_APPROVED: "true",
    });
  } finally {
    await admin.end();
  }
  assert.deepEqual(failures, [], "Every Studio integration test must execute");
});
