import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import type { Pool } from "pg";
import { createProcessingPolicyIdentitiesV1 } from "./signal-processing-policy.fixture";
import {
  readLatestCompositeAnalyses, readPersistedIntelligence, readSignalSemanticContext,
  createGovernedPopulationSnapshot, loadAnalysisArtifactReviewHistory, loadTbAnalysisArtifactGraph
} from "../studio-studies";

test("study reads preserve ordering and reject unrelated owners, publications and embeddings", {
  skip: process.env.NOISIA_MFP_PG_CI !== "true"
}, async () => {
  const { openDatabase } = await import(new URL("../../../scripts/dev-corpus/guard.mjs", import.meta.url).href);
  const database: Pool = await openDatabase();
  const db = await database.connect();
  try {
    await db.query("BEGIN");
    // CI puts public before pg_temp. Resolve the synthetic relations only in this transaction.
    await db.query("SET LOCAL search_path = pg_temp, public, extensions");
    const { first, second, foreign, actors } = await createProcessingPolicyIdentitiesV1({ database, scoped: db });
    // Isolate historical rows, including deliberately inconsistent foreign keys.
    for (const table of ["mentions", "corpus_snapshot_mentions", "semantic_embeddings", "brand_knowledge_sources",
      "analysis_artifacts", "analysis_artifact_review_events", "published_output_artifacts", "engine_analyses",
      "tb_insights", "tb_action_studio", "tb_strategic_opportunities", "tb_open_signals"]) {
      await db.query(`CREATE TEMP TABLE ${table} ON COMMIT DROP AS TABLE public.${table} WITH NO DATA`);
    }
    const method = randomUUID();
    await db.query(`INSERT INTO methodologies(id,slug,name,version,status,manifest_yaml)
      VALUES ($1,$2,'Synthetic','1.0.0','active','{}')`, [method, "synthetic-" + method]);
    const seed = async (brand: string) => {
      const corpusId = randomUUID(), analysisId = randomUUID(), snapshotId = randomUUID(), outputId = randomUUID();
      await db.query(`INSERT INTO study_corpora(id,brand_id,name,methodology_id,methodology_version_at_creation,
        business_question,decision_to_inform,status) VALUES ($1,$2,'Synthetic',$3,'1.0.0','Q','D','corpus_approved')`,
      [corpusId, brand, method]);
      await db.query("INSERT INTO corpus_snapshots(id,study_corpus_id,label) VALUES ($1,$2,'Synthetic')", [snapshotId, corpusId]);
      await db.query(`INSERT INTO tb_analyses(id,study_corpus_id,snapshot_id,pipeline_version,methodology_version)
        VALUES ($1,$2,$3,'synthetic','1.0.0')`, [analysisId, corpusId, snapshotId]);
      await db.query(`INSERT INTO published_outputs(id,study_corpus_id,tb_analysis_id,brand_id,methodology_slug,title,status)
        VALUES ($1,$2,$3,$4,'synthetic','Synthetic','published')`, [outputId, corpusId, analysisId, brand]);
      const ids = [randomUUID(), randomUUID()];
      for (const [i, id] of ids.entries()) {
        await db.query(`INSERT INTO mentions(id,study_corpus_id,external_id,source_system,text_hash,text_clean,text_length,
          published_at,platform,resolved_platform,inclusion_status)
          VALUES ($1,$2,$3,'synthetic',$4,'Synthetic',9,$5,'synthetic','synthetic','included')`,
        [id, corpusId, id, String(i).repeat(64), "2026-09-0" + (i + 1)]);
        await db.query("INSERT INTO corpus_snapshot_mentions(snapshot_id,mention_id) VALUES ($1,$2)", [snapshotId, id]);
      }
      return { corpusId, analysisId, snapshotId, outputId, ids };
    };
    const own = await seed(first.brand_id);
    const other = await seed(second.brand_id), outside = await seed(foreign.brand_id);
    const vector = JSON.stringify(Array(1024).fill(1));
    for (const cut of [own, other, outside]) {
      for (const pos of [2, 1]) {
        const key = String(pos), artifact = randomUUID();
        await db.query(`INSERT INTO engine_analyses(id,study_corpus_id,methodology_slug,created_at)
          VALUES ($1,$2,'synthetic',$3)`, [cut.ids[pos - 1], cut.corpusId, "2026-01-0" + pos]);
        await db.query(`INSERT INTO analysis_artifacts(id,study_corpus_id,tb_analysis_id,artifact_key,position,revision)
          VALUES ($1,$2,$3,$4,$5,1)`, [artifact, cut.corpusId, cut.analysisId, key, pos]);
        await db.query(`INSERT INTO analysis_artifact_review_events(id,artifact_id,notes) VALUES ($1,$2,$3)`,
          [randomUUID(), artifact, key]);
        await db.query(`INSERT INTO published_output_artifacts(published_output_id,artifact_id,artifact_revision)
          VALUES ($1,$2,1)`, [cut.outputId, artifact]);
        for (const [table, column] of [["tb_insights", "position"], ["tb_action_studio", "priority_rank"],
          ["tb_strategic_opportunities", "position"], ["tb_open_signals", "position"]]) {
          await db.query(`INSERT INTO ${table}(tb_analysis_id,title,${column}) VALUES ($1,$2,$3)`,
            [cut.analysisId, key, pos]);
        }
      }
      await db.query(`INSERT INTO semantic_embeddings(study_corpus_id,mention_id,scope_type,embedding_model,embedding,chunk_text)
        VALUES ($1,$2,'mention','synthetic',$3,'Visible')`, [cut.corpusId, cut.ids[0], vector]);
    }
    await db.query(`INSERT INTO brand_knowledge_sources(id,brand_id) VALUES ($1,$2)`, [outside.outputId, foreign.brand_id]);
    await db.query(`INSERT INTO semantic_embeddings(study_corpus_id,source_id,scope_type,embedding_model,embedding,chunk_text)
      VALUES ($1,$2,'knowledge_source','synthetic',$3,'Hidden')`, [own.corpusId, outside.outputId, vector]);
    assert.deepEqual((await readLatestCompositeAnalyses(db, own.corpusId, ["synthetic"])).rows.map(r => r.engine_analysis_id),
      [own.ids[1]]);
    const graph = await loadTbAnalysisArtifactGraph(db, own);
    assert.deepEqual(graph.artifacts.map(a => a.artifact_key), ["1", "2"]);
    const artifactId = graph.artifacts[0]!.id;
    for (const cut of [own, other, outside]) {
      const ok = cut === own, corpusId = cut.corpusId;
      const rows = await readPersistedIntelligence(db, corpusId, own.analysisId);
      for (const result of Object.values(rows)) assert.deepEqual(result.rows.map(r => r.title), ok ? ["1", "2"] : []);
      assert.deepEqual((await loadAnalysisArtifactReviewHistory(db, { corpusId, artifactId })).map(r => r.notes), ok ? ["1"] : []);
      assert.equal((await loadTbAnalysisArtifactGraph(db, { ...own, corpusId })).artifacts.length, ok ? 2 : 0);
      assert.equal((await loadTbAnalysisArtifactGraph(db, { ...own, outputId: cut.outputId })).artifacts.length, ok ? 2 : 0);
      for (const live of [true, false]) {
        const result = await readSignalSemanticContext(db, {
          outputId: own.outputId, corpusId, embedding: vector, embeddingModel: "synthetic", limit: 10
        }, live);
        assert.deepEqual(result.rows.map(r => r.text), ok ? ["Visible"] : []);
      }
    }

    const snapshot = { corpusId: own.corpusId, label: "Synthetic", kind: "manual" as const, userId: actors.internal,
      brandId: first.brand_id, themeId: null };
    for (const owner of [second, foreign]) {
      await assert.rejects(createGovernedPopulationSnapshot(db, { ...snapshot, brandId: owner.brand_id }), /snapshot_scope_changed/);
    }
    // Execute the migrated procedure using the real workspace and a one-row synthetic population.
    for (const table of ["signal_workspace_corpora", "signal_population_memberships", "signal_mention_study_memberships",
      "corpus_snapshots"]) {
      await db.query(`CREATE TEMP TABLE ${table} ON COMMIT DROP AS TABLE public.${table} WITH NO DATA`);
    }
    await db.query("ALTER TABLE corpus_snapshots ALTER COLUMN id SET DEFAULT gen_random_uuid()");
    await db.query("INSERT INTO signal_workspace_corpora(workspace_id,study_corpus_id) VALUES ($1,$2)", [first.workspace_id, own.corpusId]);
    await db.query("UPDATE mentions SET workspace_id=$1, canonical_mention_id=id WHERE id=$2", [first.workspace_id, own.ids[0]]);
    await db.query(`INSERT INTO signal_population_memberships(population_id, workspace_id, mention_id, membership_status)
      SELECT population_id, workspace_id, $2, 'included' FROM signal_workspace_population_pointers
      WHERE workspace_id=$1 AND purpose='operational'`, [first.workspace_id, own.ids[0]]);
    const saved = await createGovernedPopulationSnapshot(db, snapshot);
    assert.equal(saved?.mention_count, 1);
    assert.deepEqual((await db.query("SELECT mention_id FROM corpus_snapshot_mentions WHERE snapshot_id=$1", [saved?.id])).rows,
      [{ mention_id: own.ids[0] }]);
  } finally {
    await db.query("ROLLBACK");
    db.release();
    await database.end();
  }
});
