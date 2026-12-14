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

test("a stale mixed-case suspended account refreshes by ID and never inserts a second account", async () => {
  const { readFile } = await import("node:fs/promises");
  const { default: ts } = await import("typescript");
  const { createRequire } = await import("node:module");
  const load = createRequire(new URL("../auth/session.ts", import.meta.url));
  const row = { id: "existing", email: "Member@example.invalid", primaryRole: "client_admin",
    userType: "client", status: "suspended", lastLoginAt: null };
  const query = { from: () => query, where: () => query, limit: async () => [row] };
  let updated = false;
  const tx = { select: () => query, execute: async () => ({ rows: [] }),
    insert: () => assert.fail("never insert a matched user"),
    update: (table: unknown) => {
      assert.equal(table, load("@noisia/db").users);
      return { set: (values: object) => {
        assert.deepEqual(Object.keys(values).sort(), ["fullName", "lastLoginAt", "status"]);
        return { where: () => ({ returning: async () => { updated = true; return [row]; } }) };
      } };
    } };
  const issuer = "https://identity.invalid";
  const sdk = { isAuthenticated: () => true, getUser: () => ({ id: "subject", email: row.email }),
    getOrganization: () => null, getRoles: () => [], getIdToken: () => ({
      iss: issuer, sub: "subject", email_verified: true, email: row.email.toLowerCase()
    }) };
  const mocks: Record<string, unknown> = {
    "@/lib/db": { db: { transaction: (callback: (db: typeof tx) => unknown) => callback(tx) } },
    "@/lib/auth/local-auth": { isLocalAuthOverrideEnabled: () => false },
    "@/lib/auth/session-lifecycle": { resolveKindeSessionSnapshot: async (options: { authenticate_valid_snapshot: () => unknown }) =>
      ({ session: await options.authenticate_valid_snapshot() }) },
    "@kinde-oss/kinde-auth-nextjs/server": { getKindeServerSession: () => sdk }
  };
  const api = {} as typeof import("../auth/session");
  const js = ts.transpileModule(await readFile(new URL("../auth/session.ts", import.meta.url), "utf8"),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  new Function("require", "exports", "process", js.outputText)((id: string) => mocks[id] ?? load(id), api,
    { env: { KINDE_ISSUER_URL: issuer } });
  const result = await api.resolveAuthenticatedAppSession();
  assert.equal(result.session?.appUser.id, row.id);
  assert.equal(result.session?.appUser.status, "suspended");
  assert.equal(updated, true);
});

test("the real session resolves a bound subject first and gates only new mailbox claims and the one-time admin", async () => {
  const { default: ts } = await import("typescript");
  const { createRequire } = await import("node:module");
  const load = createRequire(new URL("../auth/session.ts", import.meta.url));
  const js = ts.transpileModule(session, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  const issuer = "https://identity.invalid", email = "owner@example.invalid", subject = "subject";
  const verified = { email, sub: subject, iss: issuer, email_verified: true };
  async function signIn(bound: boolean, configured: string | undefined, claims: object | null, open = false) {
    const account = { id: "account", status: "active", primaryRole: "client_viewer", userType: "client",
      fullName: null, lastLoginAt: new Date(), email };
    const queries = bound ? [[{ user_id: account.id, issuer, subject }]] : [[], [], [], [], [{ available: open }], []];
    const query = { from: () => query, where: () => query, limit: async () => bound ? [account] : [] };
    const tx = {
      execute: async () => ({ rows: queries.shift() ?? assert.fail("unexpected data access") }),
      select: () => query,
      insert: () => ({ values: (values: object) => ({ onConflictDoNothing: () => ({
        returning: async () => [{ ...account, ...values }]
      }) }) })
    };
    const sdk = { isAuthenticated: () => true, getUser: () => ({ id: subject, email }),
      getOrganization: () => null, getRoles: () => [], getIdToken: () => claims };
    const mocks: Record<string, unknown> = {
      "@/lib/db": { db: { transaction: (callback: (db: typeof tx) => unknown) => callback(tx) } },
      "@/lib/auth/local-auth": { isLocalAuthOverrideEnabled: () => false },
      "@/lib/auth/session-lifecycle": { resolveKindeSessionSnapshot: async (options: { authenticate_valid_snapshot: () => unknown }) =>
        ({ session: await options.authenticate_valid_snapshot() }) },
      "@kinde-oss/kinde-auth-nextjs/server": { getKindeServerSession: () => sdk }
    };
    const api = {} as typeof import("../auth/session");
    new Function("require", "exports", "process", js.outputText)((id: string) => mocks[id] ?? load(id), api,
      { env: { KINDE_ISSUER_URL: configured, NOISIA_BOOTSTRAP_FOUNDER_EMAILS: email } });
    return (await api.resolveAuthenticatedAppSession()).session?.appUser.primaryRole ?? null;
  }
  assert.equal(await signIn(true, undefined, null), "client_viewer");
  assert.equal(await signIn(true, issuer, { sub: subject }), "client_viewer");
  assert.equal(await signIn(true, issuer, { sub: "other" }), null);
  assert.equal(await signIn(false, undefined, verified), null);
  assert.equal(await signIn(false, issuer, { ...verified, email_verified: false }), null);
  assert.equal(await signIn(false, issuer, verified, true), "noisia_admin");
  assert.equal(await signIn(false, issuer, verified, false), "client_viewer");
});
