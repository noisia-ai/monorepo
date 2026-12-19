import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { randomBytes } from "node:crypto";
import pg from "pg";

// Only CI's disposable PostgreSQL service may create these databases.
// Some suites rebuild public and must never receive the main MFP database.
const studio = resolve("apps/studio");
export const acquisitionFile = "src/lib/data-os/signal-acquisition-plan.postgres.test.ts";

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
    throw new Error("Failed, skipped or empty Studio database suite: " + file);
}

export async function withStudioDatabases(exercise: (resources: {
  create: (prefix: string, migrated?: boolean) => Promise<string>;
  run: typeof run;
}) => Promise<void>) {
  const { openDatabase } = await import(new URL("../../../scripts/dev-corpus/guard.mjs", import.meta.url).href);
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
    await exercise({create, run});
  } finally {
    await admin.end();
  }
}
