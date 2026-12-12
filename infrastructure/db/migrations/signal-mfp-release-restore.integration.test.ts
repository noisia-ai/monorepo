import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

test("restore the migrated schema into a second empty PostgreSQL 17 database in CI", {
  skip: process.env.NOISIA_MFP_PG_CI !== "true"
}, () => {
  const script = fileURLToPath(new URL("../../../scripts/release/restore.mjs", import.meta.url));
  const result = execFileSync(process.execPath, [script], { encoding: "utf8" });
  assert.match(result, /Restored public tables: [1-9]\d*/);
});
