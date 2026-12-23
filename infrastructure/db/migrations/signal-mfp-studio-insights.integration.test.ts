import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import type { Pool } from "pg";
import { createProcessingPolicyIdentitiesV1 } from "./signal-processing-policy.fixture";
import { normalizeSignalFilterV1, signalFiltersHashV1, SIGNAL_MONTHLY_INSIGHT_METRIC_GROUP_KEY } from "@noisia/query-engine";
import * as reads from "../studio-insights";
import * as terms from "../studio-topics-narratives";

test("monitoring, approved tags, lineage and editorial context bind a workspace before aggregation", {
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
    for (const table of ["mentions", "signal_taxonomy_profiles", "taxonomy_terms", "record_tags", "lineage_edges",
      "metric_materializations", "metric_interpretations", "brand_os_profiles", "brand_os_objectives"]) {
      await db.query(`CREATE TEMP TABLE ${table} ON COMMIT DROP AS TABLE public.${table} WITH NO DATA`);
    }
    await db.query("ALTER TABLE signal_taxonomy_profiles ADD PRIMARY KEY(id)");
    const workspace = { id: first.workspace_id, timezone: "UTC", subject: { type: "brand", id: first.brand_id } };
    const corpus = randomUUID();
    const scope = { workspace, mode: "legacy", visibleSource: "legacy_corpus" as const,
      legacyCorpus: { id: corpus }, population: null,
      descriptor: { policy_key: "operational-primary-brand", workspace_id: workspace.id, legacy_corpus_id: corpus } };
    const filter = normalizeSignalFilterV1({ date_range: { start: "2026-09-01", end: "2026-09-02" },
      timezone: "UTC", granularity: "day", dimensions: {} });
    const hash = signalFiltersHashV1(filter);
    const seed = async (owner: typeof first) => {
      const ids = [randomUUID(), randomUUID()], profile = randomUUID(), taxonomy = randomUUID(), term = randomUUID();
      await db.query(`INSERT INTO signal_taxonomy_profiles(id,workspace_id,kind,taxonomy_id,model_version_id,status)
        VALUES ($1,$2,'topic',$3,$1,'active')`, [profile, owner.workspace_id, taxonomy]);
      await db.query(`INSERT INTO taxonomy_terms(id,taxonomy_id,status,term_key,label) VALUES ($1,$2,'active','test','Synthetic')`,
        [term, taxonomy]);
      await db.query(`INSERT INTO lineage_edges(source_type,source_id,target_type,target_id,relation_type)
        VALUES ('signal_taxonomy_profile',$1,'taxonomy',$2,'binds')`, [profile, taxonomy]);
      await db.query(`INSERT INTO brand_os_profiles(id,brand_id,status) VALUES ($1,$2,'active')`, [profile, owner.brand_id]);
      await db.query("INSERT INTO brand_os_objectives(brand_os_profile_id,status) VALUES ($1,'active')", [profile]);
      await db.query(`INSERT INTO metric_materializations(workspace_id,study_corpus_id,metric_key,metric_version,
        filters_hash,computed_at,materialization_key,cache_scope)
        VALUES ($1,$2,'topic.volume',1,$3,now(),$4,'synthetic')`, [owner.workspace_id, corpus, hash, profile]);
      await db.query(`INSERT INTO metric_interpretations(workspace_id,study_corpus_id,metric_group_key,
        filters_hash,status,review_status,generated_by,content)
        VALUES ($1,$2,$3,$4,'fresh','approved','claude',$5::jsonb)`,
      [owner.workspace_id, corpus, SIGNAL_MONTHLY_INSIGHT_METRIC_GROUP_KEY, hash, JSON.stringify({ name: profile })]);
      for (const [i, id] of ids.entries()) {
        await db.query(`INSERT INTO mentions(id,canonical_mention_id,workspace_id,study_corpus_id,published_at,
          platform,resolved_platform,source_system,inclusion_status,text_clean,raw_metadata,sentiment_score)
          VALUES ($1,$1,$2,$3,$4,'synthetic','synthetic','internal','included','Synthetic','{}',0.5)`,
        [id, owner.workspace_id, corpus, "2026-09-0" + (i + 1)]);
        await db.query(`INSERT INTO record_tags(subject_type,subject_id,review_status,signal_taxonomy_profile_id,
          model_version_id,taxonomy_term_id) VALUES ('mention',$1,'approved',$2,$2,$3)`, [id, profile, term]);
      }
      return { ids, profile, term };
    };
    const own = await seed(first), other = await seed(second), outside = await seed(foreign);
    assert.deepEqual((await terms.loadActiveProfiles(db, workspace.id)).map(r => r.profile_id), [own.profile]);
    assert.equal((await terms.loadActiveTerm(db, workspace.id, "topic", "test"))?.term_id, own.term);
    const edges = await terms.loadGovernedEdges(db, workspace.id, [own.profile, other.profile, outside.profile]);
    assert.deepEqual(edges.map(e => e.source_id), [own.profile]);
    assert.deepEqual((await terms.loadMaterializationLineage(db, workspace, scope, hash, "topic.volume"))
      .map(r => r.materialization_key), [own.profile]);
    assert.equal((await terms.readTermSentiment(db, scope, filter)).rows[0]?.positive_mentions, 2);
    assert.equal((await terms.readTermSignals(db, scope, filter)).rows[0]?.positive_mentions, 2);
    assert.equal((await terms.readLineageSources(db, scope, filter)).rows[0]?.mention_count, 2);
    assert.equal((await reads.readMonthlyCoverage(db, workspace.id, { id: corpus })).rows[0]?.mentions, 2);
    assert.deepEqual((await reads.readConversationWindow(db, scope, filter)).rows.map(r => r.mentions), [1, 1]);
    assert.deepEqual((await reads.readConversationDrivers(db, scope, filter, scope)).rows.map(r => r.id), [...own.ids].sort());
    assert.deepEqual((await reads.readConversationHighlights(db, scope, filter, scope)).rows.map(r => r.id), [...own.ids].reverse());
    assert.deepEqual((await reads.readMonthlyPlatformMix(db, scope, filter)).rows, [{ key: "synthetic", value: 2 }]);
    const editorial = await reads.readInsightEditorial(db, { workspace, readScope: scope, filter });
    assert.deepEqual(editorial?.rows.map(r => r.content), [{ name: own.profile }]);
    assert.equal((await reads.readInsightContext(db, workspace, scope)).rows[0]?.objectives, 1);
    assert.equal((await reads.readInsightContext(db, workspace, { ...scope, visibleSource: "governed_population",
      population: { id: randomUUID(), version: 1, definition_hash: hash } })).rows[0]?.objectives, 1);
    assert.throws(() => reads.readConversationHighlights(db, scope, filter, {
      ...scope, workspace: { ...workspace, id: foreign.workspace_id }
    }), /workspace_scope_mismatch/);
  } finally {
    await db.query("ROLLBACK");
    db.release();
    await database.end();
  }
});
