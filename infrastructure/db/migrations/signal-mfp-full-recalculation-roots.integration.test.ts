import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { createMassLabelingProductDatabaseFixtureV1 } from "./signal-mass-labeling-product-database.synthetic.fixture";
import { syntheticImportedWorkspaceFixtureV1 } from "./signal-client-workspace-entry.synthetic.fixture";
import { fixtureSha } from "./signal-workspace-topic-projection.fixture";
import { requestSignalWorkspaceCorpusPreparationStoreV1 } from "../signal-workspace-corpus-preparation-management";
import { registerFacetContextV1 } from "../signal-mention-facets";
import { signalWorkspaceCorpusPreparationJobV1 } from "../../../services/workers/src/workers/signal-workspace-corpus-preparation";

// A full recalculation reads every current root of one workspace. It must read the
// same rows the unscoped view serves for that workspace, whatever other workspaces
// and older preparations exist beside it.
test("a full recalculation reads exactly the view's current roots of its own workspace", {
  skip: process.env.NOISIA_MFP_PG_CI !== "true", timeout: 300_000,
}, async () => {
  const { database, cleanup } = await createMassLabelingProductDatabaseFixtureV1();
  const scoped = await database.connect();
  try {
    const tx = { database, scoped, query: database.query.bind(database), cleanup: async () => {} };
    const prepare = async (access: { workspace_id: string; actor_user_id: string }) => {
      const run = await requestSignalWorkspaceCorpusPreparationStoreV1({ database, workspace_id: access.workspace_id,
        actor_user_id: access.actor_user_id, idempotency_key: randomUUID() });
      const job = (await database.query("SELECT worker_job_id FROM signal_corpus_preparation_runs WHERE id=$1", [run.run_id])).rows[0]!.worker_job_id;
      await signalWorkspaceCorpusPreparationJobV1({ id: job, data: { run_id: run.run_id }, updateProgress: async () => {} }, { database, page_size: 3 });
      assert.equal((await database.query("SELECT status FROM signal_corpus_preparation_runs WHERE id=$1", [run.run_id])).rows[0]!.status, "completed");
      return run.run_id;
    };
    // Three workspaces in three organizations: one prepared twice, one prepared once,
    // one with an accepted import and no preparation.
    const twice = await syntheticImportedWorkspaceFixtureV1(tx, undefined, { root_count: 5 });
    const once = await syntheticImportedWorkspaceFixtureV1(tx, undefined, { root_count: 4 });
    const unprepared = await syntheticImportedWorkspaceFixtureV1(tx, undefined, { root_count: 3 });
    const firstRun = await prepare(twice);
    await prepare(once);
    // A second completed import moves the input revision, so the next preparation is a new run.
    const batch = randomUUID(), added = [randomUUID(), randomUUID()];
    await database.query(`INSERT INTO import_batches(id,workspace_id,data_source_id,source_system,source_file_name,source_file_hash,status,
      record_count,included_count,excluded_count,duplicate_count,imported_by_user_id)
      VALUES($1,$2,$3,'synthetic','invented-second-import.txt',$4,'completed',2,2,0,0,$5)`,
    [batch, twice.workspace_id, twice.source_id, fixtureSha(batch), twice.actor_user_id]);
    for (const [index, root] of added.entries()) {
      const text = `Synthetic fixture root added later ${index}.`;
      await database.query(`INSERT INTO mentions(id,workspace_id,data_source_id,canonical_mention_id,provider_record_id,external_id,source_system,
        source_file_id,text_hash,text_raw,text_clean,text_length,published_at,platform,resolved_platform,language,inclusion_status)
        VALUES($1,$2,$3,$1,$4,$4,'synthetic',$5,$6,$7,$7,$8,'2026-09-02T12:00:00Z','synthetic','synthetic','en','included')`,
      [root, twice.workspace_id, twice.source_id, `second-${root}`, batch, fixtureSha(text), text, text.length]);
      await database.query(`INSERT INTO signal_mention_import_memberships(workspace_id,mention_id,import_batch_id,data_source_id,ingestion_disposition)
        VALUES($1,$2,$3,$4,'included') ON CONFLICT(mention_id,import_batch_id) DO NOTHING`, [twice.workspace_id, root, batch, twice.source_id]);
    }
    const secondRun = await prepare(twice);
    assert.notEqual(secondRun, firstRun, "the fixture must hold two completed preparations of one workspace");
    const written=await database.query(`SELECT root_id FROM signal_corpus_preparation_items
      WHERE workspace_id=$1 AND run_id=$2 ORDER BY root_id`,[twice.workspace_id,secondRun]);
    assert.deepEqual(written.rows.map(row=>row.root_id),[...added].sort(),"only the two new items require storage");
    const eligible = (await database.query(`SELECT run_id::text run_id,count(*)::int roots FROM signal_corpus_manifest_v1
      WHERE workspace_id=$1 AND disposition='eligible' GROUP BY run_id`, [twice.workspace_id])).rows;
    assert.deepEqual(Object.fromEntries(eligible.map(row => [row.run_id, row.roots])), { [firstRun]: 5, [secondRun]: 7 },
      "the older preparation keeps its eligible items beside the current one");

    const expected = new Map([[twice.workspace_id, 7], [once.workspace_id, 4], [unprepared.workspace_id, 0], [randomUUID(), 0]]);
    for (const [workspace, roots] of expected) {
      // Whole rows, both ways: every column the view serves, not only the root id.
      const difference = (await database.query(`WITH view_rows AS (SELECT to_jsonb(current) body FROM signal_mention_facets_current_v1 current WHERE workspace_id=$1::uuid),
        reader_rows AS (SELECT to_jsonb(current) body FROM signal_workspace_mention_facets_read_v1($1::uuid) current)
        SELECT (SELECT count(*)::int FROM view_rows) view_count,(SELECT count(*)::int FROM reader_rows) reader_count,
          (SELECT count(*)::int FROM (SELECT body FROM view_rows EXCEPT ALL SELECT body FROM reader_rows) missing) only_in_view,
          (SELECT count(*)::int FROM (SELECT body FROM reader_rows EXCEPT ALL SELECT body FROM view_rows) extra) only_in_reader`, [workspace])).rows[0]!;
      assert.deepEqual(difference, { view_count: roots, reader_count: roots, only_in_view: 0, only_in_reader: 0 });
    }

    const viewRoots = async (workspace: string) => (await database.query<{ root_id: string }>(
      "SELECT root_id FROM signal_mention_facets_current_v1 WHERE workspace_id=$1 ORDER BY root_id", [workspace])).rows.map(row => row.root_id);
    for (const fixture of [twice, once, unprepared]) {
      const change = await registerFacetContextV1(scoped, fixture.workspace_id, true);
      assert.equal(change.diff.affected_mode, "full");
      assert.deepEqual([...change.affected].sort(), await viewRoots(fixture.workspace_id),
        "the full recalculation covers the view's roots of this workspace and no other");
    }
    assert.deepEqual([...(await viewRoots(twice.workspace_id))].sort(), [...twice.roots, ...added].sort(),
      "only the latest preparation of the current input revision is served");
    const recorded = (await database.query(`SELECT DISTINCT ON(workspace_id) workspace_id::text workspace_id,affected_mode,affected_count
      FROM signal_entity_context_versions WHERE workspace_id=ANY($1::uuid[]) ORDER BY workspace_id,version_no DESC`,
    [[twice.workspace_id, once.workspace_id, unprepared.workspace_id]])).rows;
    assert.deepEqual(Object.fromEntries(recorded.map(row => [row.workspace_id, [row.affected_mode, row.affected_count]])),
      { [twice.workspace_id]: ["full", 7], [once.workspace_id]: ["full", 4], [unprepared.workspace_id]: ["full", 0] });

    // A pass that asks a population of its own (the mass labeling) does not need the list: the mentions are counted
    // on the index of the preparation. It records the very number the list gave, and the reader is not called.
    const watch = () => {
      const sent: string[] = [];
      const client = Object.assign(Object.create(scoped), { query: (sql: string, values?: unknown[]) => { sent.push(sql); return scoped.query(sql, values); } }) as typeof scoped;
      return { sent, client, listed: () => sent.some(sql => sql.includes("signal_workspace_mention_facets_read_v1")) };
    };
    const latest = async (workspace: string) => (await database.query<{ affected_mode: string; affected_count: number }>(
      "SELECT affected_mode,affected_count FROM signal_entity_context_versions WHERE workspace_id=$1 ORDER BY version_no DESC LIMIT 1", [workspace])).rows[0]!;
    for (const [fixture, roots] of [[twice, 7], [once, 4], [unprepared, 0]] as const) {
      const counting = watch();
      const counted = await registerFacetContextV1(counting.client, fixture.workspace_id, true, { count_only: true });
      assert.deepEqual([counted.diff.affected_mode, counted.affected], ["full", []]);
      assert.equal(counting.listed(), false, "counted without reading the mentions");
      assert.deepEqual(await latest(fixture.workspace_id), { affected_mode: "full", affected_count: roots }, "the same number the list gives");
      // Every other pass still reads the list, exactly as before.
      const listing = watch();
      const listed = await registerFacetContextV1(listing.client, fixture.workspace_id, true);
      assert.equal(listing.listed(), true);
      assert.deepEqual([...listed.affected].sort(), await viewRoots(fixture.workspace_id));
      assert.deepEqual(await latest(fixture.workspace_id), { affected_mode: "full", affected_count: roots });
    }
  } finally { scoped.release(); await cleanup(); }
});
