import assert from "node:assert/strict";
import test from "node:test";
import { checkRecentMillion } from "./recent";

const ranking = [999732, 999728, 999724, 999720, 999716, 999712, 999708, 999368, 999364, 999360];
test("recent at 1M validates the complete ranking and the full request budget", () => {
  checkRecentMillion(ranking, 8000);
  assert.throws(() => checkRecentMillion([...ranking].reverse(), 1), /ranking/);
  assert.throws(() => checkRecentMillion([1_000_000, ...ranking.slice(1)], 1), /ranking/);
  assert.throws(() => checkRecentMillion(ranking, 8001), /8000/);
});

test("budget is checked even when the EXPLAIN or writing its report fails", async () => {
  const { withSearchBudget } = await import("./recent");
  let checks = 0;
  await assert.rejects(
    withSearchBudget(
      async () => {
        throw Error("explain");
      },
      () => {
        checks++;
      },
    ),
    /explain/,
  );
  assert.equal(checks, 1);
  await assert.rejects(
    withSearchBudget(
      async () => {},
      () => checkRecentMillion(ranking, 8001),
    ),
    /8000/,
  );
});

test("preserves EXPLAIN and budget failures together", async () => {
  const { withSearchBudget } = await import("./recent");
  const report = Error("EXPLAIN"),
    check = Error("budget");
  await assert.rejects(
    withSearchBudget(
      async () => {
        throw report;
      },
      () => {
        throw check;
      },
    ),
    (error) => {
      assert.ok(error instanceof AggregateError);
      assert.deepEqual(error.errors, [report, check]);
      return true;
    },
  );
});

test("failed EXPLAIN rolls back before releasing the client", async () => {
  const { explainTransaction } = await import("./recent");
  const events: string[] = [];
  const client = {
    query: async (sql: string) => {
      events.push(sql.split(" ")[0]!);
    },
    release: () => {
      events.push("release");
    },
  };
  await assert.rejects(
    explainTransaction(client, async () => {
      throw Error("EXPLAIN");
    }),
    /EXPLAIN/,
  );
  assert.deepEqual(events, ["BEGIN", "ROLLBACK", "release"]);
});
