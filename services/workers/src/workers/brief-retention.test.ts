import assert from "node:assert/strict";
import test from "node:test";
import type Anthropic from "@anthropic-ai/sdk";
import { startBriefRetention } from "./brief-retention";

test("worker drains remote sessions without traffic, acknowledging 404 but retaining failures", async () => {
  const done: string[] = [];
  const client = {
    beta: {
      files: {
        async *list() {
          yield { id: "output", downloadable: true };
        },
        delete: async () => {
          throw { status: 404 };
        },
      },
      sessions: {
        delete: async (id: string) => {
          throw { status: id === "gone" ? 404 : 503 };
        },
      },
    },
  } as unknown as Anthropic;
  const db = {
    query: async (sql: string, args: string[]) => {
      if (sql.includes("SET deleted_at")) done.push(args[0]!);
      return { rows: sql.includes("RETURNING remote_id") ? [{ remote_id: "gone" }, { remote_id: "retry" }] : [] };
    },
  } as unknown as Parameters<typeof startBriefRetention>[0];
  await startBriefRetention(db, client).close();
  assert.deepEqual(done, ["gone"]);
});

for (const [name, fails, batches] of [
  ["expiry failure does not stop remote cleanup", true, 1],
  ["drains full batches until a short batch", false, 3],
  ["limits remote cleanup to twenty batches per tick", false, 20],
] as const) {
  test(name, async () => {
    let drains = 0;
    const client = {
      beta: { files: { async *list() {} }, sessions: { delete: async () => {} } },
    } as unknown as Anthropic;
    const db = {
      async query(sql: string) {
        if (fails && sql.includes("WITH expired")) throw Error("synthetic expiry failure");
        if (!sql.includes("RETURNING remote_id")) return { rows: [] };
        drains++;
        const full = drains < batches || (batches === 20 && drains === 20);
        return { rows: Array.from({ length: full ? 5 : 1 }, (_, i) => ({ remote_id: String(i) })) };
      },
    } as unknown as Parameters<typeof startBriefRetention>[0];
    await startBriefRetention(db, client).close();
    assert.equal(drains, batches);
  });
}
