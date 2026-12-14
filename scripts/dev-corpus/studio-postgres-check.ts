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
  const { seed, processingBatch, addRoots, complete } = await import(
    "../../infrastructure/db/migrations/signal-import-finalization.synthetic.fixture"
  );
  const { grantSyntheticImportRights } = await import(
    "../../infrastructure/db/migrations/signal-client-workspace-entry.synthetic.fixture"
  );
  const db = await openDatabase();
  async function populate() {
    const client = await db.connect();
    try {
      await client.query("BEGIN");
      const f = await seed(client);
      await client.query(
        `INSERT INTO brand_os_profiles(organization_id,brand_id,name,status,version,metadata)
        VALUES ($1,$2,'Synthetic profile','active',1,jsonb_build_object('snapshot_hash','sha256:'||repeat('a',64)))`,
        [f.organization, f.brand],
      );
      const batch = await processingBatch(client, f, "synthetic finalization", "studio.csv");
      await addRoots(client, f, batch, 100_000);
      assert.equal((await complete(client, batch, 100_000)).rows[0].accepted, true);
      await grantSyntheticImportRights(
        client.query.bind(client),
        f.organization,
        f.workspace,
        f.actor,
        f.source,
      );
      await client.query("COMMIT");
      return f;
    } finally {
      client.release();
      await db.end();
    }
  }
  // Last check in the disposable job. Separate connections must see the same committed cut.
  const f = await populate();
  delete globalThis.noisiaStudioPgPool;
  const { pool } = await import("../../apps/studio/src/lib/db");
  const admin = await import("../../apps/studio/src/lib/data/admin-workspace");
  const brand = await import("../../apps/studio/src/lib/data/app-brand");
  const studies = await import("../../infrastructure/db/signal-study");
  const analysis = await import("../../apps/studio/src/lib/data-os/signal-workspace-analysis");
  const sources = await import("../../apps/studio/src/lib/data-os/workspace-manual-import-setup");
  const signal = await import("../../apps/studio/src/lib/data-os/signal-workspace");
  const releases = await import("../../apps/studio/src/lib/data-os/signal-strategic-releases");
  const monitoring = await import("../../apps/studio/src/lib/data-os/signal-workspace-topics-native");
  const mentions = await import("../../apps/studio/src/lib/data-os/signal-workspace-mentions-native");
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
  const slug = "brand-" + f.brand.slice(0, 8);
  const scope = {
    workspace_id: f.workspace,
    actor_user_id: f.actor,
    imported_fallback: true,
    timezone: "UTC",
    team: true,
  };
  const resolveWorkspace = async () => {
    const w = await signal.resolveSignalWorkspaceForUser(actor, { workspaceId: f.workspace });
    assert.ok(w);
    return w;
  };
  const frame = async () => {
    const w = await resolveWorkspace();
    await Promise.all([
      signal.listSignalWorkspaceOptionsForUser(actor),
      releases.loadSignalStrategicReleasesV1(w, true),
    ]);
  };
  const overview = async () => {
    const started = performance.now();
    const workspace = await admin.getAdminBrandWorkspace(actor, f.brand);
    assert.ok(workspace);
    console.log("STUDIO_HEADER", Math.round(performance.now() - started));
    assert.equal(workspace.summary.corpus?.received_unique_roots, 100_000);
    assert.equal(workspace.sources.length, 1);
    assert.equal(workspace.imports.length, 1);
    assert.deepEqual(workspace.resources, { aliases: 0, competitors: 0, knowledge: 0 });
    await analysis.loadOverviewAnalysis({ workspaceId: f.workspace, actorUserId: f.actor, received: true });
  };
  const ledger = async (params: URLSearchParams) => {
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
    const [page] = await Promise.all([
      elapsed(
        "page",
        registry.loadSignalWorkspaceCanonicalMentionsV1({
          workspace,
          filter,
          limit: 50,
          offset: 0,
          cursor: null,
          sort: { field: "published", direction: "desc" },
          isInternalUser: true,
        }),
      ),
      elapsed("facets", operators.loadSignalAdminMentionOperatorFacetsV1({ workspaceId: f.workspace })),
    ]);
    await operators.loadSignalAdminMentionOperatorSummariesV1({
      workspaceId: f.workspace,
      mentionIds: page.records.map((r) => r.subject_id),
    });
  };
  const read = {
    overview,
    monitoring: async (params: URLSearchParams) =>
      assert.ok(await monitoring.loadNativeSignalTopicsPageV1(scope, params, { surface: "monitoring" })),
    mentions: async (params: URLSearchParams) => {
      const result = await mentions.loadNativeSignalMentionsV1(scope, params);
      assert.ok(result && result.records.length > 0, "expected a visible page");
    },
    registry: ledger,
    sources: async () => {
      assert.ok(await admin.getAdminBrandWorkspaceIdentity(actor, f.brand));
      await sources.loadWorkspaceManualImportSetupProductV1({
        workspace: await resolveWorkspace(),
        actor,
        access: "manual-import",
      });
    },
    deliverables: async (params: URLSearchParams) => {
      assert.ok(
        await monitoring.loadNativeSignalTopicsPageV1(scope, params, { defer_mass_inspection: true }),
      );
      await studies.readSignalStudiesV1({
        database: pool,
        workspace_id: f.workspace,
        actor_user_id: f.actor,
      });
    },
  };
  type Screen = keyof typeof read;
  const open = async (name: Screen) => {
    const access = () => brand.loadAppBrandForUser(actor, slug);
    assert.ok(await access());
    // Outside RSC there is no React cache dispatcher. Count one shared
    // page/layout read, but keep the separate API permission checks.
    if (!["overview", "registry", "sources"].includes(name)) await frame();
    if (name === "registry") assert.ok(await admin.getAdminBrandRegistryHeader(actor, f.brand));
    await read[name](new URLSearchParams());
  };
  let queries = 0,
    queued = 0;
  let pageQuery: { text: string; values: unknown[] } | undefined;
  pool.on("connect", (client) => {
    const query = client.query;
    client.query = function (...args: unknown[]) {
      queries++;
      if (typeof args[0] === "string" && args[0].includes("WITH scoped_mentions AS MATERIALIZED") && !pageQuery)
        pageQuery = { text: args[0], values: args[1] as unknown[] };
      return Reflect.apply(query, client, args);
    } as typeof query;
  });
  pool.on("acquire", () => {
    queued = Math.max(queued, pool.waitingCount);
  });
  async function measure(name: string, phase: string, action: () => Promise<unknown>) {
    const start = performance.now();
    queries = queued = 0;
    await action();
    console.log(
      "STUDIO_READ",
      name,
      phase,
      JSON.stringify({ ms: Math.round(performance.now() - start), queries, queued }),
    );
  }
  try {
    const { liveRegistryFacets, readRegistryFacets } = await import(
      "../../infrastructure/db/signal-registry-facets"
    );
    const { refreshQueuedTopicFacts } = await import("../../infrastructure/db/signal-topic-refresh");
    const before = await liveRegistryFacets(pool, f.workspace);
    assert.ok(before.some((row) => row.count === 100_000));
    await refreshQueuedTopicFacts(pool, f.workspace);
    assert.deepEqual(await readRegistryFacets(pool, f.workspace), before);
    const probe = await pool.connect();
    try {
      await probe.query("BEGIN");
      await probe.query("UPDATE data_sources SET name='Changed' WHERE id=$1", [f.source]);
      const dirty = (
        await probe.query(
          "SELECT revision>built_revision AS dirty FROM signal_registry_facets WHERE workspace_id=$1",
          [f.workspace],
        )
      ).rows[0];
      assert.equal(dirty.dirty, true);
      assert.ok((await readRegistryFacets(probe, f.workspace)).some((row) => row.label === "Changed"));
    } finally {
      await probe.query("ROLLBACK");
      probe.release();
    }
    for (const name of Object.keys(read) as Screen[]) {
      await measure(name, "first", () => open(name));
      await measure(name, "warm", () => open(name));
      if (["monitoring", "mentions", "registry"].includes(name)) {
        const range =
          name === "registry" ? "start=2026-08-01&end=2026-08-02" : "date_from=2026-08-01&date_to=2026-08-02";
        await measure(name, "filter", () => read[name](new URLSearchParams(range)));
      }
    }
    if (pageQuery) {
      const { withRegistryPage } = await import("../../infrastructure/db/signal-registry-facets");
      const {text,values}=pageQuery;
      await withRegistryPage(pool, async client => {
        const plan = await client.query("EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON) "+text, values);
        function scan(node: any) {
          if (node["Actual Total Time"] * node["Actual Loops"] > 60)
            console.log("STUDIO_PLAN",node["Node Type"],node["Relation Name"],node["Actual Total Time"],node["Actual Rows"],node["Actual Loops"]);
          node.Plans?.forEach(scan);
        }
        scan(plan.rows[0]["QUERY PLAN"][0].Plan);
      });
    }
    await measure("pool", "parallel", () =>
      Promise.all(Array.from({ length: 20 }, () => brand.loadAppBrandForUser(actor, slug))),
    );
    assert.equal(queued, 0);
    const screens = Object.keys(read) as Screen[];
    await measure("mixed", "parallel", () =>
      Promise.all(Array.from({ length: 20 }, (_, i) => open(screens[i % screens.length]!))),
    );
    assert.equal(pool.waitingCount, 0);
    assert.equal(pool.idleCount, pool.totalCount);
  } finally {
    await pool.end();
  }
}
