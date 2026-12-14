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

test("a unique bound Kinde subject can sign in without fresh email or issuer claims", async () => {
  const { boundAccount } = await import("./verified-identity");
  const issuer = "https://identity.invalid";
  const link = { subject: "subject", issuer, user_id: "account" };
  assert.equal(boundAccount(link.subject, null, undefined, [link]), link.user_id);
  assert.equal(boundAccount(link.subject, { email_verified: false }, issuer, [link]), link.user_id);
  assert.equal(boundAccount(link.subject, { iss: issuer }, undefined, [link]), link.user_id);
  assert.equal(boundAccount(link.subject, { iss: "https://other.invalid" }, undefined, [link]), null);
  assert.equal(boundAccount(link.subject, { sub: "other" }, issuer, [link]), null);
  assert.equal(boundAccount(link.subject, null, "https://other.invalid", [link]), null);
  assert.equal(boundAccount(link.subject, null, undefined, [link, link]), null);
  assert.equal(boundAccount(link.subject, null, undefined, []), null);
});

test("only a verified exact founder with a still-open bootstrap may become the first admin", async () => {
  const { initialRole } = await import("./verified-identity");
  const issuer = "https://identity.invalid";
  const email = "owner@example.invalid";
  const identity = { email, issuer, subject: "first" };
  assert.equal(await initialRole(identity, "Owner@example.invalid", async () => true), "noisia_admin");
  assert.equal(await initialRole(identity, email, async () => false), "client_viewer");
  assert.equal(await initialRole(identity, "other@example.invalid", assert.fail), "client_viewer");
  assert.equal(await initialRole(null, email, assert.fail), "client_viewer");
  assert.equal(await initialRole(identity, undefined, assert.fail), "client_viewer");
});
