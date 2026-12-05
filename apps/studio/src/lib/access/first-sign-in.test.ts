import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

const session = readFileSync(path.resolve(import.meta.dirname, "../auth/session.ts"), "utf8");

test("the brands of an invitation are given at the first sign-in only, to the person it created, and never block it", () => {
  // An invitation is looked for only when the person has no account yet.
  assert.match(session, /const invitation = existingUser\s+\? null\s+: await consumePendingInvitation\(email\);/u);
  const accepted = session.indexOf("if (invitation?.id) {"), given = session.indexOf("await acceptInvitationBrandGrantsV1({ database: pool, invitation_id: invitation.id, user_id: appUser.id })");
  assert.ok(accepted > 0 && given > accepted, "the brands are given only inside the branch of a consumed invitation");
  assert.equal(session.split("acceptInvitationBrandGrantsV1(").length - 1, 1);
  // The person exists before anything is given to them.
  assert.ok(session.indexOf(".returning();") < given);
  // A failure is logged without the person's email and the sign-in goes on.
  assert.match(session, /\.catch\(\(error: unknown\) => console\.error\("\[invitation-brand-grants\]", error instanceof Error \? error\.message : "failed"\)\);/u);
});

test("signing in still never changes a role or an organization that already exists", () => {
  const update = session.slice(session.indexOf(".onConflictDoUpdate({"), session.indexOf(".returning();"));
  assert.match(update, /set: \{\s+fullName,\s+status: sql`CASE WHEN \$\{users\.status\} = 'suspended' THEN 'suspended' ELSE 'active' END`,\s+lastLoginAt: new Date\(\)\s+\}/u);
  assert.equal(/primaryRole|organizationId|userType/u.test(update.slice(update.indexOf("set: {"))), false);
  // The sign-in gives brands through the one function that checks the organization; it writes no grant itself.
  assert.equal(/userBrandAccess|user_brand_access/u.test(session), false);
});
