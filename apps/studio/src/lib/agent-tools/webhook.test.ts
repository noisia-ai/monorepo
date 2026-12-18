import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import test from "node:test";
import { POST } from "../../app/api/agents/webhook/route";

const load = createRequire(import.meta.url);
const { Webhook } = createRequire(load.resolve("@anthropic-ai/sdk"))("standardwebhooks");
const key = "whsec_" + randomBytes(32).toString("base64");
const signer = new Webhook(key);
const base = {
  id: "whe_synthetic",
  type: "event",
  created_at: new Date().toISOString(),
  data: { type: "session.status_idled", session_id: "sesn_synthetic", id: "sesn_synthetic" },
};

function signed(value: unknown, change = "", offset = 0) {
  const text = JSON.stringify(value);
  const time = new Date(Date.now() + offset);
  const headers = {
    "webhook-id": base.id,
    "webhook-timestamp": String(Math.floor(time.getTime() / 1000)),
    "webhook-signature": signer.sign(base.id, time, text),
  };
  return new Request("https://studio.invalid/api/agents/webhook", {
    method: "POST",
    body: text + change,
    headers,
  });
}

test("webhooks are opt-in and an enabled receiver without its key asks for redelivery", async () => {
  process.env.NOISIA_AGENT_ENABLED = "true";
  delete process.env.NOISIA_AGENT_WEBHOOK_ENABLED;
  process.env.ANTHROPIC_WEBHOOK_SIGNING_KEY = key;
  assert.equal((await POST(signed(base))).status, 204);
  process.env.NOISIA_AGENT_ENABLED = "false";
  process.env.NOISIA_AGENT_WEBHOOK_ENABLED = "true";
  assert.equal((await POST(signed(base))).status, 204);
  process.env.NOISIA_AGENT_ENABLED = "true";
  delete process.env.ANTHROPIC_WEBHOOK_SIGNING_KEY;
  assert.equal((await POST(signed(base))).status, 503);
});

test("official verifier rejects altered, stale, oversized and inconsistent deliveries before storage", async () => {
  process.env.NOISIA_AGENT_ENABLED = "true";
  process.env.NOISIA_AGENT_WEBHOOK_ENABLED = "true";
  process.env.ANTHROPIC_WEBHOOK_SIGNING_KEY = key;
  const invalid = signed(base);
  invalid.headers.delete("webhook-signature");
  const wrong = signed(base);
  wrong.headers.set("webhook-signature", "invalid");
  for (const req of [
    invalid,
    wrong,
    signed(base, " "),
    signed(base, "", -601000),
    signed(base, "", 601000),
    signed({ ...base, id: "whe_mismatch" }),
    signed({ ...base, data: { ...base.data, id: "sesn_other" } }),
    signed({ ...base, extra: "x".repeat(65536) }),
    signed({ ...base, created_at: "invalid" }),
  ]) {
    const response = await POST(req);
    assert.equal(response.status, 401);
    assert.equal(await response.text(), "");
  }
  assert.equal((await POST(signed({ ...base, data: { type: "session.created" } }))).status, 204);
});

test("signed session receipts are minimal, repeated deliveries use the event key, database errors stay private", async (t) => {
  process.env.DATABASE_URL = "postgresql://127.0.0.1:1/unused";
  process.env.NOISIA_AGENT_ENABLED = "true";
  process.env.NOISIA_AGENT_WEBHOOK_ENABLED = "true";
  process.env.ANTHROPIC_WEBHOOK_SIGNING_KEY = key;
  delete process.env.ANTHROPIC_API_KEY;
  const { pool } = await import("../db");
  const writes: unknown[] = [];
  const query = t.mock.method(pool, "query", async (_: string, params: unknown[]) => {
    writes.push(params);
  });
  t.mock.method(globalThis, "fetch", () => assert.fail("network"));
  const logs = [
    t.mock.method(console, "error", () => {}),
    t.mock.method(console, "warn", () => {}),
    t.mock.method(console, "log", () => {}),
  ];
  for (const body of [base, base, { ...base, data: { type: "session.status_terminated", id: base.data.id } }]) {
    assert.equal((await POST(signed({ ...body, private: "private_canary" }))).status, 204);
    assert.deepEqual(writes.at(-1), [base.id, base.data.id, body.data.type, base.created_at]);
  }
  query.mock.mockImplementation(async () => {
    throw new Error("private_canary");
  });
  const response = await POST(signed(base));
  assert.equal(response.status, 503);
  assert.equal(await response.text(), "");
  assert.deepEqual(
    logs.map((l) => l.mock.callCount()),
    [0, 0, 0],
  );
});
