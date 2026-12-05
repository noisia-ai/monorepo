import assert from "node:assert/strict";
import test from "node:test";
import type { Pool, PoolClient } from "pg";

import {
  BrandClientAccessError, acceptInvitationBrandGrantsV1, inviteBrandClientV1, listBrandAccessAuditV1, listBrandClientAccessV1,
  revokeBrandClientAccessV1, revokeBrandInvitationV1, withdrawInvitationsOfMovingBrandWithClientV1
} from "../brand-client-access";
import { createProcessingPolicyIdentitiesV1 } from "./signal-processing-policy.fixture";

/** Each "transaction" of the code under test becomes a savepoint on the test's connection. */
function nested(scoped: PoolClient): Pick<Pool, "connect"> {
  let depth = 0;
  const client = {
    query: async (text: unknown, values?: unknown[]) => {
      if (text === "BEGIN") return scoped.query(`SAVEPOINT brand_client_access_${++depth}`);
      if (text === "COMMIT") return scoped.query(`RELEASE SAVEPOINT brand_client_access_${depth--}`);
      if (text === "ROLLBACK") return depth > 0 ? scoped.query(`ROLLBACK TO SAVEPOINT brand_client_access_${depth--}`) : undefined;
      return scoped.query(text as string, values as unknown[]);
    },
    release: () => undefined
  };
  return { connect: (async () => client) as unknown as Pool["connect"] };
}

const rejects = (work: Promise<unknown>, code: string, status: number) => assert.rejects(work, (error: unknown) =>
  error instanceof BrandClientAccessError && error.code === code && error.status === status, code);

test("the team gives a client email a brand, takes it back, and every change is in a log nobody can edit", {
  // Runs wherever a disposable migrated PostgreSQL is offered: the CI job sets the second flag today.
  skip: process.env.NOISIA_R18_PG_TEST !== "true" && process.env.NOISIA_MFP_PG_CI !== "true", timeout: 120_000
}, async () => {
  // Never a shared database: only a disposable PostgreSQL on this machine.
  assert.ok(["127.0.0.1", "localhost"].includes(new URL(process.env.DATABASE_URL ?? "postgresql://unset").hostname),
    "this test only runs against a local disposable PostgreSQL");
  const { openDatabase } = await import(new URL("../../../scripts/dev-corpus/guard.mjs", import.meta.url).href);
  const pool: Pool = await openDatabase(), scoped = await pool.connect();
  try {
    await scoped.query("BEGIN");
    const ids = await createProcessingPolicyIdentitiesV1({ database: pool, scoped });
    const database = nested(scoped);
    const admin = ids.actors.internal, first = ids.first.brand_id, second = ids.second.brand_id, foreign = ids.foreign.brand_id;
    const analyst = "00000000-0000-4000-8000-0000000000a1";
    await scoped.query(`INSERT INTO users(id,email,full_name,user_type,primary_role,organization_id,status)
      VALUES($1,'analyst@example.test','Synthetic analyst','noisia_internal','analyst',NULL,'active')`, [analyst]);
    const emailOf = async (id: string) => (await scoped.query<{ email: string }>("SELECT lower(email) AS email FROM users WHERE id=$1", [id])).rows[0]!.email;
    const refusedBySql = async (sql: string, values: unknown[], message: RegExp) => {
      await scoped.query("SAVEPOINT expect_refusal");
      await assert.rejects(scoped.query(sql, values), message);
      await scoped.query("ROLLBACK TO SAVEPOINT expect_refusal");
    };
    const scope = { database, actor_user_id: admin, brand_id: first };

    // Who reads and who changes.
    for (const client of [ids.actors.firstAdmin, ids.actors.viewer, ids.actors.suspended]) {
      await rejects(listBrandClientAccessV1({ ...scope, actor_user_id: client }), "access_forbidden", 403);
      await rejects(inviteBrandClientV1({ ...scope, actor_user_id: client, email: "x@casa-ejemplo.test", role: "client_viewer" }), "access_forbidden", 403);
    }
    assert.equal((await listBrandClientAccessV1({ ...scope, actor_user_id: analyst })).can_manage, false);
    await rejects(inviteBrandClientV1({ ...scope, actor_user_id: analyst, email: "x@casa-ejemplo.test", role: "client_viewer" }), "access_manage_forbidden", 403);
    await rejects(listBrandClientAccessV1({ ...scope, brand_id: "00000000-0000-4000-8000-00000000dead" }), "access_brand_not_found", 404);

    // The list is the client people of this brand: not the team, not another client, not someone without the brand.
    const before = await listBrandClientAccessV1(scope);
    const listed = new Set(before.members.map((member) => member.user_id));
    assert.equal(before.can_manage, true);
    for (const present of [ids.actors.firstAdmin, ids.actors.readGrant, ids.actors.commentGrant, ids.actors.viewer, ids.actors.suspended]) assert.ok(listed.has(present));
    for (const absent of [ids.actors.internal, ids.actors.noGrant, ids.actors.secondAdmin, ids.actors.foreignAdmin]) assert.equal(listed.has(absent), false);
    assert.equal(before.members.find((member) => member.user_id === ids.actors.suspended)!.status, "suspended");
    assert.equal(before.members.find((member) => member.user_id === ids.actors.alias)!.role, "client_admin", "an old name of a role is shown as the role it is");
    assert.deepEqual(before.invitations, []);

    // A new email gets an invitation that carries the brand. Asking twice changes nothing.
    const invited = await inviteBrandClientV1({ ...scope, email: "  Nueva.Persona@Casa-Ejemplo.TEST ", role: "client_viewer" });
    assert.deepEqual(invited, { outcome: "invited", email: "nueva.persona@casa-ejemplo.test", role: "client_viewer", role_kept: false });
    assert.equal((await inviteBrandClientV1({ ...scope, email: "nueva.persona@casa-ejemplo.test", role: "client_viewer" })).outcome, "already");
    // A second brand of the same client rides on the same invitation, with the role it already had.
    const again = await inviteBrandClientV1({ ...scope, brand_id: second, email: "NUEVA.persona@casa-ejemplo.test", role: "client_admin" });
    assert.deepEqual([again.outcome, again.role, again.role_kept], ["invited", "client_viewer", true]);
    const pending = (await scoped.query<{ id: string; organization_id: string; primary_role: string }>(
      "SELECT id::text, organization_id::text, primary_role FROM invitations WHERE lower(email)='nueva.persona@casa-ejemplo.test' AND status='pending'")).rows;
    assert.equal(pending.length, 1);
    assert.deepEqual([pending[0]!.organization_id, pending[0]!.primary_role], [ids.first.organization_id, "client_viewer"]);
    const waiting = (await listBrandClientAccessV1(scope)).invitations;
    assert.deepEqual(waiting.map((row) => [row.email, row.role, row.access_level, row.expired]), [["nueva.persona@casa-ejemplo.test", "client_viewer", "read", false]]);

    // Whatever the caller checked, an invitation cannot open another client's brand, and a grant is never erased.
    await refusedBySql("INSERT INTO invitation_brand_grants (invitation_id, brand_id, access_level, granted_by_user_id) VALUES ($1,$2,'read',$3)",
      [pending[0]!.id, foreign, admin], /invitation_brand_grant_scope_mismatch/u);
    await refusedBySql("DELETE FROM invitation_brand_grants WHERE invitation_id=$1", [pending[0]!.id], /invitation_brand_grant_immutable/u);
    await refusedBySql("UPDATE invitation_brand_grants SET brand_id=$2 WHERE invitation_id=$1 AND brand_id=$3", [pending[0]!.id, second, first], /invitation_brand_grant_immutable|duplicate key/u);

    // The first sign-in: the person is created from the invitation (as the sign-in does) and the brands become theirs.
    const person = "00000000-0000-4000-8000-0000000000b1";
    await scoped.query(`INSERT INTO users(id,email,full_name,user_type,primary_role,organization_id,status)
      VALUES($1,'nueva.persona@casa-ejemplo.test','Synthetic invited person','client','client_viewer',$2,'active')`, [person, ids.first.organization_id]);
    assert.deepEqual(await acceptInvitationBrandGrantsV1({ database, invitation_id: pending[0]!.id, user_id: person }), { granted: 2 });
    // Giving the brands and accepting the invitation are one step. A withdrawal that arrives afterwards finds no
    // pending invitation, so it cannot say it worked while the person keeps the brands; the team removes the person instead.
    assert.deepEqual((await scoped.query("SELECT status, accepted_by_user_id::text, accepted_at IS NOT NULL AS dated FROM invitations WHERE id=$1", [pending[0]!.id])).rows[0],
      { status: "accepted", accepted_by_user_id: person, dated: true });
    await rejects(revokeBrandInvitationV1({ ...scope, invitation_id: pending[0]!.id }), "access_not_found", 404);
    await scoped.query("UPDATE invitations SET status='accepted', accepted_at=now(), accepted_by_user_id=$2 WHERE id=$1", [pending[0]!.id, person]);
    assert.deepEqual(await acceptInvitationBrandGrantsV1({ database, invitation_id: pending[0]!.id, user_id: person }), { granted: 0 });
    // Someone else's invitation gives nothing.
    assert.deepEqual(await acceptInvitationBrandGrantsV1({ database, invitation_id: pending[0]!.id, user_id: ids.actors.noGrant }), { granted: 0 });
    const after = await listBrandClientAccessV1(scope);
    assert.deepEqual(after.invitations, []);
    const member = after.members.find((row) => row.user_id === person)!;
    assert.deepEqual([member.email, member.role, member.access_level, member.last_login_at], ["nueva.persona@casa-ejemplo.test", "client_viewer", "read", null]);

    // Taking the brand back: the row stays, marked; the person is no longer listed; once.
    assert.deepEqual(await revokeBrandClientAccessV1({ ...scope, user_id: person }), { user_id: person, email: "nueva.persona@casa-ejemplo.test" });
    await rejects(revokeBrandClientAccessV1({ ...scope, user_id: person }), "access_not_found", 404);
    await rejects(revokeBrandClientAccessV1({ ...scope, user_id: admin }), "access_not_found", 404);
    assert.equal((await listBrandClientAccessV1(scope)).members.some((row) => row.user_id === person), false);
    assert.equal((await scoped.query("SELECT 1 FROM user_brand_access WHERE user_id=$1 AND brand_id=$2 AND revoked_at IS NOT NULL", [person, first])).rowCount, 1);
    // The other brand was not touched.
    assert.equal((await listBrandClientAccessV1({ ...scope, brand_id: second })).members.some((row) => row.user_id === person), true);
    // Giving it again to someone who has an account is immediate, with the role they have.
    const restored = await inviteBrandClientV1({ ...scope, email: "nueva.persona@casa-ejemplo.test", role: "client_admin" });
    assert.deepEqual([restored.outcome, restored.role, restored.role_kept], ["granted", "client_viewer", true]);
    assert.equal((await inviteBrandClientV1({ ...scope, email: "nueva.persona@casa-ejemplo.test", role: "client_viewer" })).outcome, "already");

    // A client person of this organization who had no brand gets it at their level.
    const given = await inviteBrandClientV1({ ...scope, email: await emailOf(ids.actors.noGrant), role: "client_viewer" });
    assert.deepEqual([given.outcome, given.role, given.role_kept], ["granted", "client_admin", true]);
    assert.equal((await listBrandClientAccessV1(scope)).members.find((row) => row.user_id === ids.actors.noGrant)!.access_level, "comment");

    // Who is refused: the team, a suspended person, a person of another client.
    await rejects(inviteBrandClientV1({ ...scope, email: await emailOf(analyst), role: "client_viewer" }), "access_internal_user", 409);
    await rejects(inviteBrandClientV1({ ...scope, email: await emailOf(ids.actors.suspended), role: "client_viewer" }), "access_user_suspended", 409);
    await rejects(inviteBrandClientV1({ ...scope, email: await emailOf(ids.actors.foreignAdmin), role: "client_viewer" }), "access_other_organization", 409);

    // Someone who signed up by themselves and was never placed joins this client with the role asked for.
    const loose = "00000000-0000-4000-8000-0000000000b2";
    await scoped.query(`INSERT INTO users(id,email,full_name,user_type,primary_role,organization_id,status)
      VALUES($1,'suelta@casa-ejemplo.test','Synthetic self sign-up','client','client_viewer',NULL,'active')`, [loose]);
    const placed = await inviteBrandClientV1({ ...scope, email: "suelta@casa-ejemplo.test", role: "client_admin" });
    assert.deepEqual([placed.outcome, placed.role, placed.role_kept], ["granted", "client_admin", false]);
    assert.deepEqual((await scoped.query("SELECT organization_id::text, primary_role, user_type FROM users WHERE id=$1", [loose])).rows[0],
      { organization_id: ids.first.organization_id, primary_role: "client_admin", user_type: "client" });

    // An invitation loses its brands one by one; left with none, it is closed.
    await inviteBrandClientV1({ ...scope, email: "otra@casa-ejemplo.test", role: "client_admin" });
    await inviteBrandClientV1({ ...scope, brand_id: second, email: "otra@casa-ejemplo.test", role: "client_admin" });
    const other = (await scoped.query<{ id: string }>("SELECT id::text FROM invitations WHERE email='otra@casa-ejemplo.test' AND status='pending'")).rows[0]!.id;
    await rejects(revokeBrandInvitationV1({ ...scope, brand_id: foreign, invitation_id: other }), "access_not_found", 404);
    assert.equal((await revokeBrandInvitationV1({ ...scope, invitation_id: other })).invitation_closed, false);
    await rejects(revokeBrandInvitationV1({ ...scope, invitation_id: other }), "access_not_found", 404);
    assert.equal((await revokeBrandInvitationV1({ ...scope, brand_id: second, invitation_id: other })).invitation_closed, true);
    assert.equal((await scoped.query<{ status: string }>("SELECT status FROM invitations WHERE id=$1", [other])).rows[0]!.status, "revoked");
    // A closed invitation gives nothing, even to the person it named.
    const late = "00000000-0000-4000-8000-0000000000b3";
    await scoped.query(`INSERT INTO users(id,email,full_name,user_type,primary_role,organization_id,status)
      VALUES($1,'otra@casa-ejemplo.test','Synthetic late person','client','client_admin',$2,'active')`, [late, ids.first.organization_id]);
    assert.deepEqual(await acceptInvitationBrandGrantsV1({ database, invitation_id: other, user_id: late }), { granted: 0 });
    await scoped.query("UPDATE users SET email='otra.antes@casa-ejemplo.test' WHERE id=$1", [late]);
    // Inviting again after that makes a fresh invitation.
    assert.equal((await inviteBrandClientV1({ ...scope, email: "otra@casa-ejemplo.test", role: "client_viewer" })).role, "client_viewer");

    // An invitation that ran out is closed and replaced; one to the team, or to another client, is not ours to widen.
    await scoped.query(`INSERT INTO invitations (email, primary_role, organization_id, status, token, invited_by_user_id, expires_at)
      VALUES ('vencida@casa-ejemplo.test','client_admin',$1,'pending','synthetic-expired-token',$2, now() - interval '1 day')`, [ids.first.organization_id, admin]);
    const renewed = await inviteBrandClientV1({ ...scope, email: "vencida@casa-ejemplo.test", role: "client_viewer" });
    assert.deepEqual([renewed.outcome, renewed.role, renewed.role_kept], ["invited", "client_viewer", false]);
    assert.deepEqual((await scoped.query<{ status: string }>("SELECT status FROM invitations WHERE email='vencida@casa-ejemplo.test' ORDER BY created_at")).rows.map((row) => row.status).sort(),
      ["expired", "pending"]);
    await scoped.query(`INSERT INTO invitations (email, primary_role, organization_id, status, token, invited_by_user_id, expires_at)
      VALUES ('equipo@example.test','analyst',NULL,'pending','synthetic-team-token',$1, now() + interval '7 days'),
             ('ajena@otra-casa.test','client_viewer',$2,'pending','synthetic-foreign-token',$1, now() + interval '7 days')`, [admin, ids.foreign.organization_id]);
    await rejects(inviteBrandClientV1({ ...scope, email: "equipo@example.test", role: "client_viewer" }), "access_invitation_conflict", 409);
    await rejects(inviteBrandClientV1({ ...scope, email: "ajena@otra-casa.test", role: "client_viewer" }), "access_invitation_conflict", 409);
    // So is one written with a role name of the past: the guard of the table would refuse its brands.
    await scoped.query(`INSERT INTO invitations (email, primary_role, organization_id, status, token, invited_by_user_id, expires_at)
      VALUES ('antigua@casa-ejemplo.test','brand_manager',$1,'pending','synthetic-legacy-token',$2, now() + interval '7 days')`, [ids.first.organization_id, admin]);
    await rejects(inviteBrandClientV1({ ...scope, email: "antigua@casa-ejemplo.test", role: "client_viewer" }), "access_invitation_conflict", 409);

    // A row from before brands were moved carefully: the invitation and the brand no longer share a client. (Made
    // here from the invitation's side.) The guard of the table no longer lets that row be touched, so withdrawing
    // closes the invitation itself, without a raw error; and such an invitation is not listed under the brand.
    await inviteBrandClientV1({ ...scope, brand_id: second, email: "mudanza@casa-ejemplo.test", role: "client_viewer" });
    const moving = (await scoped.query<{ id: string }>("SELECT id::text FROM invitations WHERE email='mudanza@casa-ejemplo.test' AND status='pending'")).rows[0]!.id;
    assert.equal((await listBrandClientAccessV1({ ...scope, brand_id: second })).invitations.some((row) => row.invitation_id === moving), true);
    await scoped.query("UPDATE invitations SET organization_id=$2 WHERE id=$1", [moving, ids.foreign.organization_id]);
    await refusedBySql("UPDATE invitation_brand_grants SET revoked_at=clock_timestamp(), revoked_by_user_id=$3 WHERE invitation_id=$1 AND brand_id=$2",
      [moving, second, admin], /invitation_brand_grant_scope_mismatch/u);
    assert.equal((await listBrandClientAccessV1({ ...scope, brand_id: second })).invitations.some((row) => row.invitation_id === moving), false,
      "an invitation of another client is not shown under this brand");
    // Someone invited the same way who does sign in first: they are placed in the invitation's client, the
    // invitation is accepted, and the brand that client no longer has is not given to them.
    await inviteBrandClientV1({ ...scope, brand_id: second, email: "llegada@casa-ejemplo.test", role: "client_viewer" });
    const arriving = (await scoped.query<{ id: string }>("SELECT id::text FROM invitations WHERE email='llegada@casa-ejemplo.test' AND status='pending'")).rows[0]!.id;
    await scoped.query("UPDATE invitations SET organization_id=$2 WHERE id=$1", [arriving, ids.foreign.organization_id]);
    const arrival = "00000000-0000-4000-8000-0000000000b4";
    await scoped.query(`INSERT INTO users(id,email,full_name,user_type,primary_role,organization_id,status)
      VALUES($1,'llegada@casa-ejemplo.test','Synthetic early arrival','client','client_viewer',$2,'active')`, [arrival, ids.foreign.organization_id]);
    assert.deepEqual(await acceptInvitationBrandGrantsV1({ database, invitation_id: arriving, user_id: arrival }), { granted: 0 });
    assert.equal((await scoped.query<{ status: string }>("SELECT status FROM invitations WHERE id=$1", [arriving])).rows[0]!.status, "accepted");
    assert.equal((await scoped.query("SELECT 1 FROM user_brand_access WHERE user_id=$1", [arrival])).rowCount, 0);
    assert.deepEqual(await revokeBrandInvitationV1({ ...scope, brand_id: second, invitation_id: moving }),
      { invitation_id: moving, email: "mudanza@casa-ejemplo.test", invitation_closed: true });
    assert.equal((await scoped.query<{ status: string }>("SELECT status FROM invitations WHERE id=$1", [moving])).rows[0]!.status, "revoked");
    await rejects(revokeBrandInvitationV1({ ...scope, brand_id: second, invitation_id: moving }), "access_not_found", 404);
    assert.equal((await listBrandAccessAuditV1({ ...scope, brand_id: second })).some((row) => row.event === "invitation_revoked" && row.subject_email === "mudanza@casa-ejemplo.test"), true);

    // Moving a brand to another client, as the route does it: first its pending invitations stop carrying it, then
    // its client changes. One invitation carried only this brand and is closed; the other also carries the first
    // brand and stays open for it. Each has its line in the log, under whoever moved the brand.
    await inviteBrandClientV1({ ...scope, brand_id: second, email: "sola@casa-ejemplo.test", role: "client_viewer" });
    await inviteBrandClientV1({ ...scope, email: "ambas@casa-ejemplo.test", role: "client_admin" });
    await inviteBrandClientV1({ ...scope, brand_id: second, email: "ambas@casa-ejemplo.test", role: "client_admin" });
    const invitationOf = async (email: string) => (await scoped.query<{ id: string; status: string }>(
      "SELECT id::text, status FROM invitations WHERE email=$1 ORDER BY created_at DESC LIMIT 1", [email])).rows[0]!;
    const sola = await invitationOf("sola@casa-ejemplo.test"), ambas = await invitationOf("ambas@casa-ejemplo.test");
    assert.deepEqual(await withdrawInvitationsOfMovingBrandWithClientV1(scoped, { actor_user_id: admin, brand_id: second }), { withdrawn: 2 });
    await scoped.query("UPDATE brands SET organization_id=$2 WHERE id=$1", [second, ids.foreign.organization_id]);
    await scoped.query("UPDATE signal_workspaces SET organization_id=$2 WHERE brand_id=$1", [second, ids.foreign.organization_id]);
    assert.deepEqual([(await invitationOf("sola@casa-ejemplo.test")).status, (await invitationOf("ambas@casa-ejemplo.test")).status], ["revoked", "pending"]);
    assert.deepEqual((await scoped.query<{ brand_id: string; open: boolean }>(
      "SELECT brand_id::text, revoked_at IS NULL AS open FROM invitation_brand_grants WHERE invitation_id=$1 ORDER BY created_at", [ambas.id])).rows,
      [{ brand_id: first, open: true }, { brand_id: second, open: false }]);
    // The moved brand shows none of them; the brand that stayed still shows the one it carries.
    assert.deepEqual((await listBrandClientAccessV1({ ...scope, brand_id: second })).invitations, []);
    assert.equal((await listBrandClientAccessV1(scope)).invitations.some((row) => row.invitation_id === ambas.id), true);
    const moved = (await listBrandAccessAuditV1({ ...scope, brand_id: second })).filter((row) => row.event === "invitation_revoked"
      && ["sola@casa-ejemplo.test", "ambas@casa-ejemplo.test"].includes(row.subject_email));
    assert.deepEqual(moved.map((row) => [row.subject_email, row.actor_email]).sort(), [["ambas@casa-ejemplo.test", await emailOf(admin)], ["sola@casa-ejemplo.test", await emailOf(admin)]]);
    // Withdrawing afterwards finds nothing to withdraw, and says so cleanly; doing the move's step twice changes nothing.
    await rejects(revokeBrandInvitationV1({ ...scope, brand_id: second, invitation_id: sola.id }), "access_not_found", 404);
    await rejects(revokeBrandInvitationV1({ ...scope, brand_id: second, invitation_id: ambas.id }), "access_not_found", 404);
    assert.deepEqual(await withdrawInvitationsOfMovingBrandWithClientV1(scoped, { actor_user_id: admin, brand_id: second }), { withdrawn: 0 });

    // An invitation that landed at the very moment of a move: the brand left without it being withdrawn, so it
    // carries the brand from a client the brand no longer has, and its row can no longer be touched. The next
    // move closes that invitation whole instead of failing, with its line in the log.
    await inviteBrandClientV1({ ...scope, brand_id: second, email: "tarde@otra-casa.test", role: "client_viewer" });
    const outOfStep = await invitationOf("tarde@otra-casa.test");
    await scoped.query("UPDATE brands SET organization_id=$2 WHERE id=$1", [second, ids.first.organization_id]);
    await scoped.query("UPDATE signal_workspaces SET organization_id=$2 WHERE brand_id=$1", [second, ids.first.organization_id]);
    await refusedBySql("UPDATE invitation_brand_grants SET revoked_at=clock_timestamp(), revoked_by_user_id=$3 WHERE invitation_id=$1 AND brand_id=$2",
      [outOfStep.id, second, admin], /invitation_brand_grant_scope_mismatch/u);
    assert.deepEqual(await withdrawInvitationsOfMovingBrandWithClientV1(scoped, { actor_user_id: admin, brand_id: second }), { withdrawn: 1 });
    assert.equal((await invitationOf("tarde@otra-casa.test")).status, "revoked");
    assert.equal((await listBrandAccessAuditV1({ ...scope, brand_id: second })).some((row) => row.event === "invitation_revoked"
      && row.subject_email === "tarde@otra-casa.test" && row.actor_email !== null), true);
    assert.deepEqual(await withdrawInvitationsOfMovingBrandWithClientV1(scoped, { actor_user_id: admin, brand_id: second }), { withdrawn: 0 });

    // The log has every change of this brand, newest first, and cannot be changed.
    const log = await listBrandAccessAuditV1(scope);
    const of = (email: string) => log.filter((row) => row.subject_email === email).map((row) => row.event).reverse();
    assert.deepEqual(of("nueva.persona@casa-ejemplo.test"), ["invited", "invitation_accepted", "access_revoked", "access_granted"]);
    assert.deepEqual(of("otra@casa-ejemplo.test"), ["invited", "invitation_revoked", "invited"]);
    // Placing an account that had signed up alone is said on its own line, before the access it then got, with who did it.
    assert.deepEqual(of("suelta@casa-ejemplo.test"), ["account_placed", "access_granted"]);
    const placement = log.find((row) => row.event === "account_placed")!;
    assert.deepEqual([placement.role, placement.actor_email], ["client_admin", await emailOf(admin)]);
    assert.equal(log.filter((row) => row.event === "account_placed").length, 1, "nobody else was placed: the others already belonged to this client");
    assert.equal(log.find((row) => row.event === "invitation_accepted")!.actor_email, null, "nobody acted: it was the person's own first sign-in");
    assert.equal(log.find((row) => row.event === "access_revoked")!.actor_email, await emailOf(admin));
    assert.ok(log.every((row, index) => index === 0 || log[index - 1]!.created_at >= row.created_at));
    // Refusals and repeats left no line.
    assert.equal(log.some((row) => ["equipo@example.test", "ajena@otra-casa.test"].includes(row.subject_email)), false);
    await rejects(listBrandAccessAuditV1({ ...scope, actor_user_id: ids.actors.firstAdmin }), "access_forbidden", 403);
    await refusedBySql("UPDATE access_audit_events SET subject_email='x@x.test' WHERE brand_id=$1", [first], /access_audit_event_immutable/u);
    await refusedBySql("DELETE FROM access_audit_events WHERE brand_id=$1", [first], /access_audit_event_immutable/u);
    await refusedBySql("TRUNCATE access_audit_events", [], /access_audit_event_immutable/u);
  } finally {
    await scoped.query("ROLLBACK").catch(() => undefined);
    scoped.release();
    await pool.end();
  }
});
