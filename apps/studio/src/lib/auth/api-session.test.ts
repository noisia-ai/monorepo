import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import { NextRequest } from "next/server";
import { clientContracts } from "../data-os/client-contracts";
import { apiGuardPolicies, denied } from "./api-guard-policies.test-data";

const load = createRequire(import.meta.url);
const root = path.resolve(import.meta.dirname, "../../app/api");
const id = "11111111-1111-4111-8111-111111111111";
const policies = new Map<string, string>();
for (const [policy, entries] of Object.entries(apiGuardPolicies)) {
  for (const key of entries) {
    assert.ok(!policies.has(key), "Duplicate API policy for " + key);
    policies.set(key, policy);
  }
}

function policyFor(key: string) {
  const policy = policies.get(key);
  assert.ok(policy, "Classify the API method before it ships: " + key);
  return policy;
}

test("an unknown endpoint or method cannot inherit an exception", () => {
  assert.throws(() => policyFor("POST health"), /Classify/);
  assert.throws(() => policyFor("GET public/unregistered"), /Classify/);
});

function input(route: string, method: string) {
  const params = Object.fromEntries([...route.matchAll(/\[(\w+)\]/gu)].map(match => [match[1], id]));
  if ("kind" in params) params.kind = "topic";
  const body = route.endsWith("/brand-context/processing-quote") ? {
    contract_version: "client-brand-context-processing-request-v1",
    confirmation: "prepare_brand_context_within_shown_cap",
    expected_quote: { available_today_micro_usd: null, maximum_micro_usd: null,
      observed_at: "2026-01-01T00:00:00.000Z", expires_at: "2026-01-02T00:00:00.000Z", reference: "qv1_" + "0".repeat(64) }
  } : { email: "test@example.invalid", question: "synthetic" };
  const request = new NextRequest("https://studio.invalid/api/" + route.replace(/\[\w+\]/gu, id) + "?view=all_conversations", {
    method, headers: { "Content-Type": "application/json", "Idempotency-Key": id },
    body: ["GET", "HEAD"].includes(method) ? undefined : JSON.stringify(body)
  });
  return [request, { params: Promise.resolve(params) }] as const;
}

test("API handlers reject inactive and inconsistent identities before any business data", async t => {
  Object.assign(process.env, {
    NODE_ENV: "test", RAILWAY_ENVIRONMENT: "test", VERCEL_ENV: "test",
    NOISIA_ENABLE_LOCAL_AUTH_OVERRIDE: "true", NOISIA_LOCAL_AUTH_EMAIL: "actor@example.invalid",
    NOISIA_CONVERSATIONAL_ONBOARDING: "true", NOISIA_SIGNAL_LISTENING_ENABLED: "true",
    NOISIA_DATA_OS_ENABLED: "true", NOISIA_DATA_OS_SERVING_ENABLED: "true", NOISIA_SIGNAL_WORKSPACE_API_ENABLED: "true",
    NOISIA_AGENT_ENABLED: "true", NOISIA_AGENT_WEBHOOK_ENABLED: "true", ANTHROPIC_WEBHOOK_SIGNING_KEY: crypto.randomUUID(),
    README_WEBHOOK_SECRET: crypto.randomUUID(), DATABASE_URL: "postgresql://localhost/unused"
  });
  const { healthProbes } = load("../runtime/health");
  t.mock.method(healthProbes, "database", async () => {});
  t.mock.method(healthProbes, "heartbeat", async () => Array(6).fill(null));
  const { db, pool } = load("../db");
  let effects = 0;
  const unexpected = () => { effects++; throw new Error("unexpected side effect"); };
  for (const method of ["query", "connect"]) t.mock.method(pool, method, unexpected);
  for (const method of ["update", "insert", "delete", "transaction"]) t.mock.method(db, method, unexpected);
  t.mock.method(globalThis, "fetch", unexpected);
  let reads = 0;
  const admin = { primaryRole: "noisia_admin", userType: "noisia_internal", status: "active" };
  const actor = { ...admin, id, organizationId: id, email: "actor@example.invalid" };
  const chain = { from: () => chain, where: () => chain, limit: async () => { reads++; return [actor]; } };
  t.mock.method(db, "select", () => reads ? unexpected() : chain);

  // Test dispatch to the SDK without making an OIDC request.
  const sdk = load.cache[load.resolve("@kinde-oss/kinde-auth-nextjs/server")] ??
    (load("@kinde-oss/kinde-auth-nextjs/server"), load.cache[load.resolve("@kinde-oss/kinde-auth-nextjs/server")]);
  assert.ok(sdk);
  const original = sdk.exports;
  let dispatched = 0;
  sdk.exports = { ...original, handleAuth: () => async () => { dispatched++; return new Response(null, { status: 204 }); } };
  t.after(() => { sdk.exports = original; });

  const session = load("./session");
  const suspended = { ...admin, status: "suspended" };
  const viewer = { primaryRole: "client_viewer", userType: "client", status: "active" };
  const invalid = [suspended, { ...admin, status: "inactive" }, { ...admin, status: "invited" }, { ...viewer, primaryRole: "unknown" },
    { ...admin, userType: "client" }, { ...viewer, userType: "noisia_internal" }];
  const routes = readdirSync(root, { recursive: true, encoding: "utf8" }).filter(f => /(^|\/)route\.[jt]sx?$/u.test(f)).sort();
  const failures: string[] = [];
  let checked = 0, requests = 0;
  for (const file of routes) {
    const route = path.dirname(file).split(path.sep).join("/");
    const handlers = load(path.join(root, file));
    for (const method of ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"]) {
      if (typeof handlers[method] !== "function") continue;
      const key = method + " " + route;
      const policy = policyFor(key);
      if (policy === "manager" || policy === "scoped") {
        const contract = key.replace(" data-os/signal/[workspaceId]/", " ").replace(" data-os/signal/[workspaceId]", " home");
        if (!denied.includes(contract) && contract !== "GET corpora/[id]/engine-analysis/selected") {
          assert.ok(Object.hasOwn(clientContracts, contract), "Missing client contract for " + key);
        }
      }
      const special = ["protocol", "credential", "open", "closed"].includes(policy);
      const cases = special ? [suspended] : [...invalid];
      if (policy === "manager" || policy === "team") cases.push(viewer);
      if (policy === "team") cases.push({ ...viewer, primaryRole: "client_admin" });
      for (const identity of cases) {
        Object.assign(actor, identity);
        reads = effects = dispatched = 0;
        requests++;
        try {
          const response = await handlers[method](...input(route, method));
          const allowed = policy === "protocol" ? [204] : policy === "closed" ? [404] :
            policy === "open" ? (route === "health" ? [200, 503] : [200]) : [401, 403];
          if (!allowed.includes(response.status) || effects || reads !== Number(!special) || dispatched !== Number(policy === "protocol")) {
            failures.push([key, identity.primaryRole, identity.status, response.status, reads, effects, dispatched].join(" "));
          }
        } catch (error) { failures.push(key + " " + (error as Error).name); }
      }
      checked++;
    }
  }
  t.diagnostic(JSON.stringify({ files: routes.length, methods: checked, requests, failures: failures.length }));
  assert.ok(checked >= routes.length);
  assert.deepEqual(failures.slice(0, 20), []);
  async function resolve(row: typeof admin) {
    reads = 0;
    Object.assign(actor, row);
    return session.getAuthenticatedAppUser();
  }
  assert.equal(await resolve(suspended), null);
  reads = 0;
  assert.equal((await session.resolveAuthenticatedAppSession()).session.appUser.status, "suspended");
  for (const row of [admin, viewer, { ...viewer, primaryRole: "client_admin" }]) {
    assert.equal((await resolve(row)).appUser.id, id);
  }

  const { requireStudioUser, requirePortalUser } = load("./guards");
  for (const [name, guard] of [["Studio", requireStudioUser], ["Portal", requirePortalUser]] as const) {
    await t.test(name + " pages enforce active status and role ownership before returning a session", async () => {
      const unexpectedAccess: string[] = [];
      const cases = [...invalid, { ...viewer, status: "invited" }, admin, viewer, { ...viewer, primaryRole: "client_admin" }];
      for (const row of cases) {
        reads = effects = 0;
        Object.assign(actor, row);
        const shouldPass = row === admin || (name === "Portal" && row.userType === "client"
          && row.status === "active" && ["client_admin", "client_viewer"].includes(row.primaryRole));
        try {
          const result = await guard("/protected");
          if (!shouldPass || result.appUser.id !== id) unexpectedAccess.push([row.primaryRole, row.userType, row.status].join("/"));
        } catch (error) {
          const digest = (error as { digest?: string }).digest ?? "";
          const reason = row.status === "suspended" ? "reason=suspended" : "next=%2Fprotected";
          if (shouldPass || !digest.includes("/unauthorized?" + reason + ";")) throw error;
        }
        assert.deepEqual([reads, effects], [1, 0]);
      }
      assert.deepEqual(unexpectedAccess, []);
    });
  }
});

test("team PATCH checks the locked administrator again after a valid session", async t => {
  const {db} = load("../db");
  const {PATCH} = load("../../app/api/team/users/[id]/route");
  const admin = {id,email:"actor@example.invalid",status:"active",primaryRole:"noisia_admin",userType:"noisia_internal"};
  const target = {...admin,id:"22222222-2222-4222-8222-222222222222",organizationId:null};
  const chain = {from:()=>chain,where:()=>chain,limit:async()=>[admin]};
  t.mock.method(db,"select",()=>chain);
  let locked=0;
  for (const change of [{status:"suspended"},{status:"inactive"},{primaryRole:"analyst"},{userType:"client"}]) {
    const rows = [target,{...admin,...change}];
    const select = {from:()=>select,where:()=>select,orderBy:()=>select,for:async(mode:string)=>{
      assert.equal(mode,"update");locked++;return rows;
    }};
    const tx = {select:()=>select,update:()=>assert.fail("revoked actor attempted an update")};
    const transaction = t.mock.method(db,"transaction",async (work:(tx:unknown)=>unknown)=>work(tx));
    try {
      const response = await PATCH(new Request("https://example.test/",{
        method:"PATCH",body:JSON.stringify({status:"active"})
      }), {params:Promise.resolve({id:target.id})});
      assert.equal(response.status,403);
    } finally { transaction.mock.restore(); }
  }
  assert.equal(locked,4);
});
