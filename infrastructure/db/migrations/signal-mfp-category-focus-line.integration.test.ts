// It carries the `signal-mfp-` name only because the migrated-schema job of CI runs the tests named so, and it is the
// only disposable PostgreSQL the project has (NOI-151). It reads no table: it asks PostgreSQL to evaluate one expression.
import assert from "node:assert/strict";
import test from "node:test";
import type { Pool } from "pg";
import { signalCategoryFocusLeavesSqlV1, signalCategoryFocusLeavesV1, type SignalCategoryFocusLabelV1 } from "@noisia/query-engine";

type Case = { choice: SignalCategoryFocusLabelV1 | null; probabilities: Record<string, number> | null; content_type: string | null };
const passing = (probability: number, content_type: string | null = "article"): Case =>
  ({ choice: "passing", probabilities: { about: 0, passing: probability, other_sense: 0 }, content_type });

test("a mention leaves the universe on the same side of its line whether the database counts it or the code does", {
  skip: process.env.NOISIA_MFP_PG_CI !== "true", timeout: 60_000
}, async () => {
  assert.ok(["127.0.0.1", "localhost"].includes(new URL(process.env.DATABASE_URL ?? "postgresql://unset").hostname),
    "this test only runs against a local disposable PostgreSQL");
  const { openDatabase } = await import(new URL("../../../scripts/dev-corpus/guard.mjs", import.meta.url).href);
  const pool: Pool = await openDatabase();
  try {
    const exclusion = { article: 0.9, comment: 0.75 };
    const cases: Case[] = [
      // The edge, a hair under it and a hair over it.
      passing(0.8996), passing(0.9), passing(0.9004),
      // What rounding would move: to thousandths (0.8996 → 0.9) or to single precision (0.89999999 → 0.9).
      passing(0.8999), passing(0.89999999), passing(0.9000000000000001), passing(0.8999999999999999), passing(1), passing(0),
      // Another kind of text has its own line; a kind without one, or a mention without a kind, loses nothing.
      passing(0.75, "comment"), passing(0.7499, "comment"), passing(0.99, "tweet"), passing(0.99, null),
      // The other label that leaves, the one that never does, and an answer that is not there or is not whole.
      { choice: "other_sense", probabilities: { about: 0.05, passing: 0.05, other_sense: 0.9 }, content_type: "article" },
      { choice: "other_sense", probabilities: { about: 0.05, passing: 0.9, other_sense: 0.05 }, content_type: "article" },
      { choice: "about", probabilities: { about: 0.99, passing: 0.01, other_sense: 0 }, content_type: "article" },
      { choice: null, probabilities: null, content_type: "article" },
      { choice: "passing", probabilities: null, content_type: "article" },
      { choice: "passing", probabilities: { about: 0.1 }, content_type: "article" },
    ];
    const expression = signalCategoryFocusLeavesSqlV1({ choice: "c.choice", probabilities: "c.probabilities", content_type: "c.content_type", exclusion: "$2::jsonb" });
    const { rows } = await pool.query<{ n: number; leaves: boolean | null }>(`SELECT c.n,${expression} leaves
      FROM jsonb_to_recordset($1::jsonb) AS c(n int, choice text, probabilities jsonb, content_type text) ORDER BY c.n`,
      [JSON.stringify(cases.map((one, at) => ({ n: at, ...one }))), JSON.stringify(exclusion)]);
    const inDatabase = rows.map(row => row.leaves);
    const inCode = cases.map(one => signalCategoryFocusLeavesV1({ label: one.choice, chosen_probability: one.choice ? one.probabilities?.[one.choice] : null,
      content_type: one.content_type, exclusion }));
    assert.equal(rows.length, cases.length);
    assert.deepEqual(inDatabase, inCode, "the database and the code disagree on which mentions leave");
    // And both say what the rule says: exact, at or over the line.
    assert.deepEqual(inCode, [false, true, true, false, false, true, false, true, false, true, false, false, false, true, false, false, false, false, false]);
    // With no line for any kind, which is how it starts, nothing leaves in either place.
    const off = await pool.query<{ leaves: boolean }>(`SELECT ${expression} leaves FROM jsonb_to_recordset($1::jsonb) AS c(n int, choice text, probabilities jsonb, content_type text)`,
      [JSON.stringify(cases.map((one, at) => ({ n: at, ...one }))), "{}"]);
    assert.ok(off.rows.every(row => row.leaves === false) && cases.every(one => !signalCategoryFocusLeavesV1({ label: one.choice,
      chosen_probability: one.choice ? one.probabilities?.[one.choice] : null, content_type: one.content_type, exclusion: {} })));
  } finally { await pool.end(); }
});
