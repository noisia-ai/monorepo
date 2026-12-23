import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import type { Pool } from "pg";
import { createProcessingPolicyIdentitiesV1 } from "./signal-processing-policy.fixture";
import * as reports from "../studio-strategic-reports";

test("strategic report reads and cancellation stay in the authorized workspace and frozen cut", {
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
    // Mirror the migrated development-era rows without creating real executions.
    for (const table of ["tb_analyses", "published_outputs", "signal_workspace_corpora",
      "signal_workspace_releases", "signal_strategic_run_controls", "signal_workspace_reports", "tb_findings",
      "tb_finding_citations", "tb_mention_codings", "mentions", "corpus_snapshot_mentions"]) {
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
    const { analysisId, snapshotId, corpusId, outputId, ids } = own;
    const workspaceId = first.workspace_id, findingId = "synthetic", finding = randomUUID();
    const cut = { analysis_id: analysisId, snapshot_id: snapshotId, study_corpus_id: corpusId };
    const period = { start: "2026-09-01", end: "2026-09-30" };
    const contract = "signal-tb-strategic-v2", report = "triggers-barriers";
    const scope = { analysisId, workspaceId };
    await db.query(`INSERT INTO signal_workspace_corpora(workspace_id,study_corpus_id) VALUES ($1,$2)`, [workspaceId, corpusId]);
    await db.query(`UPDATE published_outputs SET manifest='{"data_contract":{"version":"test","source_of_truth":"relational"}}'`);
    await db.query(`UPDATE tb_analyses SET workspace_id=$1,report_key=$2,strategic_contract_version=$3 WHERE id=$4`,
      [workspaceId, report, contract, analysisId]);
    await db.query("INSERT INTO signal_workspace_reports(workspace_id,report_key) VALUES ($1,$2)", [workspaceId, report]);
    await db.query(`INSERT INTO signal_workspace_releases(id, workspace_id, tb_analysis_id, snapshot_id,
      report_key, status, visibility, period_end)
      VALUES ($1,$2,$3,$4,$5,'published','client','2026-09-30'), ($6,$2,$3,$4,$5,'draft','internal','2026-10-31')`,
    [randomUUID(), workspaceId, analysisId, snapshotId, report, randomUUID()]);
    await db.query(`INSERT INTO signal_strategic_run_controls(id,workspace_id,tb_analysis_id,snapshot_id,status)
      VALUES ($1,$2,$3,$4,'completed')`, [randomUUID(),workspaceId,analysisId,snapshotId]);
    await db.query(`INSERT INTO tb_findings(id,tb_analysis_id,finding_id,nombre_comercial,polarity,layer)
      VALUES ($1,$2,$3,'Synthetic','trigger','functional')`, [finding,analysisId,findingId]);
    await db.query(`INSERT INTO tb_mention_codings(tb_analysis_id,mention_id,finding_id) VALUES ($1,$2,$3)`, [analysisId,ids[0],finding]);
    await db.query(`INSERT INTO tb_finding_citations(finding_id,mention_id,position) VALUES ($1,$2,0)`, [finding,ids[0]]);
    assert.equal(await reports.hasReportIdentityColumns(db), true);
    assert.equal((await reports.readPublishedCut(db, workspaceId, corpusId, "test")).rows[0]?.output_id, outputId);
    assert.equal((await reports.readCurrentRelease(db, workspaceId, true, report)).rows[0]?.analysis_id, analysisId);
    assert.deepEqual((await reports.readStrategicReleases(db, { id: workspaceId }, true)).rows.map(x => x.status), ["draft","published"]);
    assert.deepEqual((await reports.readStrategicReleases(db, { id: workspaceId }, false)).rows.map(x => x.status), ["published"]);
    assert.equal((await reports.readStrategicStatus(db, scope, contract)).rows[0]?.status, "completed");
    assert.equal((await reports.readStrategicReview(db, scope, report, contract)).rows[0]?.study_corpus_id, corpusId);
    assert.equal((await reports.cancelStrategicRun(db, { ...scope, actorUserId: actors.internal })).rows[0]?.status, "completed");
    await assert.rejects(reports.cancelStrategicRun(db, { ...scope, actorUserId: actors.firstAdmin }), { code: "42501" });
    assert.equal((await reports.readStrategicFinding(db, {cut, findingId}, period))[0].rows[0]?.finding_id, findingId);
    assert.equal((await reports.readStrategicEvidence(db, {cut, findingId}, period, null, 5)).rows[0]?.mention_id, ids[0]);
    assert.equal((await reports.readFindingMetrics(db, cut, period)).rows[0]?.frequency_mentions, 1);
    assert.equal((await reports.readCodedMentionCount(db, cut, period)).rows[0]?.count, 1);
    for (const other of [second, foreign]) {
      const id = other.workspace_id, wrong = { ...scope, workspaceId: id };
      assert.deepEqual((await reports.readCurrentRelease(db, id, true, report)).rows, []);
      assert.deepEqual((await reports.readPublishedCut(db, id, corpusId, "test")).rows, []);
      assert.deepEqual((await reports.readStrategicReleases(db, { id }, true)).rows, []);
      assert.deepEqual((await reports.readStrategicStatus(db, wrong, contract)).rows, []);
      assert.deepEqual((await reports.readStrategicReview(db, wrong, report, contract)).rows, []);
      await assert.rejects(reports.cancelStrategicRun(db, { ...wrong, actorUserId: actors.internal }), { code: "42501" });
      const mixed = { ...cut, snapshot_id: (await seed(other.brand_id)).snapshotId };
      await assert.rejects(reports.readStrategicFinding(db, {cut: mixed, findingId}, period), /cut_unavailable/);
      await assert.rejects(reports.readStrategicEvidence(db, {cut: mixed, findingId}, period, null, 5), /cut_unavailable/);
      await assert.rejects(reports.readFindingMetrics(db, mixed, period), /cut_unavailable/);
      await assert.rejects(reports.readCodedMentionCount(db, mixed, period), /cut_unavailable/);
    }
    await assert.rejects(reports.cancelStrategicRun(db, {
      ...scope, analysisId: randomUUID(), actorUserId: actors.internal
    }), { code: "42501" });
    // Mirror historical rows with no owner keys and a workspace scoped by theme instead of brand.
    await db.query("UPDATE published_outputs SET brand_id = NULL WHERE id = $1", [outputId]);
    const published = async (workspace = workspaceId) =>
      (await reports.readPublishedCut(db, workspace, corpusId, "test")).rows.map(row => row.output_id);
    assert.deepEqual(await published(), [outputId]);
    await db.query("INSERT INTO signal_workspace_corpora(workspace_id,study_corpus_id) VALUES ($1,$2)", [foreign.workspace_id, corpusId]);
    assert.deepEqual(await published(foreign.workspace_id), []);
    const theme = randomUUID();
    await db.query("CREATE TEMP TABLE study_corpora ON COMMIT DROP AS SELECT * FROM public.study_corpora WHERE id = $1", [corpusId]);
    await db.query("CREATE TEMP TABLE signal_workspaces ON COMMIT DROP AS SELECT * FROM public.signal_workspaces WHERE id = $1", [workspaceId]);
    await db.query("UPDATE study_corpora SET theme_id = $1, brand_id = NULL", [theme]);
    await db.query("UPDATE signal_workspaces SET theme_id = $1, brand_id = NULL", [theme]);
    assert.deepEqual(await published(), [outputId]);
    await db.query("UPDATE published_outputs SET theme_id = $1 WHERE id = $2", [theme, outputId]);
    assert.deepEqual(await published(), [outputId]);
    await db.query("UPDATE published_outputs SET theme_id = $1 WHERE id = $2", [randomUUID(), outputId]);
    assert.deepEqual(await published(), []);
  } finally {
    await db.query("ROLLBACK");
    db.release();
    await database.end();
  }
});
