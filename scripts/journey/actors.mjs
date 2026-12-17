import { createRequire } from "node:module";
import { resolve } from "node:path";
import assert from "node:assert/strict";

const { Pool } = createRequire(resolve("infrastructure/db/package.json"))("pg");

export function connect() {
  const url = new URL(process.env.DATABASE_URL);
  assert.equal(url.hostname, "127.0.0.1");
  assert.match(url.pathname, /^\/journey_[a-z0-9]+$/);
  return new Pool({ connectionString: url.href, ssl: false, max: 4 });
}

export async function actor(db, run, kind, org = null) {
  const subject = kind + "-" + run;
  const role = { team: "noisia_admin", admin: "client_admin", reader: "client_viewer" }[kind];
  const {
    rows: [who],
  } = await db.query(
    `INSERT INTO users(email,user_type,primary_role,status,organization_id)
    VALUES($1,$2,$3,'active',$4) RETURNING id`,
    [subject + "@example.invalid", kind === "team" ? "noisia_internal" : "client", role, org],
  );
  await db.query(
    `INSERT INTO studio_identity_bindings(user_id,issuer,subject)
    VALUES($1,'https://identity.example.invalid',$2)`,
    [who.id, subject],
  );
  return who.id;
}

export async function grantClients(db, run, slug) {
  const {
    rows: [scope],
  } = await db.query(
    `SELECT b.id brand,b.organization_id organization,w.id workspace,
    c.opened_by_user_id actor FROM brands b JOIN signal_workspaces w ON w.brand_id=b.id
    JOIN brand_onboarding_conversations c ON c.brand_id=b.id JOIN onboarding_agent_sessions j ON j.conversation_id=c.id
    WHERE b.slug=$1 AND w.organization_id=b.organization_id`,
    [slug],
  );
  assert.ok(scope, "managed onboarding created brand and workspace");
  for (const kind of ["admin", "reader"]) {
    const id = await actor(db, run, kind, scope.organization);
    await db.query(
      "INSERT INTO user_brand_access(user_id,brand_id,access_level,granted_by_user_id) VALUES($1,$2,$3,$4)",
      [id, scope.brand, kind === "admin" ? "admin" : "read", scope.actor],
    );
  }
  return scope;
}
