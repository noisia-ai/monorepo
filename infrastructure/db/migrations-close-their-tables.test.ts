import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

/**
 * A table made in `public` with nothing else is read and written through the public API with the anonymous key: the
 * platform grants that by default. So a migration that makes a table closes it in the same file: row level security
 * on, and everything revoked from PUBLIC and from the two roles of the public API. Checked from the first migration
 * after which every one does it this way; the ones before were closed by other means and are not re-read here.
 */
const FIRST = 304;
const dir = new URL("./migrations/", import.meta.url);
const migrations = readdirSync(dir).filter(name => /^\d{4}_.+\.sql$/u.test(name) && Number(name.slice(0, 4)) >= FIRST).sort();

test("a migration that makes a table closes it in the same file", () => {
  assert.ok(migrations.length >= 5, "the migrations are where this test looks for them");
  let tables = 0;
  for (const name of migrations) {
    const sql = readFileSync(new URL(name, dir), "utf8").replace(/--.*$/gmu, "");
    for (const match of sql.matchAll(/CREATE TABLE (?:IF NOT EXISTS )?(?:public\.)?"?([a-z_0-9]+)"?/giu)) {
      const table = match[1]!; tables += 1;
      assert.match(sql, new RegExp(`ALTER TABLE (?:public\\.)?"?${table}"? ENABLE ROW LEVEL SECURITY`, "iu"), `${name}: ${table} has row level security on`);
      assert.match(sql, new RegExp(`REVOKE ALL ON TABLE (?:public\\.)?"?${table}"? FROM PUBLIC`, "iu"), `${name}: ${table} is revoked from PUBLIC`);
      assert.match(sql, new RegExp(`REVOKE ALL ON TABLE (?:public\\.)?"?${table}"? FROM %I`, "iu"), `${name}: ${table} is revoked from the roles of the public API`);
      assert.match(sql, /ARRAY\['anon','authenticated'\]/u, `${name}: both roles of the public API`);
    }
    if (/SET lock_timeout/iu.test(sql)) assert.match(sql, /RESET lock_timeout;\s*$/u, `${name}: gives the lock wait back at the end`);
  }
  assert.ok(tables >= 4, "and it found the tables they make");
});
