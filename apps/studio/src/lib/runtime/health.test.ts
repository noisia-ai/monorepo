import assert from "node:assert/strict";
import test from "node:test";
import { GET } from "../../app/api/health/route";
import { checkDependencies, heartbeatKeys, healthProbes } from "./health";

const now = 1800000000000;
const database = async () => {};
const failure = async () => {
  throw new Error("private_canary");
};

test("a successful Redis read alone is not evidence of a recent worker", async () => {
  for (const value of [null, "", "invalid", String(now - 45000), String(now + 1)]) {
    const result = await checkDependencies({ database, heartbeat: async () => Array(6).fill(value) }, () => now);
    assert.deepEqual(result, { database: "ok", redis: "ok", worker: "error" });
  }
  const heartbeat = async () => Array(6).fill(String(now - 44999));
  assert.deepEqual(await checkDependencies({ database, heartbeat }, () => now), {
    database: "ok",
    redis: "ok",
    worker: "ok",
  });
  assert.deepEqual(await checkDependencies({ database: failure, heartbeat }, () => now), {
    database: "error",
    redis: "ok",
    worker: "ok",
  });
  const hang = () => new Promise<never>(() => {});
  assert.deepEqual(await checkDependencies({ database: hang, heartbeat: hang }, () => now, 5), {
    database: "error",
    redis: "error",
    worker: "unknown",
  });
});

test("the public probe and deep monitor distinguish Redis outage from stopped worker", async (t) => {
  for (const key of [
    "DATABASE_URL",
    "REDIS_URL",
    "KINDE_CLIENT_ID",
    "KINDE_CLIENT_SECRET",
    "KINDE_ISSUER_URL",
    "KINDE_SITE_URL",
    "KINDE_POST_LOGIN_REDIRECT_URL",
    "KINDE_POST_LOGOUT_REDIRECT_URL",
  ])
    process.env[key] = "private_canary";
  let time = now;
  t.mock.method(Date, "now", () => time);
  t.mock.method(healthProbes, "database", database);
  let calls = 0;
  t.mock.method(healthProbes, "heartbeat", async () => {
    calls++;
    if (calls === 1) return failure();
    return [String(time), calls === 2 ? null : String(time), ...Array(4).fill(String(time))];
  });
  for (const [redis, worker, status] of [
    ["error", "unknown", 503],
    ["ok", "error", 503],
    ["ok", "ok", 200],
  ] as const) {
    for (const suffix of ["", "?deep=1"]) {
      const response = await GET(new Request("https://studio.invalid/api/health" + suffix));
      assert.equal(response.status, suffix ? status : 200);
      assert.equal(response.headers.get("cache-control"), "no-store");
      const body = await response.json();
      assert.equal(body.readiness, status === 503 ? "degraded" : "ok");
      assert.equal(body.checks.redis, redis);
      assert.equal(body.checks.worker, worker);
      assert.doesNotMatch(JSON.stringify(body), /private_canary|KINDE|REDIS_URL|stack|query-engine/);
    }
    time += 3000;
  }
  assert.equal(calls, 3);
});

test("each Signal and study consumer must be alive even if query-engine is healthy", async t => {
  const env = { ...process.env };
  t.after(() => { process.env = env; });
  process.env.NOISIA_DATA_OS_QUEUE_NAME = "synthetic-data";
  process.env.NOISIA_SIGNAL_SEMANTIC_RESOLUTION_QUEUE_NAME = "synthetic-semantic";
  const keys = await heartbeatKeys();
  assert.equal(new Set(keys).size, 6);
  assert.deepEqual(keys.slice(1,3), ["noisia:worker-alive:synthetic-data","noisia:worker-alive:synthetic-semantic"]);
  for (const i of keys.keys()) {
    const values = keys.map((_, index) => i === index ? null : String(now));
    const status = await checkDependencies({ database, heartbeat: async () => values }, () => now);
    assert.equal(status.worker, "error");
  }
});
