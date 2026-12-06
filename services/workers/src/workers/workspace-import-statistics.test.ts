import assert from "node:assert/strict";
import test from "node:test";
import { refreshWorkspaceImportStatisticsV1, WORKSPACE_IMPORT_ANALYZED_TABLES_V1 } from "./workspace-import-statistics";

const batch = "00000000-0000-4000-8000-000000000001";

test("a closed import refreshes the statistics of every table it wrote to, one statement each and outside a transaction", async () => {
  const statements: string[] = [];
  const result = await refreshWorkspaceImportStatisticsV1({ query: (async (sql: string) => { statements.push(sql); return { rows: [] }; }) as never }, batch);
  assert.deepEqual(statements, WORKSPACE_IMPORT_ANALYZED_TABLES_V1.map(table => `ANALYZE ${table}`));
  assert.equal(statements.some(sql => /BEGIN|COMMIT|VACUUM/iu.test(sql)), false);
  assert.deepEqual(result, { analyzed: [...WORKSPACE_IMPORT_ANALYZED_TABLES_V1], skipped: [] });
  // The names are fixed in the code: nothing of the request reaches the statement.
  for (const table of WORKSPACE_IMPORT_ANALYZED_TABLES_V1) assert.match(table, /^[a-z_]+$/u);
});

test("a table that cannot be analyzed never fails the import: it is named and the rest are still analyzed", async () => {
  const warn = console.warn; const warnings: unknown[][] = [];
  console.warn = (...args: unknown[]) => { warnings.push(args); };
  try {
    const result = await refreshWorkspaceImportStatisticsV1({ query: (async (sql: string) => {
      if (sql === "ANALYZE mention_query_sources") throw new Error("canceling statement due to lock timeout");
      return { rows: [] };
    }) as never }, batch);
    assert.deepEqual(result.skipped, ["mention_query_sources"]);
    assert.equal(result.analyzed.length, WORKSPACE_IMPORT_ANALYZED_TABLES_V1.length - 1);
    assert.equal(warnings.length, 1);
    assert.deepEqual((warnings[0]![1] as { table: string; importBatchId: string }).table, "mention_query_sources");
  } finally { console.warn = warn; }
});
