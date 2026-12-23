import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import type { Pool } from "pg";
import { createProcessingPolicyIdentitiesV1 } from "./signal-processing-policy.fixture";
import { queueShadow, pendingShadow, recoverShadow, claimShadow, finishShadow, failShadow, recordShadow } from "../studio-shadow";

test("the outbox isolates deduplication, claims and recovered attempts by workspace", {
  skip: process.env.NOISIA_MFP_PG_CI !== "true"
}, async () => {
  const { openDatabase } = await import(new URL("../../../scripts/dev-corpus/guard.mjs", import.meta.url).href);
  const database: Pool = await openDatabase();
  const db = await database.connect();
  try {
    await db.query("BEGIN");
    const { first, second, foreign } = await createProcessingPolicyIdentitiesV1({ database, scoped: db });
    const sha = (char: string) => "sha256:" + char.repeat(64);
    async function target(workspaceId: string) {
      const { rows } = await db.query<{id:string;version:number;definition_hash:string}>(`
        SELECT d.id, d.version, d.definition_hash FROM signal_population_definitions d
        JOIN signal_workspace_population_pointers p ON p.population_id=d.id AND p.workspace_id=d.workspace_id
        WHERE d.workspace_id=$1 AND p.purpose='operational'`, [workspaceId]);
      assert.ok(rows[0]);
      return { workspaceId, population: rows[0], legacyId: null, module: "mentions" as const, filtersHash: sha("a") };
    }
    const own = await target(first.workspace_id);
    const w = own.workspaceId;
    const enqueue = async (key: string) => (await queueShadow(db, own, {}, {}, sha(key))).rows[0]!.id;
    const id = await enqueue("a"), preferred = await enqueue("b");
    assert.equal(await enqueue("a"), id);
    assert.deepEqual((await pendingShadow(db, w, preferred)).rows, [{id:preferred},{id}]);
    const result = { state: "exact" as const, contractViolationCount: 0, unexplainedCount: 0, differences: {},
      baselineSummary: {}, legacySummary: {}, durationMs: 1 };
    for (const owner of [second, foreign]) {
      const other = await target(owner.workspace_id);
      assert.equal((await queueShadow(db, other, {}, {}, sha("a"))).rowCount, 0);
      assert.equal((await pendingShadow(db, other.workspaceId, preferred)).rowCount, 0);
      assert.equal((await claimShadow(db, other.workspaceId, id)).rowCount, 0);
      await db.query("SAVEPOINT isolation");
      await assert.rejects(recordShadow(db, { ...own, workspaceId: other.workspaceId }, result, {}), {code:"23514"});
      await db.query("ROLLBACK TO SAVEPOINT isolation");
    }
    const lease = (await claimShadow(db,w,id)).rows[0]!;
    assert.equal(lease.attempt, 1);
    assert.equal((await claimShadow(db,w,id)).rowCount, 0);
    const forged = { ...lease, workspace_id: foreign.workspace_id };
    assert.equal((await finishShadow(db,forged,"completed",null)).rowCount, 0);
    assert.equal((await failShadow(db,forged,false,"failure","synthetic")).rowCount, 0);
    await db.query("UPDATE signal_operational_shadow_requests SET locked_at=now()-interval '6 minutes' WHERE id=$1", [id]);
    assert.equal((await recoverShadow(db,second.workspace_id)).rowCount, 0);
    assert.equal((await recoverShadow(db,w)).rowCount, 1);
    const next = (await claimShadow(db,w,id)).rows[0]!;
    assert.equal(next.attempt, 2);
    assert.equal((await finishShadow(db,lease,"completed",null)).rowCount, 0);
    assert.equal((await failShadow(db,lease,false,"failure","synthetic")).rowCount, 0);
    assert.equal((await recordShadow(db,own,result,{})).rowCount, 1);
    assert.equal((await finishShadow(db,next,"completed",null)).rowCount, 1);
    const last = (await claimShadow(db,w,preferred)).rows[0]!;
    assert.equal((await failShadow(db,last,false,"failure","synthetic")).rowCount, 1);
    assert.equal((await pendingShadow(db,w)).rowCount, 0);
  } finally {
    await db.query("ROLLBACK");
    db.release();
    await database.end();
  }
});
