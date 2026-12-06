import type { Pool } from "pg";

/**
 * The tables an import writes to. After a large import the planner still
 * reads them by the statistics of before it: the autovacuum has not come by
 * yet, and the first query over the new rows (the summary of what was
 * received, the preparation of the text) takes a plan made for a table that
 * was empty for this brand. It took minutes instead of seconds, twice.
 */
export const WORKSPACE_IMPORT_ANALYZED_TABLES_V1 = [
  "mentions",
  "mention_query_sources",
  "signal_mention_import_memberships",
  "signal_provider_mention_observations",
  "signal_provider_mention_observation_terms",
  "import_batches",
] as const;

/**
 * Refreshes the planner's statistics of the tables an import wrote to, once
 * the import is closed. ANALYZE reads a sample, takes no lock that stops a
 * read or a write, and runs outside any transaction. It never fails the
 * import: the rows are in, and stale statistics are slow, not wrong. A table
 * that could not be analyzed is named in the log and the rest still are.
 */
export async function refreshWorkspaceImportStatisticsV1(database: Pick<Pool, "query">, importBatchId: string): Promise<{ analyzed: string[]; skipped: string[] }> {
  const analyzed: string[] = [], skipped: string[] = [];
  for (const table of WORKSPACE_IMPORT_ANALYZED_TABLES_V1) {
    try { await database.query(`ANALYZE ${table}`); analyzed.push(table); }
    catch (error) {
      skipped.push(table);
      console.warn("[workspace-import] ANALYZE skipped after a completed import", { importBatchId, table, error: error instanceof Error ? error.message : String(error) });
    }
  }
  return { analyzed, skipped };
}
