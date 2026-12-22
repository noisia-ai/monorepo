import assert from "node:assert/strict";

// load.sql assigns interactions=n, the search term every fourth row and
// publication day n%365. Compute the expected top ten without using the reader.
export function checkRecentMillion(interactions: unknown[], requestMs: number) {
  const expected: number[] = [];
  for (let n = 1_000_000; n > 204 && expected.length < 10; n -= 4) {
    if (n % 365 >= 365 - 30) expected.push(n);
  }
  assert.deepEqual(interactions, expected, "unexpected recent engagement ranking");
  assert.ok(requestMs <= 8000, "recent engagement request exceeded 8000 ms");
}

export async function withSearchBudget(report: () => Promise<void>, check?: () => void) {
  try {
    await report();
  } catch (reportError) {
    try {
      check?.();
    } catch (checkError) {
      throw new AggregateError([reportError, checkError], "EXPLAIN report and search budget both failed");
    }
    throw reportError;
  }
  check?.();
}

export async function explainTransaction(
  client: { query(sql: string): Promise<unknown>; release(error?: boolean): void },
  explain: () => Promise<void>,
) {
  let clean = false;
  try {
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    try {
      await explain();
    } finally {
      await client.query("ROLLBACK");
      clean = true;
    }
  } finally {
    client.release(!clean);
  }
}
