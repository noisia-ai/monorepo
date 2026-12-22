import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import * as platform from "../agent-platform";

test(
  "agent retention skips locks, batches by receipt time and preserves spend",
  {
    skip: process.env.NOISIA_MFP_PG_CI !== "true",
    timeout: 15000,
  },
  async () => {
    const { openDatabase } = await import(new URL("../../../scripts/dev-corpus/guard.mjs", import.meta.url).href);
    const pool = await openDatabase();
    const db = await pool.connect();
    const lock = await pool.connect();
    const remote = randomUUID();
    const digest = "sha256(convert_to($1,'UTF8'))";
    try {
      await pool.query(
        `INSERT INTO agent_session_events VALUES
      ($1,$1,'session.status_terminated',now()-interval '92 days',now()-interval '92 days')`,
        [remote],
      );
      await lock.query("BEGIN");
      await lock.query("SELECT FROM agent_session_events WHERE event_id=$1 FOR UPDATE", [remote]);
      await db.query("BEGIN");
      await db.query("SET LOCAL lock_timeout='500ms'");
      await db.query(
        `INSERT INTO agent_session_events
      SELECT $1||n,$1,'session.status_idled',now()-interval '120 days',now()-interval '91 days'
      FROM generate_series(1,501) n`,
        [remote],
      );
      await db.query(
        `INSERT INTO agent_session_events VALUES
      ($1||'boundary',$1,'session.status_idled',now()-interval '120 days',now()-interval '90 days'),
      ($1||'late',$1,'session.status_terminated',now()-interval '120 days',now())`,
        [remote],
      );
      await db.query(
        `INSERT INTO study_agent_receipts(session_digest,organization_id,cents,settled_at)
      VALUES (${digest},gen_random_uuid(),12,now()-interval '120 days')`,
        [remote],
      );
      await db.query(
        `INSERT INTO noisia_usage_events(source_digest,session_digest,feature,actual_cents,paused,observed_at)
      VALUES (${digest},${digest},'estudios',12,false,now()-interval '120 days')`,
        [remote],
      );
      assert.equal(await platform.pruneAgentSessionEvents(db), 500);
      assert.equal(await platform.pruneAgentSessionEvents(db), 1);
      assert.equal(await platform.pruneAgentSessionEvents(db), 0);
      await lock.query("ROLLBACK");
      assert.equal(await platform.pruneAgentSessionEvents(db), 1);
      const remaining = await db.query(
        "SELECT event_id FROM agent_session_events WHERE remote_id=$1 ORDER BY event_id",
        [remote],
      );
      assert.deepEqual(
        remaining.rows.map((r: { event_id: string }) => r.event_id),
        [remote + "boundary", remote + "late"],
      );
      assert.equal(
        (await db.query(`SELECT FROM study_agent_receipts WHERE session_digest=${digest} AND cents=12`, [remote]))
          .rowCount,
        1,
      );
      assert.equal(
        (await db.query(`SELECT FROM noisia_usage_events WHERE source_digest=${digest} AND actual_cents=12`, [remote]))
          .rowCount,
        1,
      );
    } finally {
      await lock.query("ROLLBACK");
      await db.query("ROLLBACK");
      lock.release();
      db.release();
      await pool.query("DELETE FROM agent_session_events WHERE remote_id=$1", [remote]);
      await pool.end();
    }
  },
);
