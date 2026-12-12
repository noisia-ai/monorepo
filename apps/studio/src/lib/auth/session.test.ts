import assert from "node:assert/strict";
import test from "node:test";

process.env.DATABASE_URL ??= "postgres://unit:test@localhost:5432/noisia_test";

import { isLocalAuthOverrideEnabled } from "./local-auth";
import { canonicalAppUrl, loginPath } from "./redirects";

const ENV_KEYS = [
  "NOISIA_ENABLE_LOCAL_AUTH_OVERRIDE",
  "NOISIA_LOCAL_AUTH_EMAIL",
  "NODE_ENV",
  "VERCEL_ENV",
  "RAILWAY_ENVIRONMENT",
  "KINDE_SITE_URL",
  "NEXT_PUBLIC_APP_URL"
] as const;

function withEnv(values: Partial<Record<typeof ENV_KEYS[number], string | undefined>>, run: () => void) {
  const previous = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));
  const env = process.env as Record<string, string | undefined>;
  try {
    for (const key of ENV_KEYS) {
      const value = values[key];
      if (value === undefined) delete env[key];
      else env[key] = value;
    }
    run();
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete env[key];
      else env[key] = value;
    }
  }
}

test("local auth override requires explicit dev-only flags", () => {
  withEnv({
    NOISIA_ENABLE_LOCAL_AUTH_OVERRIDE: "true",
    NOISIA_LOCAL_AUTH_EMAIL: "signal-pulse-smoke@noisia.local",
    NODE_ENV: "development"
  }, () => {
    assert.equal(isLocalAuthOverrideEnabled(), true);
  });

  withEnv({
    NOISIA_ENABLE_LOCAL_AUTH_OVERRIDE: "true",
    NOISIA_LOCAL_AUTH_EMAIL: "signal-pulse-smoke@noisia.local",
    NODE_ENV: "production"
  }, () => {
    assert.equal(isLocalAuthOverrideEnabled(), false);
  });

  withEnv({
    NOISIA_ENABLE_LOCAL_AUTH_OVERRIDE: "false",
    NOISIA_LOCAL_AUTH_EMAIL: "signal-pulse-smoke@noisia.local",
    NODE_ENV: "development"
  }, () => {
    assert.equal(isLocalAuthOverrideEnabled(), false);
  });
});

test("login paths start on the configured canonical Kinde site", () => {
  withEnv({ KINDE_SITE_URL: "https://studio-uat.example.com" }, () => {
    assert.equal(
      loginPath("/studio/brands"),
      "https://studio-uat.example.com/api/auth/login?post_login_redirect_url=https%3A%2F%2Fstudio-uat.example.com%2Fauth%2Fcontinue%3Fnext%3D%252Fstudio%252Fbrands"
    );
    assert.equal(canonicalAppUrl("/studio"), "https://studio-uat.example.com/studio");
  });

  withEnv({ KINDE_SITE_URL: undefined }, () => {
    assert.equal(
      loginPath("/studio"),
      "/api/auth/login?post_login_redirect_url=%2Fauth%2Fcontinue%3Fnext%3D%252Fstudio"
    );
  });
});

test("a verified mailbox belongs to the exact authenticated subject and configured issuer", async () => {
  const { verifiedIdentity, matchesBinding } = await import("./verified-identity");
  const user = { id: "subject", email: "Person@example.invalid" };
  const issuer = "https://identity.invalid";
  const claims = { iss: issuer, sub: user.id, email: "person@example.invalid", email_verified: true };
  const identity = verifiedIdentity(user, claims, issuer);
  assert.ok(identity);
  assert.equal(identity.email, claims.email);
  for (const override of [{ email_verified: false }, { email_verified: "true" }, { sub: "other" },
    { iss: "https://other.invalid" }, { email: "other@example.invalid" }, { email: null }]) {
    assert.equal(verifiedIdentity(user, { ...claims, ...override }, issuer), null);
  }
  assert.equal(verifiedIdentity(user, null, issuer), null);
  assert.equal(verifiedIdentity(user, claims, undefined), null);
  const link = { subject: user.id, issuer, user_id: "first" };
  assert.equal(matchesBinding(identity, "first", [link]), true);
  assert.equal(matchesBinding(identity, "second", [link]), false);
  assert.equal(matchesBinding({ ...identity, subject: "other" }, "first", [link]), false);
  assert.equal(matchesBinding(identity, "first", [link, link]), false);
});

test("an email or a domain alone never bootstraps a privileged role", async () => {
  const { bootstrapRoleForEmail } = await import("./roles");
  process.env.NOISIA_BOOTSTRAP_FOUNDER_EMAILS = "owner@example.invalid";
  process.env.NOISIA_INTERNAL_EMAIL_DOMAINS = "example.invalid";
  assert.equal(bootstrapRoleForEmail("owner@example.invalid"), "client_viewer");
  assert.equal(bootstrapRoleForEmail("member@example.invalid"), "client_viewer");
});

test("a stale mixed-case suspended account refreshes by ID and never inserts a second account", async () => {
  const { readFile } = await import("node:fs/promises");
  const { default: ts } = await import("typescript");
  const { createRequire } = await import("node:module");
  const load = createRequire(import.meta.url);
  const row = { id: "existing", email: "Member@example.invalid", primaryRole: "client_admin",
    userType: "client", status: "suspended", lastLoginAt: null };
  const query = { from: () => query, where: () => query, limit: async () => [row] };
  let updated = false;
  const tx = { select: () => query, execute: async () => ({ rows: [] }),
    insert: () => assert.fail("never insert a matched user"),
    update: () => ({ set: () => ({ where: () => ({ returning: async () => { updated = true; return [row]; } }) }) }) };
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
  const api = {} as typeof import("./session");
  const js = ts.transpileModule(await readFile(new URL("./session.ts", import.meta.url), "utf8"),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  new Function("require", "exports", "process", js.outputText)((id: string) => mocks[id] ?? load(id), api,
    { env: { KINDE_ISSUER_URL: issuer } });
  const result = await api.resolveAuthenticatedAppSession();
  assert.equal(result.session?.appUser.id, row.id);
  assert.equal(result.session?.appUser.status, "suspended");
  assert.equal(updated, true);
});
