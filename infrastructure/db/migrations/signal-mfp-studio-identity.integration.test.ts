import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import pg from "pg";

test("issuer and account bindings are unique and demotion does not reopen bootstrap", {
  skip: process.env.NOISIA_MFP_PG_CI !== "true"
}, async () => {
  const url = new URL(process.env.DATABASE_URL!);
  assert.ok(["127.0.0.1", "localhost"].includes(url.hostname));
  const client = new pg.Client({ connectionString: url.href });
  await client.connect();
  try {
    await client.query("BEGIN");
    const [one, two] = [randomUUID(), randomUUID()];
    for (const id of [one, two]) await client.query(
      "INSERT INTO users (id,email,primary_role,user_type,status) VALUES ($1,$2,'client_viewer','client','active')",
      [id, id + "@example.invalid"]);
    const bind = "INSERT INTO studio_identity_bindings (user_id,issuer,subject) VALUES ($1,'https://identity.invalid',$2) ON CONFLICT DO NOTHING";
    assert.equal((await client.query(bind, [one, one])).rowCount, 1);
    assert.equal((await client.query(bind, [one, two])).rowCount, 0);
    assert.equal((await client.query(bind, [two, one])).rowCount, 0);
    await client.query("UPDATE users SET primary_role='noisia_admin', user_type='noisia_internal' WHERE id=$1", [one]);
    await client.query("UPDATE users SET primary_role='client_viewer', user_type='client' WHERE id=$1", [one]);
    assert.equal((await client.query("SELECT singleton FROM studio_admin_bootstrap")).rowCount, 1);
  } finally {
    await client.query("ROLLBACK");
    await client.end();
  }
});
