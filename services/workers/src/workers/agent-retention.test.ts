import assert from "node:assert/strict";
import test from "node:test";
import { startAgentEventRetention } from "./agent-retention";

test("one retention tick drains full batches, stops on a short batch and closes", async () => {
  const pending = [500, 500, 1, 0];
  const db = { query: async () => ({ rowCount: pending.shift() }) } as unknown as Parameters<
    typeof startAgentEventRetention
  >[0];
  await startAgentEventRetention(db).close();
  assert.deepEqual(pending, [0]);
});

test("an event backlog cannot keep close waiting beyond twenty batches", async () => {
  let calls = 0;
  const db = { query: async () => ({ rowCount: ++calls <= 25 ? 500 : 0 }) } as unknown as Parameters<
    typeof startAgentEventRetention
  >[0];
  await startAgentEventRetention(db).close();
  assert.equal(calls, 20);
});
