import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import type { Pool } from "pg";
import { createProcessingPolicyIdentitiesV1 } from "./signal-processing-policy.fixture";
import { beginLegacyFixtureV1 } from "./signal-mfp-legacy-workspace.synthetic.fixture";
import { runMonthlyCutBackfill } from "../studio-monthly-cut";
import { persistTbSignalObservations } from "../studio-tb-observations";

test("observation writes keep evidence, order and retries scoped to the authorized study", {
  skip: process.env.NOISIA_MFP_PG_CI !== "true"
}, async () => {
  const { openDatabase } = await import(new URL("../../../scripts/dev-corpus/guard.mjs", import.meta.url).href);
  const database: Pool = await openDatabase();
  const db = await database.connect();
  try {
    const { transaction, stack } = await beginLegacyFixtureV1(db);
    const pool = transaction.database;
    // CI puts public before pg_temp. Resolve the synthetic relations only in this transaction.
    await db.query("SET LOCAL search_path = pg_temp, public, extensions");
    const { first, second, foreign, actors } = await createProcessingPolicyIdentitiesV1({ database, scoped: db });
    await db.query(`CREATE TEMP TABLE mentions ON COMMIT DROP AS TABLE public.mentions WITH NO DATA;
      ALTER TABLE mentions ADD PRIMARY KEY(id);
      CREATE TEMP TABLE corpus_snapshot_mentions ON COMMIT DROP AS TABLE public.corpus_snapshot_mentions WITH NO DATA`);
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
    // Use the actual conflict indexes but isolate historical citations and deliberately invalid links.
    for (const table of ["canonical_signals", "signal_observations", "signal_observation_evidence"]) {
      await db.query(`CREATE TEMP TABLE ${table} (LIKE public.${table} INCLUDING DEFAULTS INCLUDING INDEXES) ON COMMIT DROP`);
    }
    for (const table of ["tb_findings", "tb_finding_citations", "mention_query_sources"]) {
      await db.query(`CREATE TEMP TABLE ${table} ON COMMIT DROP AS TABLE public.${table} WITH NO DATA`);
    }
    await db.query("ALTER TABLE tb_findings ADD PRIMARY KEY(id)");
    await db.query("UPDATE mentions SET text_clean='recomiendo'");
    const finding = randomUUID();
    await db.query(`INSERT INTO tb_findings(id,tb_analysis_id,finding_id,polarity,layer,nombre_comercial,frecuencia)
      VALUES ($1,$2,'synthetic','trigger','functional','Synthetic',2)`, [finding, own.analysisId]);
    for (const [pos, id] of [own.ids[1], outside.ids[0], own.ids[0]].entries()) {
      await db.query(`INSERT INTO tb_finding_citations(id,finding_id,mention_id,is_protagonist,position)
        VALUES ($1,$2,$3,false,$4)`, [randomUUID(), finding, id, pos]);
    }
    const monthly = { outputId: own.outputId, corpusId: own.corpusId, dateFrom: "2026-09-01", dateTo: "2026-09-30" };
    const tb = { tbAnalysisId: own.analysisId, corpusId: own.corpusId, publishedOutputId: own.outputId };
    for (const cut of [other, outside]) {
      await assert.rejects(runMonthlyCutBackfill(pool, { ...monthly, outputId: cut.outputId }), /not found/);
      await assert.rejects(runMonthlyCutBackfill(pool, { ...monthly, targetCorpusId: cut.corpusId }), /outside/);
      assert.equal((await persistTbSignalObservations(pool, { ...tb, publishedOutputId: cut.outputId })).status, "skipped");
      assert.equal((await persistTbSignalObservations(pool, { ...tb, corpusId: cut.corpusId })).status, "skipped");
    }
    assert.equal((await db.query("SELECT id FROM canonical_signals")).rowCount, 0);
    // Force the last write to fail after the canonical signal and observation already exist.
    await db.query("ALTER TABLE signal_observation_evidence ADD CONSTRAINT synthetic_failure CHECK (false)");
    await assert.rejects(runMonthlyCutBackfill(pool, monthly), /synthetic_failure/);
    await assert.rejects(persistTbSignalObservations(pool, tb), /synthetic_failure/);
    assert.equal(stack.length, 0);
    assert.equal((await db.query("SELECT id FROM canonical_signals")).rowCount, 0);
    assert.equal((await db.query("SELECT id FROM signal_observations")).rowCount, 0);
    await db.query("ALTER TABLE signal_observation_evidence DROP CONSTRAINT synthetic_failure");
    for (let attempt = 0; attempt < 2; attempt++) {
      const cut = await runMonthlyCutBackfill(pool, monthly);
      assert.equal(cut.totalMentions, 2);
      assert.deepEqual(cut.groups.map(g => g.mentionIds), [[own.ids[1], own.ids[0]]]);
      const result = await persistTbSignalObservations(pool, tb);
      assert.equal(result.evidence, 2);
      const rows = await db.query(`SELECT e.mention_id FROM signal_observation_evidence e
        JOIN signal_observations so ON so.id = e.signal_observation_id WHERE so.tb_analysis_id = $1 ORDER BY e.position`,
      [own.analysisId]);
      assert.deepEqual(rows.rows.map(r => r.mention_id), [own.ids[1], own.ids[0]]);
      assert.equal((await db.query("SELECT id FROM signal_observations")).rowCount, 2);
      assert.deepEqual((await db.query("SELECT study_corpus_id FROM mention_query_sources")).rows.map(r => r.study_corpus_id),
        [own.corpusId, own.corpusId]);
    }
  } finally {
    await db.query("ROLLBACK");
    db.release();
    await database.end();
  }
});
