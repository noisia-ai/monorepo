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
