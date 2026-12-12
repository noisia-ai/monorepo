import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import { NextRequest } from "next/server";

const load = createRequire(import.meta.url);
const root = path.resolve(import.meta.dirname, "../../app/api");
const id = "11111111-1111-4111-8111-111111111111";

// This file runs in its own node:test process. Only the session's database row is supplied.
test("every protected mutation rejects a suspended administrator before accessing business data", async t => {
  Object.assign(process.env, {
    NODE_ENV: "test", RAILWAY_ENVIRONMENT: "test", VERCEL_ENV: "test",
    NOISIA_ENABLE_LOCAL_AUTH_OVERRIDE: "true", NOISIA_LOCAL_AUTH_EMAIL: "actor@example.invalid",
    NOISIA_SIGNAL_LISTENING_ENABLED: "true", README_WEBHOOK_SECRET: crypto.randomUUID(), DATABASE_URL: "postgresql://localhost/unused"
  });
  const { db, pool } = load("../db");
  const unexpected = () => { throw new Error("unexpected side effect"); };
  t.mock.method(pool, "query", unexpected);
  t.mock.method(pool, "connect", unexpected);
  t.mock.method(globalThis, "fetch", unexpected);
  let reads = 0;
  const actor = { id, status: "suspended", primaryRole: "noisia_admin", userType: "noisia_internal", email: "actor@example.invalid" };
  const chain = { from: () => chain, where: () => chain, limit: async () => { reads++; return [actor]; } };
  t.mock.method(db, "select", () => chain);
  const session = load("./session");
  const routes = readdirSync(root, { recursive: true, encoding: "utf8" }).filter(f => f.endsWith("/route.ts")).sort();
  const failures: string[] = [];
  let checked = 0;
  for (const file of routes) {
    if (["auth/[kindeAuth]/route.ts", "auth/kinde_callback/route.ts"].includes(file)) continue; // SDK login and logout only.
    const handlers = load(path.join(root, file));
    for (const method of ["POST", "PUT", "PATCH", "DELETE", ...(file.startsWith("brands/") ? ["GET"] : [])]) {
      if (typeof handlers[method] !== "function") continue;
      const params = Object.fromEntries([...file.matchAll(/\[(\w+)\]/gu)].map(match => [match[1], id]));
      const body = file.endsWith("/brand-context/processing-quote/route.ts") ? {
        contract_version: "client-brand-context-processing-request-v1",
        confirmation: "prepare_brand_context_within_shown_cap",
        expected_quote: { available_today_micro_usd: null, maximum_micro_usd: null,
          observed_at: "2026-01-01T00:00:00.000Z", expires_at: "2026-01-02T00:00:00.000Z", reference: "qv1_" + "0".repeat(64) }
      } : {};
      const request = new NextRequest("https://studio.invalid/api/" + file.replace(/\[\w+\]/gu, id).slice(0, -9), {
        method, headers: { "Content-Type": "application/json", "Idempotency-Key": id }, body: method === "GET" ? undefined : JSON.stringify(body)
      });
      reads = 0;
      try {
        const response = await handlers[method](request, { params: Promise.resolve(params) });
        if (![401, 403].includes(response.status) || (!reads && file !== "readme/personalized-docs/route.ts")) failures.push(method + " " + file + " " + response.status + "/" + reads);
      } catch (error) { failures.push(method + " " + file + " " + (error as Error).name); }
      checked++;
    }
  }
  t.diagnostic("mutations and brand reads checked: " + checked);
  assert.ok(checked > 80);
  assert.deepEqual(failures, []);
  assert.equal(await session.getAuthenticatedAppUser(), null);
  assert.equal((await session.resolveAuthenticatedAppSession()).session.appUser.status, "suspended");
  actor.status = "active";
  assert.equal((await session.getAuthenticatedAppUser()).appUser.id, id);
});
