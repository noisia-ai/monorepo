import pg from "pg";
import { readdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { getDatabaseSslConfig, requireRemoteDatabaseTarget } from "../seeds/connection.js";
import { requireEnv } from "../seeds/env.js";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1"]);

function requireLocalDatabase(databaseUrl: string) {
  const parsed = new URL(databaseUrl);
  const allowRemote = process.env.NOISIA_DB_SMOKE_ALLOW_REMOTE === "true";

  if (allowRemote || LOCAL_HOSTS.has(parsed.hostname)) {
    if (allowRemote && !LOCAL_HOSTS.has(parsed.hostname)) {
      requireRemoteDatabaseTarget(databaseUrl, "db:smoke:migrations");
    }
    return;
  }

  throw new Error(
    [
      "Refusing to run migration smoke against a non-local database.",
      `Host: ${parsed.hostname}`,
      "Use a disposable local Postgres with pgvector, or set NOISIA_DB_SMOKE_ALLOW_REMOTE=true only for an isolated throwaway database."
    ].join(" ")
  );
}

async function assertEmptySchema(client: pg.Client) {
  const resetSchema = process.env.NOISIA_DB_SMOKE_RESET_SCHEMA === "true";
  const result = await client.query<{ count: string }>(`
    select count(*)::text
    from information_schema.tables
    where table_schema = 'public'
      and table_type = 'BASE TABLE'
  `);
  const tableCount = Number(result.rows[0]?.count ?? "0");

  if (tableCount === 0) {
    return;
  }

  if (!resetSchema) {
    throw new Error(
      `Migration smoke requires an empty public schema. Found ${tableCount} table(s). Set NOISIA_DB_SMOKE_RESET_SCHEMA=true only for a disposable local database.`
    );
  }

  await client.query(`drop schema public cascade; create schema public;`);
}

async function assertPgVectorAvailable(client: pg.Client) {
  const result = await client.query<{ name: string; default_version: string | null }>(`
    select name, default_version
    from pg_available_extensions
    where name = 'vector'
  `);

  if (result.rowCount === 0) {
    throw new Error(
      "pgvector is not available in this Postgres. Use a pgvector-enabled local image/database before running migration smoke."
    );
  }
}

async function ensureDisposableSupabaseRoles(client: pg.Client, databaseUrl: string) {
  if (process.env.NOISIA_DB_SMOKE_EMULATE_SUPABASE_ROLES !== "true") return;
  if (!LOCAL_HOSTS.has(new URL(databaseUrl).hostname)
    || process.env.NOISIA_DB_SMOKE_RESET_SCHEMA !== "true") {
    throw new Error("Supabase role emulation is restricted to a disposable local smoke database.");
  }

  // Supabase supplies these database roles. The plain pgvector image used by
  // CI does not, while migration 0220 explicitly revokes their access.
  for (const role of ["anon", "authenticated", "service_role"]) {
    const existing = await client.query("select 1 from pg_roles where rolname = $1", [role]);
    if (existing.rowCount === 0) {
      await client.query(`create role ${pg.escapeIdentifier(role)} nologin`);
    }
  }
}

async function applyMigration(client: pg.Client, migrationPath: string) {
  const sql = await readFile(migrationPath, "utf8");

  // PostgreSQL requires one top-level command per concurrent build.
  if (migrationPath.endsWith("_concurrent.sql")) {
    if (!/^CREATE INDEX CONCURRENTLY IF NOT EXISTS [^;]+;\s*$/iu.test(sql)) throw Error("invalid_concurrent_migration");
    const index=/^CREATE INDEX CONCURRENTLY IF NOT EXISTS ([a-z_0-9]+) /iu.exec(sql)?.[1];
    if(!index)throw Error("invalid_concurrent_index_name");
    await client.query(sql);
    const checked=await client.query("SELECT indisvalid FROM pg_index WHERE indexrelid=to_regclass($1)",["public."+index]);
    if(!checked.rows[0]?.indisvalid)throw Error("invalid_concurrent_index:"+index);
    return;
  }
  await client.query("begin");
  try {
    await client.query(sql);
    await client.query("commit");
  } catch (error) {
    await client.query("rollback");
    throw error;
  }
}

async function verifyMfpReceiptGateBeforeDrop(client: pg.Client, migrationPath: string) {
  if (process.env.NOISIA_MFP_PG_CI !== "true") return;
  const {randomUUID}=await import("node:crypto");
  const {createMigratedLabelingFixture}=await import("../../../scripts/dev-corpus/migrated-labeling-fixture.js");
  const sql=await readFile(migrationPath,"utf8");
  await client.query("BEGIN");
  try {
    const f=await createMigratedLabelingFixture(client as unknown as pg.Pool,client as unknown as pg.PoolClient);
    const reserved=randomUUID();
    await client.query(`INSERT INTO signal_labeling_calls
      (id,run_id,workspace_id,provider,model,transport,custom_id,request_digest,request,inputs,
       status,reserved_micro_usd,budget_date,budget_timezone)
      VALUES($1,$2,$3,'anthropic','claude-sonnet-5-5','batch',$4,$5,'{}'::jsonb,'[]'::jsonb,
       'reserved',13,current_date,'UTC')`,
      [reserved,f.runId,f.workspaceId,`ci-${reserved}`,`sha256:${"6".repeat(64)}`]);
    await client.query("SAVEPOINT receipt_gate");
    // The reserved call has no raw body or verification mark and must not block 0254.
    await client.query(sql);
    await client.query("ROLLBACK TO SAVEPOINT receipt_gate");
    const submitted=randomUUID();
    await client.query(`INSERT INTO signal_labeling_calls
      (id,run_id,workspace_id,provider,model,transport,custom_id,request_digest,request,inputs,
       status,reserved_micro_usd,budget_date,budget_timezone,raw_body,raw_sha256,raw_storage_key)
      VALUES($1,$2,$3,'anthropic','claude-sonnet-5-5','batch',$4,$5,'{}'::jsonb,'[]'::jsonb,
       'submitted',47,current_date,'UTC','receipt',$6,$7)`,
      [submitted,f.runId,f.workspaceId,`ci-${submitted}`,`sha256:${"7".repeat(64)}`,
       `sha256:${"8".repeat(64)}`,`ci/${submitted}`]);
    await client.query("SAVEPOINT receipt_unverified");
    let rejected=false;
    try { await client.query(sql); } catch(error) {
      rejected=error instanceof Error && error.message.includes("signal_labeling_receipt_unverified");
    }
    await client.query("ROLLBACK TO SAVEPOINT receipt_unverified");
    if(!rejected) throw new Error("Unverified provider receipt passed 0254 gate");
    console.log("verified 0254: reserved without body passes; unverified body fails");
  } finally { await client.query("ROLLBACK"); }
}

async function verifySchema(client: pg.Client) {
  const requiredTables = [
    "engine_analyses",
    "engine_findings",
    "engine_pipeline_steps",
    "engine_cost_events",
    "query_packs",
    "mention_query_sources",
    "canonical_signals",
    "signal_observations",
    "signal_observation_evidence",
    "data_sources",
    "source_sync_runs",
    "report_periods",
    "signal_period_metrics",
    "marketing_moves",
    "chart_aggregates",
    "performance_records",
    "data_assets",
    "data_contracts",
    "data_quality_results",
    "brand_os_profiles",
    "brand_os_objectives",
    "brand_os_campaigns",
    "knowledge_chunks",
    "knowledge_assertions",
    "knowledge_assertion_review_events",
    "taxonomies",
    "taxonomy_terms",
    "tagging_rule_sets",
    "tagging_model_versions",
    "intelligence_entities",
    "record_entity_links",
    "record_tags",
    "record_feature_values",
    "lineage_edges",
    "analysis_artifacts",
    "analysis_evidence_groups",
    "analysis_evidence_links",
    "analysis_artifact_relations",
    "analysis_artifact_review_events",
    "published_output_artifacts",
    "metric_definitions",
    "semantic_models",
    "metric_materializations",
    "dashboard_data_refs",
    "signal_mention_attribution_review_events",
    "signal_population_policy_bundles",
    "signal_population_policy_entities",
    "signal_population_policy_compilations",
    "signal_governed_view_bindings",
    "signal_governed_view_binding_events",
    "signal_quality_policies",
    "signal_retention_policies",
    "signal_licensing_policies",
    "signal_licensing_policy_usages",
    "signal_provenance_policy_bindings",
    "signal_data_governance_policy_events",
    "signal_governed_view_population_derivations",
    "signal_data_governance_evaluations",
    "signal_data_governance_evaluation_items",
    "signal_data_governance_invalidations",
    "signal_acquisition_query_review_events",
    "signal_classification_operations",
    "signal_classification_events",
    "signal_labeling_function_versions",
    "signal_classification_approval_policies",
    "signal_classification_generations",
    "signal_classification_generation_items",
    "signal_classification_assignments",
    "signal_classification_gold_set_versions",
    "signal_classification_gold_items",
    "signal_classification_evaluations",
    "signal_classification_evaluation_slices",
    "signal_tagging_model_version_events",
    "signal_classification_projection_runs",
    "signal_semantic_context_generations",
    "signal_semantic_context_element_versions",
    "signal_semantic_context_events",
    "signal_semantic_context_proposal_runs",
    "signal_semantic_context_budget_reservations",
    "signal_semantic_context_proposal_outbox",
    "signal_semantic_context_proposal_run_events",
    "signal_semantic_context_proposal_revalidations"
  ];
  const requiredIndexes = [
    "idx_engine_analyses_corpus",
    "idx_engine_findings_analysis",
    "idx_engine_cost_events_analysis",
    "idx_query_packs_lens",
    "idx_mention_query_sources_corpus",
    "idx_canonical_signals_brand",
    "idx_signal_observations_corpus",
    "uq_signal_observation_signal_tb_analysis",
    "uq_signal_observation_signal_engine_analysis_window",
    "idx_report_periods_corpus_window",
    "idx_signal_period_metrics_corpus_period",
    "idx_marketing_moves_engine",
    "idx_chart_aggregates_lookup",
    "idx_performance_records_date",
    "idx_data_assets_scope",
    "idx_data_quality_results_asset",
    "idx_brand_os_profiles_scope",
    "idx_knowledge_chunks_source",
    "idx_taxonomies_scope",
    "idx_taxonomy_terms_taxonomy_parent",
    "idx_tagging_rule_sets_scope",
    "idx_intelligence_entities_scope",
    "idx_record_tags_subject",
    "idx_lineage_edges_source",
    "idx_analysis_artifacts_corpus_type",
    "idx_analysis_evidence_links_source",
    "idx_analysis_artifact_relations_source",
    "idx_published_output_artifacts_output",
    "idx_metric_materializations_lookup",
    "idx_dashboard_data_refs_corpus",
    "idx_signal_mention_semantic_eligible",
    "idx_signal_mention_attribution_review_events_assertion",
    "idx_signal_population_policy_bundles_workspace",
    "idx_signal_population_policy_entities_bundle",
    "uq_signal_population_policy_compilation_current",
    "idx_signal_population_policy_compilations_population",
    "uq_signal_governed_view_binding_current",
    "idx_signal_governed_view_binding_events_history",
    "idx_signal_quality_policies_workspace",
    "idx_signal_retention_policies_workspace",
    "idx_signal_licensing_policies_workspace",
    "idx_signal_licensing_policy_usages_workspace",
    "idx_signal_provenance_policy_bindings_source",
    "idx_signal_data_governance_policy_events_object",
    "idx_signal_governed_view_population_derivations_base",
    "idx_signal_data_governance_evaluations_population",
    "idx_signal_data_governance_evaluation_items_reason",
    "idx_signal_data_governance_invalidations_compilation",
    "idx_signal_classification_items_coverage",
    "idx_signal_classification_assignments_current",
    "uq_signal_classification_assignment_supersedes",
    "uq_signal_classification_generation_supersedes",
    "uq_record_tags_classification_assignment",
    "idx_import_batches_query_evidence",
    "idx_signal_semantic_context_generation_history",
    "idx_signal_semantic_context_element_current",
    "idx_signal_semantic_context_events_history",
    "idx_signal_semantic_context_proposal_run_status",
    "idx_signal_semantic_context_proposal_run_recovery",
    "idx_signal_semantic_context_proposal_outbox_claim",
    "idx_signal_semantic_context_proposal_events",
    "idx_signal_semantic_context_revalidation_history"
  ];

  const tables = await client.query<{ table_name: string }>(
    `
      select table_name
      from information_schema.tables
      where table_schema = 'public'
        and table_name = any($1::text[])
    `,
    [requiredTables]
  );
  const indexes = await client.query<{ indexname: string }>(
    `
      select indexname
      from pg_indexes
      where schemaname = 'public'
        and indexname = any($1::text[])
    `,
    [requiredIndexes]
  );

  const foundTables = new Set(tables.rows.map((row) => row.table_name));
  const foundIndexes = new Set(indexes.rows.map((row) => row.indexname));
  const missingTables = requiredTables.filter((table) => !foundTables.has(table));
  const missingIndexes = requiredIndexes.filter((index) => !foundIndexes.has(index));

  if (missingTables.length > 0 || missingIndexes.length > 0) {
    throw new Error(
      `Migration smoke verification failed: ${JSON.stringify({ missingTables, missingIndexes })}`
    );
  }

  return {
    requiredTables: requiredTables.length,
    requiredIndexes: requiredIndexes.length
  };
}

async function main() {
  const databaseUrl = requireEnv("DATABASE_URL");
  requireLocalDatabase(databaseUrl);

  const dbRoot = dirname(dirname(fileURLToPath(import.meta.url)));
  const migrationsDir = join(dbRoot, "migrations");
  const migrationFiles = (await readdir(migrationsDir))
    .filter((file) => /^\d{4}_.+\.sql$/.test(file))
    .sort();

  const client = new pg.Client({
    connectionString: databaseUrl,
    ssl: getDatabaseSslConfig()
  });

  await client.connect();
  try {
    await client.query(`set statement_timeout = '5min'`);
    await assertPgVectorAvailable(client);
    await assertEmptySchema(client);
    await ensureDisposableSupabaseRoles(client, databaseUrl);
    // Match Supabase/Railway installations where restricted functions call the
    // schema-qualified pgcrypto API. The disposable smoke reset removes this
    // schema, so rebuild it before replaying the numbered migrations.
    await client.query(`create schema if not exists extensions`);
    await client.query(`create extension if not exists pgcrypto with schema extensions`);
    await client.query(`set search_path = public, extensions, pg_temp`);
    const databaseName = decodeURIComponent(new URL(databaseUrl).pathname.replace(/^\//u, ""));
    if (!databaseName) throw new Error("Migration smoke requires an explicit disposable database name.");
    await client.query(`alter database ${pg.escapeIdentifier(databaseName)} set search_path = public, extensions, pg_temp`);

    for (const file of migrationFiles) {
      if (file === "0254_signal_labeling_receipt_verified_gate.sql") {
        await verifyMfpReceiptGateBeforeDrop(client, join(migrationsDir, file));
      }
      await applyMigration(client, join(migrationsDir, file));
      console.log(`applied ${file}`);
      // Check the live catalog before later migrations run. In the combined
      // checkout, 0404 replaces two triggers already present at 0402.
      if (process.env.NOISIA_MFP_PG_CI === "true" && process.env.GITHUB_ACTIONS === "true" &&
          new URL(databaseUrl).hostname === "127.0.0.1" && databaseName === "noisia_mfp_ci" &&
          (file === "0402_source_service.sql" || file === "0403_source_settlement.sql" ||
            file === "0404_signal_family_pages.sql" || file === "0405_daily_pause_privileges.sql")) {
        const {verifyMigrationCut} = await import(new URL("../../../scripts/release/backup.mjs", import.meta.url).href);
        await verifyMigrationCut(client, file.slice(0, 4));
        if (file === "0403_source_settlement.sql") {
          // Simulate an incomplete cut only on disposable CI. Preserve the real function definition.
          const { rejects } = await import("node:assert/strict");
          await client.query("BEGIN");
          try {
            await client.query("ALTER TABLE public.signal_monid_outputs RENAME COLUMN failures TO synthetic_missing_failures");
            await rejects(verifyMigrationCut(client, "0403"), /Release marker mismatch at 0403/);
          } finally {
            await client.query("ROLLBACK");
          }
          await verifyMigrationCut(client, "0403");
        }
        if (file === "0405_daily_pause_privileges.sql") {
          // Only the disposable migration database. Each grant is rolled back.
          const { rejects } = await import("node:assert/strict");
          for (const fn of ["signal_close_daily_pause", "signal_close_superseded_daily_pause"]) {
            for (const role of ["PUBLIC", "anon", "authenticated"]) {
              await client.query("BEGIN");
              try {
                await client.query(`GRANT EXECUTE ON FUNCTION public.${fn}() TO ${role}`);
                await rejects(verifyMigrationCut(client, "0405"), /Release marker mismatch at 0405/);
              } finally {
                await client.query("ROLLBACK");
              }
            }
          }
          await verifyMigrationCut(client, "0405");
          console.log("Verified six denied daily pause grants and restored the private cut");
        }
        console.log(`verified backup cut ${file.slice(0, 4)} with checkout through ${migrationFiles.at(-1)}`);
      }
    }

    const schema = await verifySchema(client);
    console.log(
      JSON.stringify(
        {
          ok: true,
          migrationsApplied: migrationFiles.length,
          ...schema
        },
        null,
        2
      )
    );
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
