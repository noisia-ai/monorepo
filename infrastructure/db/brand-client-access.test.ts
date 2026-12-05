import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  BRAND_CLIENT_ACCESS_LEVEL_V1, BRAND_CLIENT_ROLES_V1, BrandClientAccessError, acceptInvitationBrandGrantsV1, brandClientEmailV1,
  inviteBrandClientV1, listBrandClientAccessV1, revokeBrandClientAccessV1, revokeBrandInvitationV1
} from "./brand-client-access";

const rejects = (work: Promise<unknown>, code: string, status: number) => assert.rejects(work, (error: unknown) =>
  error instanceof BrandClientAccessError && error.code === code && error.status === status, code);
const neverConnects = { connect: (async () => { throw new Error("the database must not be reached"); }) as never };
const ID = "00000000-0000-4000-8000-000000000001";

test("an email is stored and compared trimmed and in lower case, and what is not one is refused", () => {
  assert.equal(brandClientEmailV1("  Ana.Perez@Casa-Ejemplo.TEST "), "ana.perez@casa-ejemplo.test");
  for (const bad of ["", "ana", "ana@", "@casa.test", "ana@casa", "ana perez@casa.test", "ana@casa.test, otra@casa.test", "<ana@casa.test>", 42, null,
    `${"a".repeat(320)}@casa.test`]) assert.equal(brandClientEmailV1(bad), null, String(bad));
});

test("only the two client roles can be given, and each has one level on a brand", () => {
  assert.deepEqual([...BRAND_CLIENT_ROLES_V1], ["client_admin", "client_viewer"]);
  // A client never gets the level that lets a brand ask for paid processing by this path.
  assert.deepEqual(BRAND_CLIENT_ACCESS_LEVEL_V1, { client_admin: "comment", client_viewer: "read" });
});

test("a request that cannot be right is refused before the database is reached", async () => {
  const scope = { database: neverConnects, actor_user_id: ID, brand_id: ID };
  await rejects(inviteBrandClientV1({ ...scope, email: "not an email", role: "client_viewer" }), "access_email_invalid", 422);
  for (const role of ["noisia_admin", "analyst", "admin", "", null]) {
    await rejects(inviteBrandClientV1({ ...scope, email: "ana@casa-ejemplo.test", role }), "access_role_invalid", 422);
  }
  await rejects(revokeBrandClientAccessV1({ ...scope, user_id: "nope" }), "access_not_found", 404);
  await rejects(revokeBrandInvitationV1({ ...scope, invitation_id: "nope" }), "access_not_found", 404);
  await rejects(acceptInvitationBrandGrantsV1({ database: neverConnects, invitation_id: "nope", user_id: ID }), "access_scope_invalid", 422);
  // A well-formed request does go to the database, where the actor and the brand are read again.
  await assert.rejects(listBrandClientAccessV1(scope), /the database must not be reached/u);
});

test("the migration adds two tables, alters nothing, and closes them to everyone but the server", () => {
  const sql = readFileSync(new URL("./migrations/0303_brand_client_access.sql", import.meta.url), "utf8");
  assert.deepEqual(sql.match(/CREATE TABLE IF NOT EXISTS (\w+)/gu), ["CREATE TABLE IF NOT EXISTS invitation_brand_grants", "CREATE TABLE IF NOT EXISTS access_audit_events"]);
  // Statements only: the comments may say what the migration does not do.
  const statements = sql.split("\n").filter((line) => !line.trimStart().startsWith("--")).join("\n");
  assert.equal(/\b(ALTER TABLE(?! %I ENABLE ROW LEVEL SECURITY)|DROP TABLE|DROP COLUMN|DELETE FROM|UPDATE \w+ SET)\b/u.test(statements), false);
  assert.match(statements, /FOREACH table_name IN ARRAY ARRAY\['invitation_brand_grants', 'access_audit_events'\] LOOP\s+EXECUTE format\('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', table_name\);\s+EXECUTE format\('REVOKE ALL ON TABLE %I FROM PUBLIC', table_name\);/u);
  assert.match(statements, /FOREACH role_name IN ARRAY ARRAY\['anon', 'authenticated'\] LOOP/u);
  // The log is append-only, and a grant can be taken back but never erased or moved.
  assert.match(statements, /CREATE TRIGGER access_audit_events_append_only BEFORE UPDATE OR DELETE/u);
  assert.match(statements, /CREATE TRIGGER access_audit_events_no_truncate BEFORE TRUNCATE/u);
  assert.match(statements, /CREATE TRIGGER invitation_brand_grants_guard BEFORE INSERT OR UPDATE OR DELETE/u);
  assert.match(statements, /invitation\.organization_id = brand\.organization_id\s+AND invitation\.primary_role IN \('client_admin', 'client_viewer'\)/u);
  // Only a first sign-in is recorded without an actor.
  assert.match(statements, /CHECK \(actor_user_id IS NOT NULL OR event = 'invitation_accepted'\)/u);
});

test("the module never deletes, and never asks anything of the identity provider", () => {
  const source = readFileSync(new URL("./brand-client-access.ts", import.meta.url), "utf8");
  const code = source.split("\n").filter((line) => !/^\s*(\/\/|\*|\/\*)/u.test(line)).join("\n");
  assert.equal(/DELETE FROM|TRUNCATE/u.test(code), false);
  assert.equal(/kinde|fetch\(/iu.test(code), false);
  // Every change writes its line in the log inside the same transaction.
  assert.equal(code.split("await record(client, {").length - 1, 8);
});

test("withdrawing an invitation whose brand moved to another client closes the invitation and touches no row the guard refuses", () => {
  const source = readFileSync(new URL("./brand-client-access.ts", import.meta.url), "utf8");
  const withdraw = source.slice(source.indexOf("export async function revokeBrandInvitationV1"), source.indexOf("export async function acceptInvitationBrandGrantsV1"));
  assert.match(withdraw, /const moved = invitation\.organization_id !== scope\.organization_id;/u);
  // The row of the grant is only updated when the invitation and the brand still share a client.
  assert.ok(withdraw.indexOf("if (!moved) {") < withdraw.indexOf("UPDATE invitation_brand_grants SET revoked_at"));
  assert.match(withdraw, /if \(closed\) await client\.query\("UPDATE invitations SET status='revoked'/u);
  // Either way the change is written to the log.
  assert.match(withdraw, /event: "invitation_revoked"/u);
});

test("an invitation is accepted in the same transaction that gives its brands, with the invitation locked", () => {
  const source = readFileSync(new URL("./brand-client-access.ts", import.meta.url), "utf8");
  const accept = source.slice(source.indexOf("export async function acceptInvitationBrandGrantsV1"));
  assert.match(accept, /FOR UPDATE OF person, invitation`/u);
  const marked = accept.indexOf("UPDATE invitations SET status='accepted', accepted_at=clock_timestamp(), accepted_by_user_id=$1::uuid"), given = accept.indexOf("INSERT INTO user_brand_access");
  assert.ok(marked > 0 && given > marked, "one transaction: accepted, then its brands");
  // A withdrawal locks the same row and only acts on a pending invitation, so the two cannot interleave.
  const withdraw = source.slice(source.indexOf("export async function revokeBrandInvitationV1"), source.indexOf("export async function acceptInvitationBrandGrantsV1"));
  assert.match(withdraw, /FROM invitations WHERE id=\$1::uuid AND status='pending' FOR UPDATE/u);
});

test("moving a brand withdraws its pending invitations first, inside the move, and the list shows only the brand's own client", () => {
  const source = readFileSync(new URL("./brand-client-access.ts", import.meta.url), "utf8");
  assert.match(source, /AND invitation\.status='pending'\s+AND invitation\.organization_id=\$2::uuid\s+ORDER BY lower\(invitation\.email\)`, \[args\.brand_id, scope\.organization_id\]/u);
  const route = readFileSync(new URL("../../apps/studio/src/app/api/brands/[id]/route.ts", import.meta.url), "utf8");
  const withdraw = route.indexOf("await withdrawInvitationsOfMovingBrandWithClientV1("), change = route.indexOf(".update(brands)");
  // On the transaction of the move, and before the brand's client changes: after it, the guard refuses those rows.
  assert.ok(route.indexOf("await db.transaction(async (tx) => {") < withdraw && withdraw < change);
  assert.match(route, /if \(!clientEdit\.allowed && current\.organizationId !== parsed\.data\.organization_id\) \{\s+await withdrawInvitationsOfMovingBrandWithClientV1\(\s+pgClientOnDrizzleV1\(tx\)/u);
  assert.match(route, /\{ actor_user_id: session\.appUser\.id, brand_id: current\.id \}/u);
});
