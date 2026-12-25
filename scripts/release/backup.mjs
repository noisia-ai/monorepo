import { createHash, createHmac } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { check, cli, options, target } from "./plan.mjs";

// Only table identifiers from pg_catalog enter SQL. Never use object paths as
// filenames. A separate private key makes aliases comparable across restores.
const alias = (key, ...parts) => createHmac("sha256", key).update(JSON.stringify(parts)).digest("hex");
const identifier = (name) => '"' + name.replaceAll('"', '""') + '"';
// Display only known schema names. Out-of-band tables can be named after a tenant.

const migrations = new URL("../../infrastructure/db/migrations/", import.meta.url);
const files = readdirSync(migrations).filter(name => /^\d{4}_[a-z0-9_-]+\.sql$/i.test(name)).sort();
export const latestMigration = files.at(-1).slice(0, 4);
export function migrationMarkers(entries, tablesSeen = new Set()) {
  const markers = [];
  const triggersSeen = new Set();
  for (const [file, sql] of entries) {
    const version = file.slice(0,4);
    const tables = [];
    for (const match of sql.matchAll(
      /\bCREATE\s+(?:UNLOGGED\s+)?TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:"?public"?\.)?"?([a-z_][a-z0-9_]*)"?/gi,
    )) {
      tablesSeen.add(match[1]);
      tables.push(match[1]);
    }
    // The first appearance may predate the release range, e.g. 0271 and 0282.
    const triggers = [];
    for (const [, name] of sql.matchAll(/^\s*CREATE\s+(?:OR REPLACE\s+)?TRIGGER\s+([a-z_][a-z0-9_]*)\b/gim)) {
      const key = name.toLowerCase();
      if (!triggersSeen.has(key)) triggers.push(key);
      triggersSeen.add(key);
    }
    if (version > "0344") {
      // A trigger reused by a later migration is not a new presence marker.
      const indexes = Array.from(sql.matchAll(
        /^CREATE\s+(?:UNIQUE\s+)?INDEX\s+CONCURRENTLY\s+(?:IF NOT EXISTS\s+)?([a-z_][a-z0-9_]*)\b/gim
      ), match => match[1]);
      const replaced = new Set(Array.from(sql.matchAll(
        /^DROP\s+TRIGGER\s+(?:IF EXISTS\s+)?([a-z_][a-z0-9_]*)\b/gim
      ), match => match[1]));
      markers.push({version, tables, indexes, triggers: triggers.filter(name => !replaced.has(name))});
    }
  }
  return markers;
}
function* migrationSources() {
  for (const file of files) yield [file, readFileSync(new URL(file, migrations), "utf8")];
}
const knownTables = new Set();
const markers = migrationMarkers(migrationSources(), knownTables);
const sha = (value) => typeof value === "string" && /^[a-f0-9]{40}$/.test(value);
function pathSegment(value) {
  check(typeof value === "string" && value && value !== "." && value !== ".." && !/[\\/\0]/.test(value));
  return encodeURIComponent(value);
}

export function checkTarget(env) {
  const url = new URL(env.DATABASE_URL);
  const ref = env.RELEASE_PROJECT_REF;
  check(env.RELEASE_TARGET === target && typeof ref === "string" && /^[a-z0-9]{10,32}$/.test(ref));
  check(
    url.protocol === "postgresql:" &&
      url.hostname === "db." + ref + ".supabase.co" &&
      url.hostname === env.RELEASE_DB_HOST &&
      url.pathname === "/" + env.RELEASE_DB_NAME &&
      url.port === (env.RELEASE_DB_PORT || "5432") &&
      decodeURIComponent(url.username) === env.RELEASE_DB_USER &&
      !url.search &&
      !url.hash,
  );
  check(env.SUPABASE_URL === "https://" + ref + ".supabase.co" && env.SUPABASE_SERVICE_ROLE_KEY?.trim());
  check(env.BACKUP_INVENTORY_KEY?.length >= 32 && env.BACKUP_INVENTORY_KEY !== env.SUPABASE_SERVICE_ROLE_KEY);
  check(sha(env.RELEASE_STUDIO_SHA) && sha(env.RELEASE_WORKER_SHA));
  check(files.some(file => file.slice(0,4) === env.RELEASE_APPLIED_THROUGH) &&
    env.RELEASE_APPLIED_THROUGH >= "0343");
  return url;
}

async function snapshot(client, read) {
  await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  try {
    // Never accept counts filtered by an RLS policy.
    await client.query("SET LOCAL search_path = pg_catalog");
    await client.query("SET LOCAL row_security = off");
    await client.query("SET LOCAL statement_timeout = '120s'");
    await client.query("SET LOCAL lock_timeout = '3s'");
    return await read();
  } finally {
    await client.query("ROLLBACK");
  }
}

async function catalogue(client) {
  const { rows } = await client.query(`SELECT b.id AS bucket, o.id, o.name, o.metadata->>'size' AS bytes,
    o.version, o.updated_at::text AS changed
    FROM storage.buckets b LEFT JOIN storage.objects o ON b.id=o.bucket_id
    ORDER BY b.id, o.id`);
  return rows;
}

// Replacements and column-only migrations have no distinct relation name.
// Count individual changes so a partially applied group fails on either side.
const lateMarkers = {
  "0366": ["envelope_reason", 1],
  "0368": ["registry_columns", 4],
  "0370": ["results_by_key", 1],
  "0380": ["first_build_policy", 1],
  "0393": ["subject_roster", 1],
  "0394": ["recovery_columns", 9],
  "0395": ["review_basis", 2],
  "0396": ["connector_recovery", 5],
  "0410": ["private_discard", 1],
  "0403": ["source_settlement", 2],
  "0405": ["private_daily_pause", 2],
  "0409": ["monid_rights", 1],
  "0413": ["connector_gaps", 5],
  "0414": ["connector_renewal", 4],
};

export function checkLateMarkers(marker, through, checkout) {
  for (const [version, [key, count]] of Object.entries(lateMarkers)) {
    if (version === "0410" && through < version) continue;
    // Default privileges may already prohibit execution before the REVOKE.
    if (version === "0405" && through < version) continue;
    // A fresh database has no legacy Monid policies, even before the migration.
    if (version === "0409" && through < version) continue;
    // During integration 0404 can be present before the reserved 0403.
    // A missing file requires absence of both source-settlement markers.
    const present = version !== "0403" || !checkout || checkout.includes("0403_source_settlement.sql");
    if (marker[key] !== (present && version <= through ? count : 0))
      throw new Error("Release marker mismatch at " + version);
  }
}

export function hasSettlementGuard(definition) {
  return typeof definition === "string"
    && definition.includes("plan.status='retired' AND a.sent_at<=plan.retired_at")
    && definition.includes("pg.page=r.page-1")
    && definition.includes("JOIN public.signal_connector_receipts rc ON rc.attempt_id=a.id");
}

export async function verifyMigrationCut(client, through) {
  check(files.some(file => file.slice(0,4) === through) && through >= "0343");
  const {
    rows: [marker],
  } = await client.query(`SELECT
    (NOT EXISTS (SELECT FROM public.signal_licensing_policies l
      WHERE l.status='active' AND l.policy_key='monid-license' AND l.policy_version=1
        AND (SELECT count(*) FROM public.signal_licensing_policy_usages u
          WHERE u.workspace_id=l.workspace_id AND u.licensing_policy_id=l.id AND u.decision='allowed'
            AND u.usage_purpose IN ('client-mention-list','client-text-or-excerpt','internal-qa'))<3))::int AS monid_rights,
    (SELECT count(*)::int FROM pg_catalog.pg_constraint
      WHERE conrelid='public.signal_workspace_interpretation_insufficiency_decisions'::regclass
        AND conname='workspace_insufficiency_decision_reason'
        AND position('envelope_invalid' IN pg_catalog.pg_get_constraintdef(oid)) > 0) AS envelope_reason,
    (SELECT count(*)::int FROM pg_catalog.pg_attribute
      WHERE attrelid=pg_catalog.to_regclass('public.signal_registry_facets') AND NOT attisdropped
        AND attname IN ('readiness','readiness_revision','readiness_until','root_dates')) AS registry_columns,
    (position('asked.positions->>pair.concept_key' IN pg_catalog.pg_get_functiondef(
       'public.materialize_signal_mass_labeling_serving_results_v1()'::regprocedure)) > 0)::int AS results_by_key,
    (pg_catalog.to_regprocedure('public.signal_first_build_policy_v1(uuid,uuid,uuid,text,boolean,bigint)')
       IS NOT NULL)::int AS first_build_policy,
    (SELECT count(*)::int FROM pg_catalog.pg_constraint
      WHERE conrelid='public.signal_studies'::regclass AND conname='signal_study_subject_roster_v1') AS subject_roster,
    (SELECT count(*)::int FROM pg_catalog.pg_attribute WHERE NOT attisdropped AND (
      (attrelid=pg_catalog.to_regclass('public.study_agent_units')
        AND attname IN ('degraded','pending','profile_version','sandbox_mode','context_bytes')) OR
      (attrelid=pg_catalog.to_regclass('public.study_spec_revisions')
        AND attname IN ('degraded','pending','authorship','suggestions')))) AS recovery_columns,
    ((SELECT count(*) FROM pg_catalog.pg_attribute WHERE NOT attisdropped
      AND attrelid='public.signal_acquisition_query_review_events'::regclass AND attname='decision_basis')
      + (SELECT count(*) FROM pg_catalog.pg_constraint
      WHERE conrelid='public.signal_acquisition_query_review_events'::regclass
        AND conname='acquisition_review_basis_check' AND convalidated))::int AS review_basis,
    ((SELECT count(*) FROM pg_catalog.pg_attribute WHERE NOT attisdropped AND (
        (attrelid='public.signal_connector_runs'::regclass AND attname='recovery_cursor' AND atttypid='text'::regtype)
        OR (attrelid='public.signal_connector_receipts'::regclass AND attname='skipped_rows'
            AND atttypid='integer'::regtype AND attnotnull)))
      + (SELECT count(DISTINCT conrelid) FROM pg_catalog.pg_constraint
        WHERE contype='c' AND convalidated AND position('monid-v1' IN pg_catalog.pg_get_constraintdef(oid)) > 0
          AND (conrelid IN ('public.signal_acquisition_query_versions'::regclass,
                             'public.signal_provider_mention_observations'::regclass)
            OR (conrelid='public.import_batches'::regclass AND conname='import_batches_acquisition_shape'
                AND position('monid-run-v1' IN pg_catalog.pg_get_constraintdef(oid)) > 0))))::int AS connector_recovery,
    (SELECT count(*)::int FROM pg_catalog.pg_attribute WHERE NOT attisdropped
       AND attrelid=pg_catalog.to_regclass('public.signal_monid_outputs')
       AND attname='failures' AND atttypid='integer'::regtype AND attnotnull) AS settlement_columns,
    pg_catalog.pg_get_functiondef(
       'public.enforce_signal_acquisition_import_seal_v1()'::regprocedure) AS import_seal,
    (SELECT count(*)::int FROM pg_catalog.pg_proc p
       WHERE p.oid=pg_catalog.to_regprocedure('public.guard_signal_acquisition_discard_v1()')
         AND 'search_path=public, pg_temp'=ANY(p.proconfig)
         AND NOT EXISTS (SELECT FROM pg_catalog.aclexplode(
           coalesce(p.proacl,pg_catalog.acldefault('f',p.proowner))) a
           WHERE a.grantee=0 AND a.privilege_type='EXECUTE')
         AND NOT EXISTS (SELECT FROM pg_catalog.pg_roles r
           WHERE r.rolname IN ('anon','authenticated')
             AND pg_catalog.has_function_privilege(r.oid,p.oid,'EXECUTE'))) AS private_discard,
    ((SELECT count(*)::int FROM pg_catalog.pg_attribute WHERE attrelid='public.signal_connector_runs'::regclass
      AND NOT attisdropped AND ((attname='renewed_authority_hash' AND atttypid='text'::regtype)
        OR (attname='term_counts' AND atttypid='jsonb'::regtype AND attnotnull)))
      + (SELECT count(*)::int FROM pg_catalog.pg_index WHERE indrelid='public.signal_connector_runs'::regclass AND indisvalid
        AND indexrelid IN (to_regclass('public.signal_connector_lost_receipts'),to_regclass('public.signal_connector_scope_recovery')))) AS connector_renewal,
    ((SELECT count(*)::int FROM pg_catalog.pg_attribute WHERE attrelid='public.signal_connector_runs'::regclass
      AND NOT attisdropped AND attname='repair_of' AND atttypid='uuid'::regtype)
      + (SELECT count(*)::int FROM pg_catalog.pg_index WHERE indrelid='public.signal_connector_runs'::regclass AND indisvalid
        AND (indexrelid=to_regclass('public.signal_connector_gaps') OR (indisunique AND indexrelid IN
          (to_regclass('public.signal_connector_one_repair'),to_regclass('public.signal_connector_busy_lane')))))
      + (to_regclass('public.signal_connector_busy') IS NULL)::int) AS connector_gaps,
    (SELECT count(*)::int FROM pg_catalog.pg_proc p
       WHERE p.oid IN (pg_catalog.to_regprocedure('public.signal_close_daily_pause()'),
                       pg_catalog.to_regprocedure('public.signal_close_superseded_daily_pause()'))
         AND NOT EXISTS (SELECT FROM pg_catalog.aclexplode(
           coalesce(p.proacl,pg_catalog.acldefault('f',p.proowner))) a
           WHERE a.grantee=0 AND a.privilege_type='EXECUTE')
         AND NOT EXISTS (SELECT FROM pg_catalog.pg_roles r
           WHERE r.rolname IN ('anon','authenticated')
             AND pg_catalog.has_function_privilege(r.oid,p.oid,'EXECUTE'))) AS private_daily_pause,
    position('step_estimate' IN pg_catalog.pg_get_functiondef('public.record_noisia_usage()'::regprocedure)) > 0 AS first_debit,
    EXISTS (SELECT FROM pg_catalog.pg_trigger WHERE tgname='usage_metric_interpretation'
      AND tgrelid='public.metric_interpretation_runs'::regclass AND tgenabled IN ('O','A')
      AND tgfoid='public.record_noisia_usage()'::regprocedure) AS interpretations,
    (SELECT count(*) FROM pg_catalog.pg_attribute WHERE attrelid='public.signal_labeling_calls'::regclass
      AND NOT attisdropped AND attname IN ('jev_checkpoint','jev_attempts','jev_throttled'))::int AS journal_columns,
    (SELECT convalidated FROM pg_catalog.pg_constraint WHERE conrelid='public.signal_labeling_calls'::regclass
      AND conname='jev_journal_bounds') AS journal_validated,
    EXISTS (SELECT FROM pg_catalog.pg_trigger WHERE tgrelid='public.import_batches'::regclass
      AND tgname='signal_pipeline_clock' AND tgenabled IN ('O','A')
      AND tgfoid=pg_catalog.to_regprocedure('public.signal_pipeline_clock_v1()')
      AND position('NEW.progress_record_count' IN pg_catalog.pg_get_functiondef(tgfoid)) > 0) AS measured_import,
    EXISTS (SELECT FROM pg_catalog.pg_attribute
      WHERE attrelid='public.signal_workspace_interpretation_insufficiency_decisions'::regclass
        AND attname='provenance' AND NOT attisdropped) AS decision_origin,
    position('signal-jev/' IN pg_catalog.pg_get_functiondef(
      'public.guard_signal_mass_labeling_jev_recovery_v1()'::regprocedure)) > 0 AS page_recovery,
    (SELECT count(*)::int FROM pg_catalog.pg_proc WHERE pronamespace='public'::regnamespace AND pronargs=0
      AND proname IN ('refresh_signal_mass_labeling_serving_text_v1','refresh_signal_mass_labeling_category_text_v1')) AS old_projection_functions`);
  checkLateMarkers({
    ...marker,
    source_settlement: marker.settlement_columns + Number(hasSettlementGuard(marker.import_seal)),
  }, through, files);
  check(marker.first_debit && marker.interpretations === (through >= "0344"));
  // The release branch can be ahead of the database. Compare both sides of
  // the declared cut and reject a partial application or an unknown marker.
  const triggers = new Set((await client.query(`SELECT t.tgname AS name
    FROM pg_catalog.pg_trigger t JOIN pg_catalog.pg_class c ON c.oid=t.tgrelid
    WHERE c.relnamespace='public'::regnamespace AND NOT t.tgisinternal AND t.tgenabled IN ('O','A')`
  )).rows.map(row => row.name));
  const { rows } = await client.query(`SELECT c.relname AS name FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relkind IN ('r','p') AND NOT c.relispartition ORDER BY c.relname`);
  check(rows.length > 0);
  const tables = new Set(rows.map(row => row.name));
  const indexes = new Set((await client.query(`SELECT c.relname AS name FROM pg_catalog.pg_index i
    JOIN pg_catalog.pg_class c ON c.oid=i.indexrelid WHERE c.relnamespace='public'::regnamespace
    AND i.indisvalid AND i.indisready`)).rows.map(row => row.name));
  for (const entry of markers) {
    const expected = entry.version <= through;
    if (entry.version === "0351") {
      check(marker.journal_columns === (expected ? 3 : 0) && (marker.journal_validated !== null) === expected);
    } else if (entry.version === "0359") {
      check((marker.journal_validated === true) === expected);
    } else if (entry.version === "0360") {
      check(marker.decision_origin === expected);
    } else if (entry.version === "0364") {
      check(marker.page_recovery === expected);
    } else if (entry.version === "0365") {
      check(marker.old_projection_functions === (expected ? 0 : 2));
    } else if (entry.version === "0362") {
      check(marker.measured_import === expected);
    } else {
      if (expected && !Object.hasOwn(lateMarkers, entry.version) &&
          entry.tables.length + entry.triggers.length + entry.indexes.length === 0)
        throw new Error("Missing release marker for " + entry.version);
    }
    check(entry.indexes.every(name => indexes.has(name) === expected));
    check(entry.tables.every(name => tables.has(name) === expected));
    check(entry.triggers.every(name => triggers.has(name) === expected));
  }
  return rows;
}

async function database(client, env) {
  const through = env.RELEASE_APPLIED_THROUGH;
  const rows = await verifyMigrationCut(client, through);
  const counts = [];
  for (const { name } of rows) {
    const result = await client.query("SELECT count(*)::text AS n FROM public." + identifier(name));
    const value = result.rows[0].n;
    check(/^\d+$/.test(value));
    counts.push({
      table: knownTables.has(name) ? name : alias(env.BACKUP_INVENTORY_KEY, "table", name),
      rows: value,
    });
  }
  return { counts, through, objects: await catalogue(client) };
}

async function digest(row, env, transport) {
  const url =
    env.SUPABASE_URL +
    "/storage/v1/object/authenticated/" +
    [row.bucket, ...row.name.split("/")].map(pathSegment).join("/");
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  const response = await transport(url, {
    method: "GET",
    redirect: "error",
    signal: AbortSignal.timeout(120000),
    headers: { apikey: key, Authorization: "Bearer " + key, "Accept-Encoding": "identity" },
  });
  check(
    response.status === 200 && response.body && !response.redirected && !response.headers.has("content-range"),
  );
  const hash = createHash("sha256");
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.byteLength;
    hash.update(chunk);
  }
  check(Number.isSafeInteger(size) && String(size) === row.bytes);
  return {
    object: alias(env.BACKUP_INVENTORY_KEY, "object", row.bucket, row.name),
    bytes: size,
    sha256: hash.digest("hex"),
  };
}

export async function inventory(client, env, transport = fetch) {
  checkTarget(env);
  const { counts, through, objects } = await snapshot(client, () => database(client, env));
  const buckets = new Map();
  for (const row of objects) {
    const bucket = alias(env.BACKUP_INVENTORY_KEY, "bucket", row.bucket);
    if (!buckets.has(bucket)) buckets.set(bucket, { bucket, bytes: 0, objects: [] });
    if (row.id === null) continue;
    const item = await digest(row, env, transport);
    const group = buckets.get(bucket);
    group.bytes += item.bytes;
    group.objects.push(item);
  }
  const after = await snapshot(client, () => catalogue(client));
  check(JSON.stringify(objects) === JSON.stringify(after));
  const storage = [...buckets.values()].sort((a, b) => a.bucket.localeCompare(b.bucket));
  for (const group of storage) group.objects.sort((a, b) => a.object.localeCompare(b.object));
  return {
    deployment: { studio: env.RELEASE_STUDIO_SHA, worker: env.RELEASE_WORKER_SHA, source: "operator" },
    migration: { through, source: "operator+catalog-marker" },
    counts,
    storage,
  };
}

cli(import.meta.url, async () => {
  const args = options();
  if (!args.execute)
    return console.log(
      "Plan: count public tables, check migration and deployment references, hash private storage. No connections.",
    );
  check(args.target === target);
  const env = process.env;
  const url = checkTarget(env);
  const { Client } = createRequire(new URL("../../infrastructure/db/package.json", import.meta.url))("pg");
  const client = new Client({
    connectionString: url.href,
    ssl: { rejectUnauthorized: true },
    connectionTimeoutMillis: 10000,
    options: "-c default_transaction_read_only=on",
  });
  client.on("error", () => {
    process.exitCode = 1;
  });
  await client.connect();
  try {
    const result = await inventory(client, env);
    check(!process.exitCode);
    console.log(JSON.stringify(result));
  } finally {
    await client.end();
  }
});
