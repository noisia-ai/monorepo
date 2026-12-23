import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import type { Pool } from "pg";
import { createProcessingPolicyIdentitiesV1 } from "./signal-processing-policy.fixture";
import { drizzle } from "drizzle-orm/node-postgres";
import { and, eq, isNull } from "drizzle-orm";
import { brands, publishedOutputs, studyCorpora, themes, userBrandAccess } from "../schema/index";
import { readPublishedExplorer, readSignalReadiness, readPublishedOverview, visibleOutput } from "../studio-published-signal";
import { readLiveExplorer } from "../studio-live-explorer";

test("published cuts keep dates, order and facets within the authorized corpus and organization", {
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
    // Simulate the historical mention schema without current import triggers.
    await db.query(`CREATE TEMP TABLE mentions ON COMMIT DROP AS TABLE public.mentions WITH NO DATA;
      ALTER TABLE pg_temp.mentions ADD PRIMARY KEY(id);
      CREATE TEMP TABLE corpus_snapshot_mentions ON COMMIT DROP AS TABLE public.corpus_snapshot_mentions WITH NO DATA`);
    for (const table of ["mention_query_sources", "signal_observation_evidence", "signal_observations", "canonical_signals"]) {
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
    const filters = { q: "", platform: "", finding: "", lens: "", signalIntent: "", tag: "", feature: "", entity: "",
      signal: "", evidenceRole: "" as const, dateFrom: "", dateTo: "", sort: "oldest" as const, page: 1, limit: 20 };
    const output = { id: own.outputId, studyCorpusId: own.corpusId, baseCorpusId: null };
    const [count, summary, page, channels] = await readPublishedExplorer(db, { ...own, filters });
    assert.deepEqual(count.rows, [{ total: 2 }]);
    assert.deepEqual(summary.rows, [{ protagonist_count: 0, finding_count: 0, channel_count: 1 }]);
    assert.deepEqual(page.rows.map(x => x.mentionId), own.ids);
    assert.deepEqual(channels.rows, [{ platform: "synthetic", count: 2 }]);
    const [live, rows] = await readLiveExplorer(db, output, filters, {});
    assert.deepEqual(live.rows, count.rows);
    assert.deepEqual(rows.rows.map(x => x.mention_id), own.ids);
    const [total, distribution] = await readPublishedOverview(db, { ...own, dateFrom: "2026-09-02" });
    assert.equal(total.rows[0]?.total_mentions, 1);
    assert.deepEqual(distribution.rows, [{ platform: "synthetic", count: 1 }]);
    const ready = await readSignalReadiness(db, own);
    assert.equal(ready.counts.rows[0]?.mentions, 2);
    assert.deepEqual(ready.refRows.rows, []);
    const visible = (organizationId: string, actor = actors.firstAdmin) => drizzle(db).select({ id: publishedOutputs.id }).from(publishedOutputs)
      .innerJoin(studyCorpora, eq(studyCorpora.id, publishedOutputs.studyCorpusId))
      .leftJoin(brands, eq(brands.id, publishedOutputs.brandId))
      .leftJoin(themes, eq(themes.id, publishedOutputs.themeId))
      .leftJoin(userBrandAccess, and(eq(userBrandAccess.brandId, publishedOutputs.brandId),
        eq(userBrandAccess.userId, actor), isNull(userBrandAccess.revokedAt)))
      .where(visibleOutput(organizationId));
    assert.deepEqual(await visible(first.organization_id), [{ id: own.outputId }]);
    assert.deepEqual(await visible(foreign.organization_id), []);
    assert.deepEqual(await visible(first.organization_id, actors.noGrant), []);
    for (const brand of [second, foreign]) {
      const other = await seed(brand.brand_id);
      // The same mention was linked by a different study. Its metadata must
      // neither appear in the list nor change the facets or filtered totals.
      const signal = randomUUID(), observation = randomUUID();
      await db.query(`INSERT INTO mention_query_sources(mention_id, study_corpus_id, lens_slug)
        VALUES ($1,$2,'private')`, [own.ids[0], other.corpusId]);
      await db.query(`INSERT INTO canonical_signals(id,brand_id,canonical_title) VALUES ($1,$2,'Private')`,
        [signal, brand.brand_id]);
      await db.query(`INSERT INTO signal_observations(id,canonical_signal_id,study_corpus_id) VALUES ($1,$2,$3)`,
        [observation,signal,other.corpusId]);
      await db.query(`INSERT INTO signal_observation_evidence(signal_observation_id,mention_id,evidence_role)
        VALUES ($1,$2,'protagonist')`, [observation,own.ids[0]]);
      const scoped = await readLiveExplorer(db, output, filters, {});
      assert.deepEqual(scoped[1].rows, rows.rows);
      assert.deepEqual(scoped[6].rows, []);
      for (const selector of [{ lens: "private" }, { evidenceRole: "protagonist" as const }, { signal }]) {
        const [filtered] = await readLiveExplorer(db, output, { ...filters, ...selector }, {});
        assert.deepEqual(filtered.rows, [{ total: 0 }]);
      }
      await assert.rejects(readPublishedOverview(db, { ...own, corpusId: other.corpusId }), /signal_cut_unavailable/);
      await assert.rejects(readSignalReadiness(db, { ...own, outputId: other.outputId }), /signal_cut_unavailable/);
      await assert.rejects(readPublishedExplorer(db, { ...own, filters, snapshotId: other.snapshotId }), /signal_cut_unavailable/);
      await assert.rejects(readLiveExplorer(db, { ...output, baseCorpusId: other.corpusId }, filters, {}), /signal_cut_unavailable/);
    }
    const allowed = randomUUID(), ownObservation = randomUUID();
    await db.query(`INSERT INTO canonical_signals(id,brand_id,canonical_title) VALUES ($1,$2,'Allowed')`,
      [allowed,first.brand_id]);
    await db.query(`INSERT INTO signal_observations(id,canonical_signal_id,study_corpus_id) VALUES ($1,$2,$3)`,
      [ownObservation,allowed,own.corpusId]);
    await db.query(`INSERT INTO signal_observation_evidence(signal_observation_id,mention_id,evidence_role)
      VALUES ($1,$2,'protagonist')`, [ownObservation,own.ids[0]]);
    const ownFacet = await readLiveExplorer(db, output, { ...filters, signal: allowed }, {});
    assert.deepEqual(ownFacet[0].rows, [{ total: 1 }]);
    assert.deepEqual(ownFacet[6].rows, [{ id: allowed, title: "Allowed", count: 1 }]);
    assert.deepEqual(await visible(first.organization_id), [{ id: own.outputId }]);
    await db.query("UPDATE user_brand_access SET revoked_at=now() WHERE user_id=$1 AND brand_id=$2",
      [actors.firstAdmin, first.brand_id]);
    assert.deepEqual(await visible(first.organization_id), []);
  } finally {
    await db.query("ROLLBACK");
    db.release();
    await database.end();
  }
});
