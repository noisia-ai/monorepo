import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import pg from "pg";
import { nextTopicRefresh } from "../signal-topic-refresh";

test("a membership rebuild waits for the writer and becomes runnable on its final commit", {
  skip: process.env.NOISIA_MFP_PG_CI !== "true",
}, async () => {
  const url = new URL(process.env.DATABASE_URL!);
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.pathname, "/noisia_mfp_ci");
  const schema = "writers_" + randomUUID().replaceAll("-", "");
  const workspace = randomUUID();
  const db = new pg.Pool({ connectionString: url.href, max: 2, options: "-c search_path=" + schema + ",public" });
  const reader = await db.connect();
  try {
    await reader.query(`CREATE SCHEMA ${schema};
      CREATE TABLE signal_map_refresh_queue(workspace_id uuid,reason text,revision bigint,changed_at timestamptz);
      CREATE TABLE signal_topic_fact_states(workspace_id uuid,source_digest text,served_at timestamptz);
      CREATE TABLE signal_labeling_runs(workspace_id uuid,status text);
      CREATE TABLE signal_listening_runs(LIKE signal_labeling_runs);
      CREATE TABLE signal_listening_cycles(LIKE signal_labeling_runs);
      INSERT INTO signal_map_refresh_queue VALUES('${workspace}','membership',1,now())`);
    const next = async () => (await nextTopicRefresh(db))?.workspace_id;
    for (const table of ["signal_labeling_runs","signal_listening_runs","signal_listening_cycles"]) {
      await db.query(`INSERT INTO ${table} VALUES($1,'running')`, [workspace]);
      assert.notEqual(await next(), workspace, table + " still writing");
      await db.query(`UPDATE ${table} SET status='completed'`);
      assert.equal(await next(), workspace);
    }
    // A writer may still arrive after the choice. PostgreSQL must reject the
    // stale acknowledgement and roll back the entire publication with it.
    await reader.query("BEGIN ISOLATION LEVEL REPEATABLE READ");
    await reader.query("INSERT INTO signal_topic_fact_states SELECT workspace_id,'old',now() FROM signal_map_refresh_queue");
    await db.query("UPDATE signal_map_refresh_queue SET revision=2, changed_at=clock_timestamp()");
    await assert.rejects(reader.query("DELETE FROM signal_map_refresh_queue WHERE revision=1"), { code: "40001" });
    await reader.query("ROLLBACK");
    assert.equal((await db.query("SELECT * FROM signal_topic_fact_states")).rowCount, 0);
    assert.equal((await db.query("SELECT revision FROM signal_map_refresh_queue")).rows[0].revision, "2");
    assert.equal(await next(), workspace);
  } finally {
    await reader.query("ROLLBACK");
    await reader.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    reader.release();
    await db.end();
  }
});
