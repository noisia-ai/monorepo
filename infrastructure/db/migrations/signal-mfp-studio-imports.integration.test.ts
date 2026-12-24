import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import type { Pool } from "pg";
import { createProcessingPolicyIdentitiesV1 } from "./signal-processing-policy.fixture";
import { ensureIngestionSource, findWorkspaceConnector, findImportConnector, readWorkspaceImport,
  findStudyWorkspace, readStudyContribution } from "../studio-imports";

test("a source, connector, batch and contributing study resolve only inside the owner workspace", {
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
    for (const table of ["data_sources","import_batches","signal_provider_mention_observations",
      "signal_workspace_import_outbox","study_corpora"]) {
      await db.query(`CREATE TEMP TABLE ${table} ON COMMIT DROP AS TABLE public.${table} WITH NO DATA`);
    }
    const w = first.workspace_id, corpus = randomUUID(), source = randomUUID(), batch = randomUUID();
    const key = "source-sha256-" + "a".repeat(64);
    await db.query("INSERT INTO study_corpora(id,brand_id) VALUES ($1,$2)", [corpus,first.brand_id]);
    await db.query(`INSERT INTO data_sources(id,workspace_id,source_key,source_contract_version,status,provider,connection_method)
      VALUES ($1,$2,$3,'signal-data-source-connector-v1','active','legacy-import','compatibility-dual-write')`, [source,w,key]);
    await db.query(`INSERT INTO import_batches(id,workspace_id,data_source_id,status,acquisition_contract_version)
      VALUES ($1,$2,$3,'completed','signal-acquisition-import-v2')`, [batch,w,source]);
    for (const owner of [first, second, foreign]) {
      const id = owner.workspace_id;
      await db.query(`INSERT INTO signal_provider_mention_observations(id,workspace_id,import_batch_id,platform)
        VALUES ($1,$2,$3,$4)`, [randomUUID(),id,batch,id === w ? "own" : "outside"]);
      await db.query(`INSERT INTO signal_workspace_import_outbox(workspace_id,import_batch_id,status)
        VALUES ($1,$2,$3)`, [id,batch,id === w ? "done" : "other"]);
    }
    for (const id of [w, second.workspace_id, foreign.workspace_id]) {
      const own = id === w;
      assert.deepEqual((await findWorkspaceConnector(db,id,key)).rows, own ? [{ id:source,source_key:key }] : []);
      assert.deepEqual((await findImportConnector(db,id,batch)).rows, own ? [{ id:source,source_key:key }] : []);
      const details = await readWorkspaceImport(db,id,batch);
      assert.deepEqual(details.rows.map(r => [r.id,r.observed_platforms,r.outbox_status]), own ? [[batch,["own"],"done"]] : []);
      assert.deepEqual((await readStudyContribution(db,id,corpus)).rows, own ? [{ id:corpus }] : []);
    }
    assert.deepEqual((await findStudyWorkspace(db,corpus)).rows, [{ workspace_id:w }]);
    assert.deepEqual((await ensureIngestionSource(db,corpus,"synthetic")).rows, [{ workspace_id:w,data_source_id:source }]);
    await db.query("UPDATE study_corpora SET brand_id=$1 WHERE id=$2", [foreign.brand_id,corpus]);
    assert.deepEqual((await findStudyWorkspace(db,corpus)).rows, [{ workspace_id:foreign.workspace_id }]);
    assert.equal((await readStudyContribution(db,w,corpus)).rowCount, 0);
    const absent = randomUUID();
    assert.equal((await ensureIngestionSource(db,absent,"synthetic")).rowCount, 0);
  } finally {
    await db.query("ROLLBACK");
    db.release();
    await database.end();
  }
});
