import test from "node:test";
import assert from "node:assert/strict";
import { SIGNAL_LISTENING_CYCLE_POLICY_V1 } from "@noisia/query-engine";
import {
  listSignalListeningOrphanRootsV1, measureSignalListeningRoundV1, SIGNAL_LISTENING_VALID_JOIN_SETTING_V1, type SignalListeningCycleV1,
} from "./signal-listening-cycle";

const cycle = { id: "c1", workspace_id: "w1", base_map_id: "m1", lexicon_revision: 1, policy: SIGNAL_LISTENING_CYCLE_POLICY_V1 } as unknown as SignalListeningCycleV1;

/** A database that records what it is sent, in order, and answers each read of `valid` with the given rows. */
function recorder(answer: (sql: string) => unknown[] = () => []) {
  const sent: string[] = [];
  let released = 0;
  const query = async (sql: string) => { sent.push(sql.replace(/\s+/gu, " ").trim()); return { rows: /^WITH valid/u.test(sql.trim()) ? answer(sql) : [], rowCount: 1 }; };
  return { sent, released: () => released, database: { query, connect: async () => ({ query, release: () => { released += 1; } }) } as never };
}
const reads = (sent: string[]) => sent.flatMap((sql, index) => sql.startsWith("WITH valid") ? [index] : []);

test("a round is measured with nested loops discouraged, so the joins of the answers do not depend on a row estimate", async () => {
  const db = recorder(sql => sql.includes("category_roots") ? [{ roots: 4, category_roots: 2, orphan_roots: 1, orphan_roots_probable: 1 }] : []);
  const evidence = await measureSignalListeningRoundV1(db.database, cycle, { id: "r1", round_no: 1 });
  assert.equal(evidence.category_roots, 2);
  const setting = db.sent.indexOf(SIGNAL_LISTENING_VALID_JOIN_SETTING_V1), first = reads(db.sent)[0]!;
  assert.deepEqual(db.sent.slice(0, 2), ["BEGIN", "SET TRANSACTION READ ONLY"]);
  // The setting is local to the transaction every read of the round runs in, and comes before the first of them.
  assert.ok(setting > 1 && setting < first);
  assert.ok(reads(db.sent).length >= 4 && db.sent.indexOf("COMMIT") > reads(db.sent).at(-1)!);
  assert.equal(db.released(), 1);
});

test("the posts no topic accepted are listed in a transaction of their own with the same setting", async () => {
  const db = recorder(() => [{ root_id: "a" }, { root_id: "b" }]);
  assert.deepEqual(await listSignalListeningOrphanRootsV1(db.database, cycle, { id: "r1" }), ["a", "b"]);
  assert.deepEqual(db.sent.map(sql => sql.startsWith("WITH valid") ? "read" : sql), ["BEGIN", "SET TRANSACTION READ ONLY", SIGNAL_LISTENING_VALID_JOIN_SETTING_V1, "read", "COMMIT"]);
  assert.equal(db.released(), 1);
});

test("a read that fails rolls the transaction back and gives the connection back, so the setting never outlives it", async () => {
  const db = recorder(() => { throw new Error("canceling statement due to statement timeout"); });
  await assert.rejects(listSignalListeningOrphanRootsV1(db.database, cycle, { id: "r1" }), /statement timeout/u);
  assert.equal(db.sent.at(-1), "ROLLBACK");
  assert.equal(db.released(), 1);
});
