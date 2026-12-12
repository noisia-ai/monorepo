import test from "node:test";
import assert from "node:assert/strict";
import pg from "pg";

test("public relations deny both API roles and every stored table uses row security", {
  skip: process.env.NOISIA_MFP_PG_CI !== "true"
}, async () => {
  const url = new URL(process.env.DATABASE_URL!);
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.pathname, "/noisia_mfp_ci");
  const client = new pg.Client({ connectionString: url.href });
  await client.connect();
  try {
    await client.query("BEGIN");
    assert.equal((await client.query("SELECT FROM pg_roles WHERE rolname IN ('anon','authenticated')")).rowCount, 2);
    assert.ok((await client.query("SELECT FROM pg_tables WHERE schemaname='public'")).rowCount);
    // Probe defaults under the actual migration role. RLS is explicit for new tables.
    await client.query("CREATE TABLE public.acl_probe (id int GENERATED ALWAYS AS IDENTITY)");
    await client.query("ALTER TABLE public.acl_probe ENABLE ROW LEVEL SECURITY");
    await client.query("CREATE VIEW public.acl_probe_view AS SELECT id FROM public.acl_probe");
    const unexpected = await client.query(`
SELECT c.relname, c.relkind, r.rolname, c.relrowsecurity
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
CROSS JOIN pg_roles r
WHERE n.nspname='public' AND r.rolname IN ('anon','authenticated')
AND c.relkind IN ('r','p','v','m','f','S')
AND ((c.relkind IN ('r','p') AND NOT c.relrowsecurity)
  OR CASE WHEN c.relkind='S' THEN has_sequence_privilege(r.oid,c.oid,'USAGE,SELECT,UPDATE')
     ELSE has_table_privilege(r.oid,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
       OR has_any_column_privilege(r.oid,c.oid,'SELECT,INSERT,UPDATE,REFERENCES') END)
ORDER BY 1,3;
    `);
    assert.deepEqual(unexpected.rows, []);
  } finally {
    try { await client.query("ROLLBACK"); } finally { await client.end(); }
  }
});
