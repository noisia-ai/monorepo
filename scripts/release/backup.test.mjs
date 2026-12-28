import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";
import { checkTarget, inventory, latestMigration, checkLateMarkers, migrationMarkers } from "./backup.mjs";

const env = {
  RELEASE_TARGET: "promote-uat",
  RELEASE_PROJECT_REF: "syntheticref",
  RELEASE_DB_HOST: "db.syntheticref.supabase.co",
  RELEASE_DB_PORT: "5432",
  RELEASE_DB_NAME: "postgres",
  RELEASE_DB_USER: "inventory",
  DATABASE_URL: "postgresql://inventory@db.syntheticref.supabase.co:5432/postgres",
  SUPABASE_URL: "https://syntheticref.supabase.co",
  SUPABASE_SERVICE_ROLE_KEY: randomBytes(32).toString("hex"),
  BACKUP_INVENTORY_KEY: randomBytes(32).toString("hex"),
  RELEASE_STUDIO_SHA: "a".repeat(40),
  RELEASE_WORKER_SHA: "b".repeat(40),
  RELEASE_APPLIED_THROUGH: "0344",
};
const file = {
  bucket: "hidden_bucket",
  id: "private_id",
  name: "private/path with space.csv",
  bytes: "3",
  version: "hidden_version",
};
const contents = [file, { ...file, id: "second", name: "private/duplicate.csv" }, { bucket: "empty", id: null }];

test("a 0402 database already has both triggers replaced by family pages in 0404", () => {
  const markers = migrationMarkers([
    ["0271", "CREATE TRIGGER mass_labeling_result_lineage BEFORE INSERT ON signal_mass_labeling_results"],
    ["0282", "CREATE TRIGGER mass_labeling_study_interest BEFORE INSERT ON signal_mass_labeling_study_interest_results"],
    ["0404", [
      "CREATE OR REPLACE TRIGGER mass_labeling_result_lineage BEFORE INSERT ON signal_mass_labeling_results",
      "CREATE OR REPLACE TRIGGER mass_labeling_study_interest BEFORE INSERT ON signal_mass_labeling_study_interest_results",
      "CREATE TRIGGER family_leaf_retired AFTER DELETE ON signal_mass_labeling_maps",
    ].join("\n")],
  ]);
  assert.deepEqual(markers[0].triggers, ["family_leaf_retired"]);
});

const late = {
  "0366": ["envelope_reason", 1], "0368": ["registry_columns", 4], "0370": ["results_by_key", 1],
  "0380": ["first_build_policy", 1], "0393": ["subject_roster", 1], "0394": ["recovery_columns", 9],
  "0395": ["review_basis", 2], "0396": ["connector_recovery", 5],
  "0403": ["source_settlement", 2],
};
const lateAt = through => ({attribute_lineage:0, attribute_sources:0,
  ...Object.fromEntries(Object.entries(late).map(([version,[key,count]]) =>
    [key, version <= through ? count : 0]))});

test("each late marker detects partial, earlier and later schemas before storage", () => {
  for (const [version,[key,count]] of Object.entries(late)) {
    const before = String(Number(version)-1).padStart(4,"0");
    checkLateMarkers(lateAt(before),before);
    checkLateMarkers(lateAt(version),version);
    assert.throws(()=>checkLateMarkers(lateAt(before),version));
    assert.throws(()=>checkLateMarkers(lateAt(version),before));
    for (let partial = 1; partial < count; partial++) {
      for (const cut of [before, version])
        assert.throws(() => checkLateMarkers({ ...lateAt(cut), [key]: partial }, cut), new RegExp(version));
    }
  }
});

test("a checkout with the reserved 0403 slot still empty cannot claim source settlement", () => {
  const checkout = ["0402_source_service.sql", "0404_signal_family_pages.sql"];
  checkLateMarkers(lateAt("0402"), "0404", checkout);
  assert.throws(() => checkLateMarkers(lateAt("0403"), "0404", checkout), /0403/);
  const full = [...checkout, "0403_source_settlement.sql"];
  checkLateMarkers(lateAt("0403"), "0404", full);
  assert.throws(() => checkLateMarkers(lateAt("0402"), "0404", full), /0403/);
});

function fake(first = contents, second = first, interpretations = true, extra = []) {
  let reads = 0;
  const commands = [];
  return {
    commands,
    async query(sql) {
      commands.push(sql);
      assert.match(sql, /^(?:BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY|SELECT\s|SET LOCAL |ROLLBACK)/);
      if (sql.includes("pg_get_functiondef")) return { rows: [{ ...lateAt("0344"), settlement_columns: 0, import_seal: "", first_debit: true, interpretations, journal_columns: 0, journal_validated: null, measured_import: false, decision_origin: false, page_recovery: false, old_projection_functions: 2 }] };
      if (sql.includes("pg_catalog.pg_trigger")) return { rows: extra.map(name => ({ name })) };
      if (sql.includes("pg_catalog.pg_class"))
        return { rows: [{ name: "users" }, { name: 'foreign"identifier' }, ...extra.map(name => ({ name }))] };
      if (sql.startsWith("SELECT count")) return { rows: [{ n: "9007199254740993" }] };
      if (sql.includes("storage.buckets")) return { rows: reads++ ? second : first };
      return { rows: [] };
    },
  };
}

test("the inventory compares content by bucket without printing storage identifiers, includes empty buckets and counts exactly", async () => {
  const db = fake();
  let gets = 0;
  const transport = async (url, init) => {
    assert.equal(init.method, "GET");
    assert.equal(init.redirect, "error");
    assert.ok(url.startsWith(env.SUPABASE_URL + "/storage/v1/object/authenticated/hidden_bucket/private/"));
    if (!gets++) assert.ok(url.endsWith("path%20with%20space.csv"));
    assert.ok(init.headers.apikey === env.SUPABASE_SERVICE_ROLE_KEY);
    assert.equal(db.commands.at(-1), "ROLLBACK");
    return new Response("abc");
  };
  const result = await inventory(db, env, transport);
  assert.equal(gets, 2);
  assert.equal(result.migration.through, "0344");
  assert.equal(result.deployment.worker, env.RELEASE_WORKER_SHA);
  assert.deepEqual(result.counts[0], { table: "users", rows: "9007199254740993" });
  assert.ok(db.commands.includes('SELECT count(*)::text AS n FROM public."foreign""identifier"'));
  assert.equal(db.commands.filter((s) => s === "ROLLBACK").length, 2);
  const group = result.storage.find((g) => g.bytes === 6);
  assert.equal(group.objects.length, 2);
  assert.notEqual(group.objects[0].object, group.objects[1].object);
  assert.equal(group.objects[0].sha256, createHash("sha256").update("abc").digest("hex"));
  assert.ok(result.storage.some((g) => g.objects.length === 0 && g.bytes === 0));
  const output = JSON.stringify(result);
  for (const name of [
    "hidden_",
    "private",
    "foreign",
    "syntheticref",
    env.BACKUP_INVENTORY_KEY,
    env.SUPABASE_SERVICE_ROLE_KEY,
  ])
    assert.ok(!output.includes(name));
  const restored = await inventory(fake([...contents].reverse()), env, async () => new Response("abc"));
  assert.deepEqual(restored, result);
});

test("target, key, deployment references and actual schema marker must match before object reads", async () => {
  for (const overrides of [
    { RELEASE_TARGET: "wrong" },
    { SUPABASE_URL: "https://wrong.invalid" },
    { RELEASE_PROJECT_REF: "otherproject" },
    { RELEASE_DB_HOST: "localhost" },
    { RELEASE_DB_USER: "other" },
    { DATABASE_URL: env.DATABASE_URL + "?sslmode=disable" },
    { BACKUP_INVENTORY_KEY: "" },
    { RELEASE_STUDIO_SHA: "short" },
    { RELEASE_WORKER_SHA: "short" },
  ]) {
    assert.throws(() => checkTarget({ ...env, ...overrides }));
  }
  const db = fake([], [], false);
  await assert.rejects(inventory(db, env, assert.fail));
  assert.equal(db.commands.at(-1), "ROLLBACK");
  const result = await inventory(fake([], [], false), { ...env, RELEASE_APPLIED_THROUGH: "0343" }, assert.fail);
  assert.equal(result.migration.through, "0343");
  const clips = ["study_publication_clips", "withdraw_study_clip"];
  const exports = [...clips, "signal_conversation_exports"];
  const read = (list, through) => inventory(fake([], [], true, list), { ...env, RELEASE_APPLIED_THROUGH: through }, assert.fail);
  assert.equal((await read(exports, "0346")).migration.through, "0346");
  await assert.rejects(read(clips, "0346"));
  await assert.rejects(read(exports, "0345"));
  await assert.rejects(read([...exports,"signal_automatic_processing_steps"], "0347"));
  await assert.rejects(read(exports, "9999"));
  const through349 = [...exports, "signal_automatic_processing_switches", "signal_automatic_processing_steps",
    "signal_automatic_processing_turns", "usage_vectors", "signal_listening_carries"];
  assert.equal((await read(through349, "0349")).migration.through, "0349");
  await assert.rejects(read(through349, "0351"));
});

test("a missing object, changed catalog, unsafe path or truncated stream never yields a partial inventory", async () => {
  for (const response of [
    new Response(null, { status: 302 }),
    new Response("ab"),
    new Response(null, { status: 404 }),
    new Response("abc", { status: 206 }),
  ]) {
    await assert.rejects(inventory(fake(), env, async () => response));
  }
  await assert.rejects(
    inventory(fake(contents, [{ ...file, version: "changed" }]), env, async () => new Response("abc")),
  );
  for (const name of ["../private", "a/./b", "a//b", "x\\a"]) {
    let requested = false;
    await assert.rejects(
      inventory(fake([{ ...file, name }]), env, async () => {
        requested = true;
        return new Response("abc");
      }),
    );
    assert.equal(requested, false);
  }
});

if (process.env.NOISIA_MFP_PG_CI === "true")
  test("real counts and migration marker on disposable PG17 with synthetic storage", async () => {
    const { createRequire } = await import("node:module");
    const { Client } = createRequire(new URL("../../infrastructure/db/package.json", import.meta.url))("pg");
    const url = new URL(process.env.DATABASE_URL);
    assert.equal(process.env.GITHUB_ACTIONS, "true");
    assert.equal(url.hostname, "127.0.0.1");
    assert.equal(url.pathname, "/noisia_mfp_ci");
    assert.ok(!url.search && !url.hash);
    const client = new Client({ connectionString: url.href, options: "-c default_transaction_read_only=on" });
    await client.connect();
    try {
      const status = (
        await client.query(
          "SELECT current_setting('server_version_num')::integer / 10000 AS major",
        )
      ).rows[0];
      assert.equal(status.major, 17);
      const result = await inventory(
        {
          query(sql) {
            // Only the hosted storage catalogue is absent from CI.
            if (sql.includes("FROM storage.buckets")) return { rows: contents };
            return client.query(sql);
          },
        },
        { ...env, RELEASE_APPLIED_THROUGH: latestMigration },
        async () => new Response("abc"),
      );
      assert.ok(result.counts.length > 300);
      assert.equal(
        result.counts.find((row) => row.table === "users").rows,
        (await client.query("SELECT count(*)::text AS n FROM public.users")).rows[0].n,
      );
      assert.equal(result.storage.length, 2);
    } finally {
      await client.end();
    }
  });

test("0410 checks the discard guard privileges and search path", () => {
  const before = {...lateAt("0403"), private_daily_pause:2, monid_rights:1};
  checkLateMarkers(before, "0408");
  assert.throws(()=>checkLateMarkers({...before,private_discard:0},"0410"),/0410/);
  checkLateMarkers({...before,private_discard:1},"0410");
});

test("0419 and 0420 tell the three shapes of the attribute view apart", () => {
  const inherited = {...lateAt("0403"), private_daily_pause:2, monid_rights:1, private_discard:1};
  const seeking = {...inherited, attribute_lineage:1}, sources = {...seeking, attribute_sources:1};
  checkLateMarkers(inherited, "0418");
  checkLateMarkers(seeking, "0419");
  checkLateMarkers(sources, "0420");
  assert.throws(()=>checkLateMarkers(seeking, "0418"),/0419/);
  assert.throws(()=>checkLateMarkers(inherited, "0419"),/0419/);
  assert.throws(()=>checkLateMarkers(sources, "0419"),/0420/);
  assert.throws(()=>checkLateMarkers(seeking, "0420"),/0420/);
});

test("0405 requires both daily pause functions to be private, even after later cuts", () => {
  const before = lateAt("0402");
  const checkout = ["0402_source_service.sql", "0405_daily_pause_privileges.sql"];
  checkLateMarkers({...before, private_daily_pause:2}, "0402", checkout);
  for (const cut of ["0405","0406"]) {
    for (const count of [undefined,0,1]) {
      assert.throws(()=>checkLateMarkers({...before, private_daily_pause:count},cut,checkout),/0405/);
    }
    checkLateMarkers({...before, private_daily_pause:2},cut,checkout);
  }
});

test("0403 recognizes the receipted final page and rejects partial settlement guards", async () => {
  const { readFileSync } = await import("node:fs");
  const { hasSettlementGuard } = await import("./backup.mjs");
  const body = readFileSync(new URL("../../infrastructure/db/migrations/0403_source_settlement.sql", import.meta.url), "utf8")
    .split("$guard$")[1];
  assert.ok(body);
  assert.equal(hasSettlementGuard(body), true);
  for (const required of ["a.sent_at<=plan.retired_at", "pg.page=r.page-1", "rc.attempt_id=a.id"]) {
    assert.equal(hasSettlementGuard(body.replace(required, "true")), false);
  }
  assert.equal(hasSettlementGuard("sp.state->>'cancelled'='superseded'"), false);
});

test("0409 detects unconverted active Monid licenses and permits an empty fleet", () => {
  const before = {...lateAt("0403"), private_daily_pause:2};
  checkLateMarkers({...before, monid_rights:1},"0408");
  assert.throws(()=>checkLateMarkers({...before, monid_rights:0},"0409"),/0409/);
  checkLateMarkers({...before, monid_rights:1},"0409");
});
