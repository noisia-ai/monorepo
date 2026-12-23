import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import type { Pool } from "pg";
import { createProcessingPolicyIdentitiesV1 } from "./signal-processing-policy.fixture";
import {
  readSignalHistory, readComposerCandidates, readComposerEditorial,
  readComposerCoverage, readComposerEngines, saveComposerDraft
} from "../studio-composer";

test("composer and history apply publication scope before and after ranking, including drafts", {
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
    for (const table of ["canonical_signals", "signal_observations", "signal_observation_evidence", "engine_analyses",
      "corpus_entities", "import_batches", "query_packs"]) {
      await db.query(`CREATE TEMP TABLE ${table} ON COMMIT DROP AS TABLE public.${table} WITH NO DATA`);
    }
    await db.query("ALTER TABLE canonical_signals ADD PRIMARY KEY(id)");
    for (const [cut, owner] of [[own, first], [other, second], [outside, foreign]] as const) {
      await db.query(`INSERT INTO canonical_signals(id,organization_id,brand_id,study_corpus_id,canonical_title,status)
        VALUES ($1,$2,$3,$4,'Synthetic','active')`, [cut.analysisId, owner.organization_id, owner.brand_id, cut.corpusId]);
      await db.query(`INSERT INTO engine_analyses(id,study_corpus_id,methodology_slug)
        VALUES ($1,$2,'synthetic')`, [cut.analysisId, cut.corpusId]);
      await db.query(`INSERT INTO corpus_entities(id,study_corpus_id,status) VALUES ($1,$2,'active')`, [cut.analysisId, cut.corpusId]);
      await db.query(`INSERT INTO query_packs(id,study_corpus_id) VALUES ($1,$2)`, [cut.analysisId, cut.corpusId]);
      await db.query(`INSERT INTO import_batches(query_pack_id,study_corpus_id) VALUES ($1,$2)`, [cut.analysisId, cut.corpusId]);
      for (const [i, id] of cut.ids.entries()) {
        await db.query(`INSERT INTO signal_observations(id,canonical_signal_id,study_corpus_id,published_output_id,
          window_start,window_end,frequency) VALUES ($1,$2,$3,$4,$5,$5,$6)`,
        [id, cut.analysisId, cut.corpusId, cut.outputId, "2026-09-0" + (i + 1), i + 1]);
      }
    }
    // A foreign row even points at our canonical signal. It must not win latest or appear in the expansion.
    await db.query(`INSERT INTO signal_observations(id,canonical_signal_id,study_corpus_id,window_start,window_end,frequency)
      VALUES ($1,$2,$3,'2026-09-03','2026-09-03',900)`, [randomUUID(), own.analysisId, outside.corpusId]);
    for (const id of [outside.ids[0], own.ids[0]]) {
      await db.query(`INSERT INTO signal_observation_evidence(signal_observation_id,mention_id,quote)
        VALUES ($1,$2,'Synthetic')`, [own.ids[1], id]);
    }
    const output = { id: own.outputId, studyCorpusId: own.corpusId, baseCorpusId: outside.corpusId,
      brandId: first.brand_id, themeId: null };
    const filter = { signalType: "", methodology: "", dateFrom: "", dateTo: "", limit: 5 };
    const history = await readSignalHistory(db, output, filter);
    assert.deepEqual(history.rows.map(r => [r.observation_id, r.evidence_count]), [[own.ids[0], 0], [own.ids[1], 1]]);
    assert.deepEqual((await readComposerCandidates(db, output, "", "")).rows.map(r => [r.observation_id, r.evidence_count]),
      [[own.ids[1], 1]]);
    assert.deepEqual((await readComposerCandidates(db, output, "", "2026-09-01")).rows.map(r => r.observation_id), [own.ids[0]]);
    assert.deepEqual((await readComposerEngines(db, own.corpusId, ["synthetic"])).rows.map(r => r.id), [own.analysisId]);
    const [entities, batches, packs] = await readComposerCoverage(db, own.corpusId);
    assert.deepEqual(entities.rows.map(r => r.id), [own.analysisId]);
    assert.deepEqual(batches.rows.map(r => r.query_pack_id), [own.analysisId]);
    assert.deepEqual(packs.rows.map(r => r.id), [own.analysisId]);
    assert.equal((await saveComposerDraft(db, output, {}, {}, "Own", actors.internal)).rowCount, 1);
    for (const cut of [other, outside]) {
      const changed = { ...output, id: cut.outputId };
      assert.equal((await readComposerCandidates(db, changed, "", "")).rowCount, 0);
      assert.equal((await readSignalHistory(db, changed, filter)).rowCount, 0);
      assert.equal((await saveComposerDraft(db, changed, {}, {}, "Forbidden", actors.internal)).rowCount, 0);
      assert.equal((await readComposerEditorial(db, output.id, cut.corpusId)).rowCount, 0);
    }
    assert.equal((await readComposerEditorial(db, output.id, own.corpusId)).rows[0]?.notes, "Own");
    // Unowned legacy outputs can see their stored base, never an arbitrary unowned sibling.
    await db.query("CREATE TEMP TABLE study_corpora ON COMMIT DROP AS TABLE public.study_corpora WITH NO DATA");
    await db.query("CREATE TEMP TABLE published_outputs ON COMMIT DROP AS TABLE public.published_outputs WITH NO DATA");
    await db.query(`INSERT INTO study_corpora(id,base_corpus_id) VALUES ($1,$2),($2,NULL),($3,NULL)`,
      [own.corpusId, other.corpusId, outside.corpusId]);
    for (const c of [own, other, outside]) {
      await db.query(`INSERT INTO published_outputs(id,study_corpus_id,status) VALUES ($1,$2,'published')`, [c.outputId,c.corpusId]);
    }
    // The publication lacks owner keys, but the migrated corpora still have exactly one subject.
    await db.query("UPDATE study_corpora SET brand_id=$1", [first.brand_id]);
    await db.query("UPDATE canonical_signals SET organization_id=$1, brand_id=$2", [first.organization_id,first.brand_id]);
    const legacy = { ...output, brandId: null, baseCorpusId: outside.corpusId };
    const historyIds = (await readSignalHistory(db, legacy, filter)).rows.map(r => r.observation_id);
    assert.deepEqual(historyIds.sort(), [...own.ids, ...other.ids].sort());
    const candidates = await readComposerCandidates(db, legacy, "", "");
    assert.deepEqual(candidates.rows.map(r => r.observation_id).sort(), [own.ids[1],other.ids[1]].sort());
  } finally {
    await db.query("ROLLBACK");
    db.release();
    await database.end();
  }
});
