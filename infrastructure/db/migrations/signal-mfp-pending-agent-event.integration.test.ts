import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { seed } from "./signal-import-finalization.synthetic.fixture";
import { recordAgentEvent } from "../agent-platform";

test("a signed receipt arriving before the session is retained once, never matched by another session", {
  skip: process.env.NOISIA_MFP_PG_CI !== "true",
}, async () => {
  const { openDatabase } = await import(new URL("../../../scripts/dev-corpus/guard.mjs", import.meta.url).href);
  const database = await openDatabase();
  const event = { id: randomUUID(), remote: randomUUID(), kind: "session.status_idled", time: new Date().toISOString() };
  try {
    const count = async () => (await database.query(
      "SELECT remote_id FROM agent_session_events WHERE event_id=$1", [event.id])).rows;
    const matched = async (db: Pick<typeof database, "query"> = database) => (await db.query(
      "SELECT FROM agent_session_events e JOIN study_agent_sessions j USING(remote_id) WHERE e.event_id=$1",
      [event.id])).rowCount;
    assert.deepEqual(await count(), []);
    await Promise.all([recordAgentEvent(database, event), recordAgentEvent(database, event)]);
    assert.equal(await matched(), 0);
    await recordAgentEvent(database, { ...event, remote: randomUUID() });
    assert.deepEqual(await count(), [{remote_id: event.remote}]);
    const client = await database.connect();
    try {
      await client.query("BEGIN");
      const f = await seed(client);
      await client.query(`INSERT INTO study_agent_sessions(
        workspace_id,organization_id,brand_id,actor_id,thread,revision,remote_id,journal)
        VALUES ($1,$2,$3,$4,repeat('f',64),1,$5,'{}')`,
        [f.workspace, f.organization, f.brand, f.actor, event.remote]);
      assert.equal(await matched(client), 1);
    } finally {
      await client.query("ROLLBACK");
      client.release();
    }
    assert.equal(await matched(), 0);
  } finally {
    // The two concurrent deliveries used separate pool connections. Only
    // their random receipt lives outside the rolled-back session fixture.
    try {
      await database.query("DELETE FROM agent_session_events WHERE event_id=$1 AND remote_id=$2",
        [event.id, event.remote]);
    } finally { await database.end(); }
  }
});
