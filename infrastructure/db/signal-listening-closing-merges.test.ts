import test from "node:test";
import assert from "node:assert/strict";
import { setAsideSignalListeningCycleV1, signalListeningCarriedClosingMergesV1 } from "./signal-listening-cycle";

const catalog = [{ topic_key: "bitter" }, { topic_key: "bitterness" }, { topic_key: "price" }];

test("a merge the last pass asked for travels with the map while both of its topics are still in it", () => {
  const review = { settling: true, closing_merges: [{ stays: "bitter", folded: "bitterness" }, { stays: "price", folded: "auction" }] };
  assert.deepEqual(signalListeningCarriedClosingMergesV1(review, catalog), [{ stays: "bitter", folded: "bitterness" }]);
  // Once a round folds the two itself, or drops one of them, there is nothing left to carry.
  assert.deepEqual(signalListeningCarriedClosingMergesV1(review, [{ topic_key: "bitter" }, { topic_key: "price" }]), []);
});

test("a review without merges, or with something else in their place, carries nothing", () => {
  for (const review of [null, undefined, {}, { closing_merges: "bitter" }, { closing_merges: [null, 3, { stays: "bitter" }, { stays: "bitter", folded: "bitter" }] }]) {
    assert.deepEqual(signalListeningCarriedClosingMergesV1(review, catalog), []);
  }
});

type Call = { sql: string; params: unknown[] };
const may = { workspace_status: "active", brand_status: "active", organization_status: "active", brand_same_organization: true, actor_status: "active",
  user_type: "noisia_internal", primary_role: "noisia_admin", same_organization: true, brand_access_level: null };
const aside = { workspace_id: "00000000-0000-4000-8000-000000000002", actor_user_id: "00000000-0000-4000-8000-000000000009", cycle_id: "00000000-0000-4000-8000-0000000000c1",
  reason: "its purity sample left half the batches unread" };
/** A database that answers by the shape of the statement and keeps every statement it was sent. */
function store(found: Record<string, unknown> | null, has: { active?: boolean; study?: boolean; edit?: boolean } = {}) {
  const calls: Call[] = [];
  const query = async (sql: string, params: unknown[] = []) => {
    calls.push({ sql, params });
    const rows = sql.includes("brand_same_organization") ? [may] : sql.includes("FROM signal_listening_cycles cycle WHERE id=$1") ? (found ? [found] : [])
      : sql.includes("FROM signal_studies") ? (has.study ? [{ ok: 1 }] : []) : sql.includes("status IN('queued','running')") ? (has.active ? [{ ok: 1 }] : [])
      : sql.includes("FROM signal_listening_human_edits") ? (has.edit ? [{ ok: 1 }] : []) : [];
    return { rows, rowCount: rows.length || 1 };
  };
  return { calls, database: { query, connect: async () => ({ query, release: () => undefined }) } as never };
}
const finished = { id: aside.cycle_id, status: "completed", stop_reason: "stagnation", completed_at: "2026-12-05 19:13:02+00", last: true };
const written = (calls: Call[]) => calls.find(call => call.sql.startsWith("UPDATE signal_listening_cycles SET status='canceled'"));
const refused = (code: string) => (error: { code?: string }) => error.code === code;

test("the last finished loop is set aside without deleting anything, and its receipt says who, when and why", async () => {
  const { calls, database } = store(finished);
  assert.deepEqual(await setAsideSignalListeningCycleV1({ database, ...aside }), { cycle_id: aside.cycle_id, set_aside: true, already: false });
  const update = written(calls)!;
  assert.match(update.sql, /receipt=receipt\|\|jsonb_build_object\('set_aside'/u, "added to the receipt, which keeps the rest");
  assert.match(update.sql, /'status_before','completed','stop_reason',stop_reason/u);
  assert.deepEqual(update.params, [aside.cycle_id, aside.actor_user_id, aside.reason]);
  assert.equal(calls.some(call => /^\s*DELETE/iu.test(call.sql)), false);
  // The map and the studies read the last loop that is completed: only the last one can be set aside, with nothing in flight.
  assert.match(calls.find(call => call.sql.includes("FROM signal_listening_cycles cycle WHERE id=$1"))!.sql, /later\.status='completed' AND later\.completed_at>cycle\.completed_at/u);
  // Asked twice, the second time changes nothing.
  const again = store({ ...finished, status: "canceled" });
  assert.deepEqual(await setAsideSignalListeningCycleV1({ database: again.database, ...aside }), { cycle_id: aside.cycle_id, set_aside: false, already: true });
  assert.equal(written(again.calls), undefined);
});

test("a loop is not set aside when it is not the last finished one, or once something was built on it", async () => {
  const no = async (found: Record<string, unknown> | null, has: Parameters<typeof store>[1], code: string, change: Partial<typeof aside> = {}) => {
    const { calls, database } = store(found, has);
    await assert.rejects(setAsideSignalListeningCycleV1({ database, ...aside, ...change }), refused(code), code);
    assert.equal(written(calls), undefined, code);
  };
  await no(null, {}, "listening_cycle_not_found");
  await no({ ...finished, last: false }, {}, "listening_cycle_not_the_last_finished");
  await no({ ...finished, status: "failed" }, {}, "listening_cycle_not_the_last_finished");
  await no({ ...finished, status: "running" }, {}, "listening_cycle_not_the_last_finished");
  await no(finished, { active: true }, "listening_run_active");
  await no(finished, { study: true }, "listening_cycle_in_use");
  // The same read finds a study in flight, which may be about to take the loop's topics.
  const asked = store(finished);
  await setAsideSignalListeningCycleV1({ database: asked.database, ...aside });
  assert.match(asked.calls.find(call => call.sql.includes("FROM signal_studies"))!.sql, /state#>>'\{category_topics,cycle_id\}'=\$2 OR status IN\('queued','running'\)/u);
  await no(finished, { edit: true }, "listening_cycle_edited");
  await no(finished, {}, "listening_request_invalid", { reason: "short" });
  await no(finished, {}, "listening_request_invalid", { cycle_id: "not-a-uuid" });
});
