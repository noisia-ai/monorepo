import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import pg from "pg";

test("pre-promotion SQL passes on migrated PG17 and detects schema and grant drift", {
  skip: process.env.NOISIA_MFP_PG_CI !== "true"
}, async () => {
  const url = new URL(process.env.DATABASE_URL!);
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.pathname, "/noisia_mfp_ci");
  const sql = await readFile(new URL("../../../scripts/release/verify-public-schema.sql", import.meta.url), "utf8");
  const client = new pg.Client({ connectionString: url.href });
  await client.connect();
  try {
    await client.query("BEGIN READ ONLY");
    assert.equal((await client.query("SELECT current_setting('server_version_num')::int / 10000 AS major")).rows[0].major, 17);
    assert.deepEqual((await client.query(sql)).rows, []);
    await client.query("ROLLBACK");
    // Negative controls exist only in this local CI transaction.
    await client.query("BEGIN");
    await client.query("CREATE TABLE public.release_acl_probe (id integer GENERATED ALWAYS AS IDENTITY)");
    await client.query("CREATE VIEW public.release_view_probe AS SELECT id FROM public.release_acl_probe");
    await client.query("GRANT SELECT(id) ON public.release_acl_probe TO PUBLIC");
    await client.query("GRANT SELECT ON public.release_view_probe TO authenticated");
    await client.query("GRANT USAGE ON SEQUENCE public.release_acl_probe_id_seq TO anon");
    await client.query("ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO authenticated");
    const findings = (await client.query(sql)).rows;
    for (const [reason, principal, object] of [
      ["rls_disabled", null, "release_acl_probe"],
      ["public_grant", "PUBLIC", "release_acl_probe"],
      ["effective_access", "authenticated", "release_view_probe"],
      ["effective_access", "anon", "release_acl_probe_id_seq"],
      ["default_grant", "authenticated", "tables"]
    ]) assert.ok(findings.some(r => r.reason === reason && r.principal === principal && r.object_name === object));
  } finally {
    try { await client.query("ROLLBACK"); } finally { await client.end(); }
  }
});
