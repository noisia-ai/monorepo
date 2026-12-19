import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";

// Use Studio's tsconfig (including its @ alias) when the MFP check runner starts at the root.
if (process.env.GITHUB_ACTIONS !== "true" || process.env.NOISIA_MFP_PG_CI !== "true")
  throw new Error("Studio benchmark requires disposable CI");
if (!process.argv.includes("--studio")) {
  execFileSync(process.execPath, ["--import", "tsx", resolve(process.argv[1]!), "--studio"], {
    stdio: "inherit",
    env: { ...process.env, TSX_TSCONFIG_PATH: resolve("apps/studio/tsconfig.json") },
  });
} else {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}

async function main() {
  const { openDatabase } = await import("./guard.mjs");
  // The guard already binds Studio to its verified pool. Limit that same pool
  // before importing Studio so every read sees the temporary tables, then close it once.
  const database=await openDatabase();
  database.options.max=1;
  try { await benchmark(1_000_000); }
  finally { await database.end(); }
}

async function benchmark(roots:number) {
  const { seed, processingBatch, addRoots, complete } = await import(
    "../../infrastructure/db/migrations/signal-import-finalization.synthetic.fixture"
  );
  const { grantSyntheticImportRights } = await import(
    "../../infrastructure/db/migrations/signal-client-workspace-entry.synthetic.fixture"
  );
  const { refreshRegistryFacets } = await import("../../infrastructure/db/signal-registry-facets");
  const { pool } = await import("../../apps/studio/src/lib/db");
  const { loadWorkspaceCorpusReadinessForActorV1 } = await import("../../apps/studio/src/lib/data-os/workspace-corpus-readiness");
  assert.equal(pool.options.max,1);
  const client = await pool.connect();
  let f: Awaited<ReturnType<typeof seed>>;
  try {
    await client.query("BEGIN");
    f = await seed(client);
    const batch = await processingBatch(client, f, "synthetic finalization", "initial.csv");
    await addRoots(client, f, batch, 1);
    assert.equal((await complete(client,batch,1)).rows[0].accepted,true);
    await grantSyntheticImportRights(client.query.bind(client),f.organization,f.workspace,f.actor,f.source);
    // Reuse real auth, readers, refresh, and one valid batch. Only the bulk input
    // relations are local copies. Keep this single session until both pages finish.
    await client.query("SET search_path=pg_temp,public,extensions; SET jit=off; SET work_mem='64MB'; SET statement_timeout='240s'");
    for (const table of ["mentions", "signal_provider_mention_observations", "signal_mention_import_memberships",
      "signal_mention_attributions", "import_batches"]) {
      await client.query(`CREATE TEMP TABLE ${table} AS SELECT * FROM public.${table} WITH NO DATA`);
    }
    await client.query(`INSERT INTO import_batches SELECT * FROM public.import_batches WHERE id=$1`, [batch.id]);
    await client.query("UPDATE import_batches SET record_count=$1,included_count=$1,provider_observation_projection_state='ready',provider_observation_count=$1",[roots]);
    await client.query(`INSERT INTO mentions(id,canonical_mention_id,workspace_id,data_source_id,source_file_id,
        source_system,text_hash,text_clean,text_length,published_at,platform,inclusion_status,quality_score)
      SELECT id,id,$1,$2,$3,'listening_csv',repeat('a',64),'Synthetic text',14,
        '2026-08-01 12:00:00.000123+00'::timestamptz,'web','included',7
      FROM (SELECT gen_random_uuid() AS id FROM generate_series(1,$4::int) n) inputs`,
      [f.workspace,f.source,batch.id,roots]);
    await client.query(`INSERT INTO signal_mention_import_memberships(workspace_id,data_source_id,import_batch_id,mention_id,ingestion_disposition)
        SELECT workspace_id,data_source_id,source_file_id,id,'included' FROM mentions;
      INSERT INTO signal_provider_mention_observations(id,workspace_id,data_source_id,import_batch_id,mention_id)
        SELECT id,workspace_id,data_source_id,source_file_id,id FROM mentions;
      INSERT INTO signal_mention_attributions(workspace_id,mention_id,data_source_id,import_batch_id,scope,entity_label,attribution_basis,is_current)
        SELECT workspace_id,id,data_source_id,source_file_id,'primary_brand','Synthetic','source_intent',true FROM mentions;
      CREATE UNIQUE INDEX ON mentions(id);
      CREATE INDEX ON mentions(workspace_id,canonical_mention_id);
      CREATE INDEX ON signal_mention_import_memberships(workspace_id,mention_id);
      CREATE INDEX ON signal_mention_import_memberships(import_batch_id,mention_id);
      CREATE INDEX ON signal_mention_attributions(workspace_id,mention_id);
      CREATE INDEX ON signal_provider_mention_observations(workspace_id,mention_id)`);
    const { readFileSync } = await import("node:fs");
    await client.query(readFileSync("infrastructure/db/migrations/0369_registry_keys_concurrent.sql","utf8")
      .replace("CONCURRENTLY ","").replace("public.mentions","pg_temp.mentions"));
    for (const table of ["mentions", "signal_provider_mention_observations", "signal_mention_import_memberships",
      "signal_mention_attributions", "import_batches"]) await client.query(`ANALYZE pg_temp.${table}`);
    const built = performance.now();
    assert.equal(await refreshRegistryFacets(client,f.workspace),true);
    console.log("REGISTRY_BUILD_MS",Math.round(performance.now()-built));
    await client.query("COMMIT");
  } finally { client.release(); }
  const signal=await import("../../apps/studio/src/lib/data-os/signal-workspace");
  const registry = await import("../../apps/studio/src/lib/data-os/signal-workspace-serving");
  const operators = await import("../../apps/studio/src/lib/data-os/signal-admin-mention-operator");
  const { parseSignalAnalyticsQueryParamsV1 } = await import("../../packages/query-engine/src/index");
  const actor = {
    id: f.actor,
    organizationId: f.organization,
    userType: "noisia_internal",
    primaryRole: "noisia_admin",
    status: "active",
  };
  const resolveWorkspace = async () => {
    const w = await signal.resolveSignalWorkspaceForUser(actor, { workspaceId: f.workspace });
    assert.ok(w);
    return w;
  };
  const ledger = async (cursor: string|null) => {
    const params = new URLSearchParams();
    const workspace = await resolveWorkspace();
    if (!params.has("start")) params.set("start", "2026-08-01");
    if (!params.has("end")) params.set("end", "2026-08-31");
    params.set("granularity", "day");
    params.set("compare", "none");
    params.set("timezone", workspace.timezone);
    const { filter } = parseSignalAnalyticsQueryParamsV1(params);
    const elapsed = async <T>(label: string, job: Promise<T>) => {
      const start = performance.now();
      const value = await job;
      console.log("STUDIO_LEDGER", label, Math.round(performance.now() - start));
      return value;
    };
    const [page,facets] = await Promise.all([
      elapsed(
        "page",
        registry.loadSignalWorkspaceCanonicalMentionsV1({
          workspace,
          filter,
          limit: 50,
          offset: 0,
          cursor,
          sort: { field: "published", direction: "desc" },
          isInternalUser: true,
        }),
      ),
      elapsed("facets", operators.loadSignalAdminMentionOperatorFacetsV1({ workspaceId: f.workspace })),
    ]);
    assert.deepEqual(facets.facets.provenance_source?.map(item=>item.count),[roots]);
    assert.equal(page.records.length, 50);
    assert.ok(page.records.every(r => r.attribution.length > 0), "hydration retains source attribution");
    assert.equal(page.total_count, roots);
    const summaries = await operators.loadSignalAdminMentionOperatorSummariesV1({
      workspaceId: f.workspace,
      mentionIds: page.records.map((r) => r.subject_id),
    });
    assert.equal(summaries.size, page.records.length);
    return page;
  };

  const measure = async <T>(label:string, ceiling:number, job:()=>Promise<T>) => {
    const start = performance.now();
    const value = await job();
    const ms = performance.now()-start;
    console.log("REGISTRY_MILLION", label, Math.round(ms));
    assert.ok(ms<=ceiling, label+" exceeded "+ceiling+" ms");
    return value;
  };
  const summary = await measure("readiness",500,()=>loadWorkspaceCorpusReadinessForActorV1({
    workspaceId:f.workspace, actorUserId:f.actor,
  }));
  assert.equal(summary.records_read,roots);
  assert.equal(summary.projection.linked_roots,roots);
  const first = await measure("first",800,()=>ledger(null));
  assert.ok(first.page.next_cursor);
  const next = await measure("next",800,()=>ledger(first.page.next_cursor));
  const keys = [...first.records,...next.records].map(row=>row.subject_id);
  assert.equal(new Set(keys).size,100);
  assert.deepEqual(keys,[...keys].sort().reverse());
  // An activated policy is immutable. Retiring it is a real, permitted transition.
  assert.equal(summary.eligibility.rights_eligible_roots,roots);
  const retired = await pool.query(`UPDATE signal_retention_policies
    SET status='retired',effective_to=clock_timestamp(),updated_at=clock_timestamp()
    WHERE workspace_id=$1 AND status='active'`,[f.workspace]);
  assert.equal(retired.rowCount,1);
  assert.equal((await pool.query("SELECT revision>built_revision AS stale FROM public.signal_registry_facets WHERE workspace_id=$1",[f.workspace])).rows[0].stale,true);
  const after = await loadWorkspaceCorpusReadinessForActorV1({workspaceId:f.workspace, actorUserId:f.actor});
  assert.equal(after.eligibility.rights_eligible_roots,0);
  assert.equal(after.eligibility.rights_blocked_roots,roots);
  console.log("REGISTRY_RETIRED",after.eligibility.rights_blocked_roots);
}
