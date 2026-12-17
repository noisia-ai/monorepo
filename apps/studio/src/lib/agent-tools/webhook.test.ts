import assert from "node:assert/strict";
import test from "node:test";

test("disabled or unconfigured webhooks have no effect, active endpoints fail closed", async () => {
  process.env.DATABASE_URL="postgresql://127.0.0.1:1/unused";
  const { POST } = await import("../../app/api/agents/webhook/route");
  const post = (signature?:string) => POST(new Request("http://localhost/api/agents/webhook",{
    method:"POST",body:"{}",headers:signature ? {"webhook-signature":signature} : {},
  }));
  process.env.NOISIA_AGENT_ENABLED="false";
  process.env.ANTHROPIC_WEBHOOK_SIGNING_KEY="synthetic";
  assert.equal((await post()).status,204);
  delete process.env.ANTHROPIC_WEBHOOK_SIGNING_KEY;
  process.env.NOISIA_AGENT_ENABLED="true";
  assert.equal((await post()).status,204);
  process.env.ANTHROPIC_WEBHOOK_SIGNING_KEY="synthetic";
  assert.equal((await post()).status,401);
  assert.equal((await post("invalid")).status,401);
});
