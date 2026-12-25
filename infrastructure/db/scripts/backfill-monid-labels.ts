import { parseArgs } from "node:util";
import pg from "pg";
import { backfillMonidLabels, backfillMonidReviews } from "../monid-backfill";
import { getDatabaseSslConfig, requireSafeDatabaseReadTarget, requireSafeDatabaseWriteTarget } from "../seeds/connection";

async function main() {
  const { values: { workspace, apply, reviews } } = parseArgs({
    options: { reviews: { type: "boolean" }, workspace: { type: "string" }, apply: { type: "boolean", default: false } },
  });
  const url = process.env.DATABASE_URL;
  if (!url || !workspace || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/iu.test(workspace)) {
    throw Error("usage");
  }
  const check = apply ? requireSafeDatabaseWriteTarget : requireSafeDatabaseReadTarget;
  check(url, { operation: "backfill Monid labels", allowRemoteEnv: "NOISIA_MONID_LABELS_ALLOW_REMOTE" });
  const pool = new pg.Pool({ connectionString: url, ssl: getDatabaseSslConfig(), max: 1 });
  try {
    console.log(JSON.stringify({ apply, ...await (reviews ? backfillMonidReviews : backfillMonidLabels)(pool, workspace, apply) }));
  } finally {
    await pool.end();
  }
}
main().catch(error => {
  console.error("Monid backfill failed. Check DATABASE_URL, remote target and --workspace UUID [--reviews] [--apply].",
    error instanceof pg.DatabaseError ? error.code : "");
  process.exitCode = 1;
});
