import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import type { Pool } from "pg";
import { createProcessingPolicyIdentitiesV1 } from "./signal-processing-policy.fixture";
import { readBrandIdentity, readBrandPageIndex, readBrandPageRows, readBrandSummaries } from "../studio-administration";
import { probeDatabase } from "../studio-health";

test("the cross-organization registry requires active internal access in every read, including page counts", {
  skip: process.env.NOISIA_MFP_PG_CI !== "true"
}, async () => {
  const { openDatabase } = await import(new URL("../../../scripts/dev-corpus/guard.mjs", import.meta.url).href);
  const database: Pool = await openDatabase();
  const db = await database.connect();
  try {
    await db.query("BEGIN");
    const { first, second, foreign, actors } = await createProcessingPolicyIdentitiesV1({ database, scoped: db });
    assert.equal(await probeDatabase(db), undefined);
    const args = { query: "", organization: first.organization_id, status: "active", page: 99, pageSize: 2 };
    const ids = [first.brand_id, second.brand_id].sort();
    const index = await readBrandPageIndex(db, actors.internal, args);
    assert.deepEqual(index.rows.map(r => r.brand_id), ids);
    assert.deepEqual(index.rows.map(r => [r.total_count, r.safe_page]), [[2,1],[2,1]]);
    const rows = await readBrandPageRows(db, actors.internal, [...ids].reverse());
    assert.deepEqual(rows.rows.map(r => r.brand_id), ids);
    const summaries = await readBrandSummaries(db, actors.internal, foreign.brand_id, {});
    assert.deepEqual(summaries.rows.map(r => r.workspace_id), [foreign.workspace_id]);
    const detail = await readBrandIdentity(db, first.brand_id, { id: actors.internal });
    assert.deepEqual(detail.rows.map(r => r.workspace_id), [first.workspace_id]);
    await db.query("UPDATE users SET status='suspended' WHERE id=$1", [actors.internal]);
    for (const id of [actors.internal, actors.firstAdmin, actors.foreignAdmin, actors.suspended]) {
      assert.deepEqual((await readBrandPageIndex(db, id, args)).rows, [{ brand_id: null, total_count: 0, safe_page: 1 }]);
      assert.equal((await readBrandPageRows(db, id, ids)).rowCount, 0);
      assert.equal((await readBrandSummaries(db, id, foreign.brand_id, {})).rowCount, 0);
      assert.equal((await readBrandIdentity(db, second.brand_id, { id })).rowCount, 0);
    }
  } finally {
    await db.query("ROLLBACK");
    db.release();
    await database.end();
  }
});
