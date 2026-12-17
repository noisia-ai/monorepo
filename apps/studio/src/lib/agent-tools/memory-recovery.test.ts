import test from "node:test";
import assert from "node:assert/strict";
import { recoverStore } from "./memory-recovery";

const store = {
  id: "original",
  metadata: { slot: "own" },
  name: "brand-own",
  archived_at: null as string | null,
};
function fixture(entries: (typeof store)[]) {
  let calls = 0,
    claims = 0;
  const stores = {
    async *list(args: unknown) {
      assert.deepEqual(args, { include_archived: true });
      yield* entries;
    },
    async create(params: unknown) {
      assert.deepEqual(params, { name: "brand-own", metadata: { slot: "own" } });
      calls++;
      return { id: "new" };
    },
  } as unknown as Parameters<typeof recoverStore>[0];
  return {
    run: () => recoverStore(stores, "own", async () => ++claims === 1),
    counts: () => [claims, calls],
  };
}
test("recover a missing binding by exact metadata without creating another memory", async () => {
  const f = fixture([{ ...store, id: "foreign", metadata: { slot: "other" } }, store]);
  assert.equal(await f.run(), "original");
  assert.deepEqual(f.counts(), [0, 0]);
});
test("one delayed retry can recreate a missing store after failed initialization", async () => {
  const f = fixture([]);
  const values = await Promise.all([f.run(), f.run()]);
  assert.deepEqual(values, ["new", undefined]);
  assert.deepEqual(f.counts(), [2, 1]);
});
test("ambiguous or retired memories cannot be mounted or duplicated", async () => {
  for (const entries of [
    [store, store],
    [{ ...store, name: "other" }],
    [{ ...store, archived_at: "retired" }],
  ]) {
    const f = fixture(entries);
    await assert.rejects(f.run(), /memory_conflict/);
    assert.deepEqual(f.counts(), [0, 0]);
  }
});
