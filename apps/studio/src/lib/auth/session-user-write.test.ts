import "./api-session.test";
import assert from "node:assert/strict";
import test from "node:test";
import { SESSION_USER_WRITE_INTERVAL_MS, sessionUserNeedsWriteV1 } from "./session-user-write";

const now = Date.parse("2026-01-10T12:00:00Z");
const row = (change: Partial<{ fullName: string | null; status: string; lastLoginAt: Date | null }> = {}) => ({
  fullName: "Ana Torres", status: "active", lastLoginAt: new Date(now - 60_000), ...change });

test("a visit right after another one writes nothing: it does not wait behind a step that holds the person's row", () => {
  assert.equal(sessionUserNeedsWriteV1(row(), "Ana Torres", now), false);
  assert.equal(sessionUserNeedsWriteV1(row({ lastLoginAt: new Date(now - SESSION_USER_WRITE_INTERVAL_MS + 1) }), "Ana Torres", now), false);
  // A suspended person stays suspended whether the row is written or not.
  assert.equal(sessionUserNeedsWriteV1(row({ status: "suspended" }), "Ana Torres", now), false);
  assert.equal(sessionUserNeedsWriteV1(row({ fullName: null }), null, now), false);
});

test("the row is written when the write changes something", () => {
  assert.equal(sessionUserNeedsWriteV1(undefined, "Ana Torres", now), true, "a first sign-in creates the row");
  assert.equal(sessionUserNeedsWriteV1(null, "Ana Torres", now), true);
  assert.equal(sessionUserNeedsWriteV1(row(), "Ana Torres Ruiz", now), true, "the name changed");
  assert.equal(sessionUserNeedsWriteV1(row({ fullName: null }), "Ana Torres", now), true);
  assert.equal(sessionUserNeedsWriteV1(row({ status: "invited" }), "Ana Torres", now), true, "a sign-in moves any state but suspended to active");
  assert.equal(sessionUserNeedsWriteV1(row({ lastLoginAt: null }), "Ana Torres", now), true);
  assert.equal(sessionUserNeedsWriteV1(row({ lastLoginAt: new Date(now - SESSION_USER_WRITE_INTERVAL_MS) }), "Ana Torres", now), true, "the last sign-in is no longer recent");
  assert.equal(sessionUserNeedsWriteV1(row({ lastLoginAt: new Date(now + 60_000) }), "Ana Torres", now), true, "a time in the future is not trusted");
  assert.equal(sessionUserNeedsWriteV1(row({ lastLoginAt: new Date(Number.NaN) }), "Ana Torres", now), true);
});

test("a suspended administrator cannot read identity, manage invitations, change organizations or change a user", async () => {
  const { readFile } = await import("node:fs/promises");
  const { default: ts } = await import("typescript");
  for (const [path, verbs] of Object.entries({
    "auth/me": ["GET"], "team/invitations": ["GET", "POST"], "team/invitations/[id]": ["DELETE"],
    organizations: ["POST"], "organizations/[id]": ["PATCH", "DELETE"],
    // Changing a user includes changing its status: a suspended administrator could set itself active again.
    "team/users/[id]": ["PATCH"]
  })) {
    const source = await readFile(new URL(`../../app/api/${path}/route.ts`, import.meta.url), "utf8");
    const handlers: Record<string, () => Promise<Response>> = {};
    const deps = {
      getAuthenticatedAppUser: async () => ({ appUser: { status: "suspended", primaryRole: "noisia_admin", userType: "noisia_internal" } }),
      canManageTeam: () => true, canCreateBrandOrTheme: () => true, forbidden: () => new Response(null, { status: 403 })
    };
    const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
    new Function("require", "exports", js.outputText)(() => deps, handlers);
    for (const verb of verbs) {
      const call = handlers[verb] as unknown as (request: Request, context: object) => Promise<Response>;
      const result = await call(new Request("https://example.test/"), { params: Promise.resolve({ id: "unused" }) });
      assert.equal(result.status, 403, `${verb} ${path}`);
    }
  }
});

test("self profile requires the brand grant and the user's organization together", async () => {
  const { readFile } = await import("node:fs/promises");
  const source = await readFile(new URL("../../app/api/auth/me/route.ts", import.meta.url), "utf8");
  assert.match(source, /eq\(brands.organizationId, appUser.organizationId\)/);
  assert.match(source, /isNull\(userBrandAccess.revokedAt\)/);
});
