import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import type { Pool } from "pg";
import { createProcessingPolicyIdentitiesV1 } from "./signal-processing-policy.fixture";
import { normalizeSignalFilterV1, signalMetricDefinitionV1 } from "@noisia/query-engine";
import * as store from "../studio-workspace-serving";
import { governedBindings } from "../studio-governed-bindings";
import { readPopulationComparison, readGovernedMentionPage } from "../studio-population";

test("legacy and governed reads keep canonical ids, membership, metrics and bindings inside their workspace", {
  skip: process.env.NOISIA_MFP_PG_CI !== "true"
}, async () => {
  const { openDatabase } = await import(new URL("../../../scripts/dev-corpus/guard.mjs", import.meta.url).href);
  const database: Pool = await openDatabase();
  const db = await database.connect();
  try {
    await db.query("BEGIN");
    // CI puts public before pg_temp. Resolve the synthetic relations only in this transaction.
    await db.query("SET LOCAL search_path = pg_temp, public, extensions");
    const { first, second, foreign } = await createProcessingPolicyIdentitiesV1({ database, scoped: db });
    await db.query(`CREATE TEMP TABLE mentions ON COMMIT DROP AS TABLE public.mentions WITH NO DATA;
      CREATE TEMP TABLE signal_population_memberships ON COMMIT DROP AS TABLE public.signal_population_memberships WITH NO DATA`);
    const workspace = { id: first.workspace_id, timezone: "UTC" };
    const corpus = randomUUID(), population = { id: randomUUID() };
    const scope = { workspace, mode: "legacy", visibleSource: "legacy_corpus" as const,
      legacyCorpus: { id: corpus }, population: null,
      descriptor: { policy_key: "operational-primary-brand", workspace_id: workspace.id, legacy_corpus_id: corpus } };
    const filter = normalizeSignalFilterV1({ date_range: { start: "2026-09-01", end: "2026-09-30" },
      timezone: "UTC", granularity: "day", dimensions: {} });
    const ids = [randomUUID(), randomUUID()];
    for (const [i, id] of ids.entries()) {
      await db.query(`INSERT INTO mentions(id,canonical_mention_id,workspace_id,study_corpus_id,published_at,
        platform,resolved_platform,source_system,inclusion_status,text_clean,raw_metadata)
        VALUES ($1,$1,$2,$3,$4,'synthetic','synthetic','internal','included','Synthetic','{}')`,
      [id,workspace.id,corpus,"2026-09-0" + (i + 1)]);
      await db.query(`INSERT INTO signal_population_memberships(population_id,workspace_id,mention_id,membership_status)
        VALUES ($1,$2,$3,'included')`, [population.id,workspace.id,id]);
    }
    const bindings = governedBindings(async () => db);
    const lookup = { moduleKey: "mentions" as const, viewKey: "brand" as const };
    const page = { workspace, populationId: population.id, filter, offset: 0, limit: 5,
      sort: { field: "published" as const, direction: "asc" as const } };
    assert.deepEqual(await readGovernedMentionPage(db, page), { ids, has_next: false, total_count: 2 });
    const comparison = await readPopulationComparison(db, workspace, population, scope.legacyCorpus);
    assert.equal(comparison[1].rows[0]?.included, 2);
    assert.equal((await store.readWorkspaceBootstrap(db, scope))[0].rows[0]?.mentions, 2);
    const facets = await store.readWorkspaceFacets(db, scope, filter, false);
    assert.ok(facets.result.rows.some(x => x.dimension === "platform" && x.count === 2));
    assert.ok(!facets.result.rows.some(x => x.dimension === "source_type"));
    const hash = facets.filtersHash;
    const metric = signalMetricDefinitionV1("conversation.volume", 1);
    assert.ok(metric);
    assert.deepEqual((await store.readMetricStates(db, scope, hash)).states.rows, []);
    assert.deepEqual((await store.readInterpretations(db, scope, hash, false)).rows, []);
    assert.deepEqual((await store.readWorkspaceLineage(db, scope, hash)).rows, []);
    assert.deepEqual((await store.readStoredMaterialization(db, scope, filter, metric.key, metric.version)).rows, []);
    const [computed] = await store.readLiveMaterialization(db, scope, filter, metric);
    assert.ok(computed.rows.length > 0);
    assert.equal((await store.readCanonicalMention(db, workspace, ids[0]!)).rows[0]?.canonical_mention_id, ids[0]);
    assert.equal((await store.readScopedMention(db, scope, ids[0]!)).rows[0]?.canonical_mention_id, ids[0]);
    // Provisioning creates one operational population per workspace, even
    // before anybody imports mentions or publishes a governed binding.
    const ownBridge = await bindings.loadOperationalBrandBridge(workspace.id);
    assert.equal(ownBridge?.workspace_id, workspace.id);
    assert.equal(await bindings.loadOperationalBrandBridge(randomUUID()), null);
    for (const other of [second, foreign]) {
      const wrong = { ...workspace, id: other.workspace_id };
      assert.equal(await bindings.loadCurrentBinding({ ...lookup, workspaceId: wrong.id }), null);
      const bridge = await bindings.loadOperationalBrandBridge(wrong.id);
      const pointer = await db.query(`SELECT population_id FROM signal_workspace_population_pointers
        WHERE workspace_id = $1 AND purpose = 'operational'`, [wrong.id]);
      assert.equal(bridge?.workspace_id, wrong.id);
      assert.equal(bridge?.population_id, pointer.rows[0].population_id);
      assert.notEqual(bridge?.population_id, ownBridge?.population_id);
      assert.deepEqual((await readGovernedMentionPage(db, { ...page, workspace: wrong })).ids, []);
      assert.equal((await readPopulationComparison(db, wrong, population, null))[1].rows[0]?.included, 0);
      assert.deepEqual((await store.readCanonicalMention(db, wrong, ids[0]!)).rows, []);
      const mixed = { ...scope, workspace: wrong };
      for (const read of [
        () => store.readScopedMention(db, mixed, ids[0]!),
        () => store.readWorkspaceBootstrap(db, mixed),
        () => store.readWorkspaceFacets(db, mixed, filter, false),
        () => store.readMetricStates(db, mixed, hash),
        () => store.readInterpretations(db, mixed, hash, false),
        () => store.readWorkspaceLineage(db, mixed, hash),
        () => store.readStoredMaterialization(db, mixed, filter, metric.key, metric.version),
        () => store.readLiveMaterialization(db, mixed, filter, metric)
      ]) await assert.rejects(async () => { await read(); }, /scope does not match/);
    }
  } finally {
    await db.query("ROLLBACK");
    db.release();
    await database.end();
  }
});
