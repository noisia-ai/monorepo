import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import pg from "pg";
import { getTableColumns } from "drizzle-orm";
import { corpusSnapshots } from "@noisia/db";
import { readPublishedOverview } from "@noisia/db/studio-published-signal";

// Same isolated Studio database and loopback gate as the import suites. Shadow
// the tables in this session only, including in a database with migrations.
test("published volume counts included snapshot members within the selected dates, even without coding", {
  skip: process.env.NOISIA_NATIONAL_IMPORT_TEST_APPROVED !== "true"
}, async () => {
  const url = new URL(process.env.DATABASE_URL!);
  assert.ok(["localhost", "127.0.0.1"].includes(url.hostname));
  assert.ok(url.pathname.startsWith("/noisia_national_import_test_"));
  const pool = new pg.Pool({ connectionString: url.href, max: 1 });
  globalThis.noisiaStudioPgPool = pool;
  try {
    const { createCorpusSnapshot } = await import("../corpus/snapshots");
    const corpusId = randomUUID(), analysisId = randomUUID();
    const unused = Object.values(getTableColumns(corpusSnapshots))
      .map(column => column.name).filter(name => !["id", "study_corpus_id", "mention_count"].includes(name));
    await pool.query(`
      SET search_path = pg_temp, pg_catalog;      SET timezone = 'UTC';
      CREATE TEMP TABLE study_corpora(id uuid, brand_id uuid, theme_id uuid, base_corpus_id uuid);
      CREATE TEMP TABLE corpus_snapshots(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        study_corpus_id uuid, mention_count int, ${unused.map(name => '"' + name + '" text').join(", ")});
      CREATE TEMP TABLE mentions(id uuid DEFAULT gen_random_uuid(), study_corpus_id uuid,
        inclusion_status text, published_at timestamptz, resolved_platform text, content_type text);
      CREATE TEMP TABLE corpus_snapshot_mentions(snapshot_id uuid, mention_id uuid);
      CREATE TEMP TABLE corpus_snapshot_aggregates(snapshot_id uuid PRIMARY KEY, study_corpus_id uuid,
        total_mentions int, window_start timestamptz, window_end timestamptz, platform_distribution jsonb,
        content_type_distribution jsonb, volume_timeline jsonb, refreshed_at timestamptz);
      CREATE TEMP TABLE tb_analyses(id uuid, study_corpus_id uuid, snapshot_id uuid);
      CREATE TEMP TABLE published_outputs(id uuid, study_corpus_id uuid, tb_analysis_id uuid, brand_id uuid, theme_id uuid);
    `);
    await pool.query("INSERT INTO study_corpora(id) VALUES ($1)", [corpusId]);
    await pool.query(`INSERT INTO mentions(study_corpus_id, inclusion_status, published_at) VALUES
      ($1, 'included', '2026-08-31 23:59:59'), ($1, 'included', '2026-09-01 00:00:00'),
      ($1, 'included', '2026-09-02 23:59:59'), ($1, 'included', '2026-09-03 00:00:00'),
      ($1, 'excluded', '2026-09-01'), (gen_random_uuid(), 'included', '2026-09-01')`, [corpusId]);
    const cut = await createCorpusSnapshot({ corpusId, brandId: null, themeId: null, userId: null, kind: "manual", label: "Synthetic" });
    assert.equal(cut?.mention_count, 4);
    await pool.query("INSERT INTO tb_analyses VALUES ($1,$2,$3)", [analysisId, corpusId, cut.id]);
    await pool.query("INSERT INTO mentions(study_corpus_id,inclusion_status,published_at) VALUES ($1,'included','2026-09-01')", [corpusId]);

    // Execute the production access check and volume query. The parallel
    // findings, actions and charts have no bearing on the published base.
    const db = { query: (sql: string, values: unknown[]) =>
      /FROM tb_analyses a|AS total_mentions/i.test(sql) ? pool.query(sql, values) : Promise.resolve({ rows: [] })
    } as Parameters<typeof readPublishedOverview>[0];
    const [corpus] = await readPublishedOverview(db, { corpusId, analysisId, snapshotId: cut.id,
      dateFrom: "2026-09-01", dateTo: "2026-09-02" });
    assert.equal(corpus.rows[0]?.total_mentions, 2);
  } finally {
    globalThis.noisiaStudioPgPool = undefined;
    await pool.end();
  }
});
