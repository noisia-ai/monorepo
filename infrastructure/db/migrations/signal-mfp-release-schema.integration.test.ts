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
    const baseline = (await client.query(sql)).rows;
    const inventory = await readFile(new URL("../../../scripts/release/inventory-routines.sql", import.meta.url), "utf8");
    const routines = (await client.query(inventory)).rows;
    assert.ok(routines.length > 0);
    console.log("STUDIO_ACL", JSON.stringify({
      routines: routines.length, extension: routines.filter(r => r.extension).length,
      definer: routines.filter(r => r.security_definer).length,
      service: routines.filter(r => r.effective_roles.includes("service_role")).length,
      exposed: baseline.filter(r => r.reason === "function_execute").length
    }));
    const installed = (await client.query("SELECT to_regrole('noisia_agent_reader') IS NOT NULL AS ready")).rows[0].ready;
    assert.deepEqual(baseline,
      installed ? [] : [{ reason: "reader_missing", principal: "noisia_agent_reader", object_name: "agent_read" }]);
    await client.query("ROLLBACK");
    // Negative controls exist only in this local CI transaction.
    await client.query("BEGIN");
    await client.query("CREATE TABLE public.release_acl_probe (id integer GENERATED ALWAYS AS IDENTITY)");
    await client.query("CREATE VIEW public.release_view_probe AS SELECT id FROM public.release_acl_probe");
    await client.query("GRANT SELECT(id) ON public.release_acl_probe TO PUBLIC");
    await client.query("GRANT SELECT ON public.release_view_probe TO authenticated");
    await client.query("GRANT USAGE ON SEQUENCE public.release_acl_probe_id_seq TO anon");
    await client.query("ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO authenticated");
    await client.query("CREATE FUNCTION public.release_fn_probe() RETURNS integer LANGUAGE sql AS 'SELECT 1'");
    await client.query("CREATE FUNCTION public.release_fn_probe(integer) RETURNS integer LANGUAGE sql AS 'SELECT $1'");
    const probes = (await client.query(inventory)).rows.filter(r => r.signature.includes("release_fn_probe"));
    assert.equal(probes.length, 2);
    for (const probe of probes) {
      assert.equal(probe.public_execute, false);
      assert.ok(!probe.effective_roles.some((role: string) => ["anon","authenticated"].includes(role)));
    }
    assert.equal((await client.query("SELECT public.release_fn_probe(42) AS result")).rows[0].result, 42);
    await client.query("GRANT EXECUTE ON FUNCTION public.release_fn_probe() TO PUBLIC");
    if (!installed) await client.query("CREATE ROLE noisia_agent_reader NOLOGIN NOINHERIT");
    await client.query("GRANT USAGE ON SCHEMA public TO noisia_agent_reader");
    await client.query("GRANT UPDATE(id) ON public.release_acl_probe TO noisia_agent_reader");
    const findings = (await client.query(sql)).rows;
    for (const [reason, principal, object] of [
      ["rls_disabled", null, "release_acl_probe"],
      ["public_grant", "PUBLIC", "release_acl_probe"],
      ["effective_access", "authenticated", "release_view_probe"],
      ["effective_access", "anon", "release_acl_probe_id_seq"],
      ["reader_schema", "noisia_agent_reader", "public"],
      ["reader_relation", "noisia_agent_reader", "public.release_acl_probe"],
      ["reader_execute", "noisia_agent_reader", "public.release_fn_probe()"],
      ...["PUBLIC","anon","authenticated"].map(role => ["function_execute",role,"public.release_fn_probe()"]),
      ["default_grant", "authenticated", "tables"]
    ]) assert.ok(findings.some(r => r.reason === reason && r.principal === principal && r.object_name === object));
    await client.query("REVOKE EXECUTE ON FUNCTION public.release_fn_probe() FROM PUBLIC");
    await client.query("GRANT EXECUTE ON FUNCTION public.release_fn_probe() TO anon");
    const direct = (await client.query(sql)).rows.filter(r => r.object_name === "public.release_fn_probe()");
    assert.deepEqual(direct.map(r => r.principal), ["anon"]);
  } finally {
    try { await client.query("ROLLBACK"); } finally { await client.end(); }
  }
});
