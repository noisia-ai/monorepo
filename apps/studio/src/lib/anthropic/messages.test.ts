import assert from "node:assert/strict";
import test from "node:test";

import { AnthropicCallError, callAnthropicTool, countAnthropicInputTokens, type AnthropicToolRequest } from "./messages";

const request: AnthropicToolRequest = {
  model: "claude-sonnet-4-6", max_tokens: 4096, system: "system", tools: [{ name: "propose" }],
  tool_choice: { type: "tool", name: "propose" }, messages: [{ role: "user", content: "brief" }]
};

function fakeFetch(status: number, body: unknown) {
  const calls: Array<{ body: Record<string, unknown>; headers: Record<string, string>; url: string }> = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    calls.push({ url, headers: init.headers as Record<string, string>, body: JSON.parse(init.body as string) });
    return new Response(JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
  return { calls, fetchImpl };
}

test("counting tokens sends the request without its output limit and is a different address from the paid call", async () => {
  const { calls, fetchImpl } = fakeFetch(200, { input_tokens: 1234 });
  assert.equal(await countAnthropicInputTokens(request, { apiKey: "test-key", fetch: fetchImpl }), 1234);
  assert.equal(calls[0]!.url, "https://api.anthropic.com/v1/messages/count_tokens");
  assert.equal("max_tokens" in calls[0]!.body, false);
  assert.equal(calls[0]!.body.model, "claude-sonnet-4-6");
  assert.equal(calls[0]!.headers["anthropic-version"], "2023-06-01");
});

test("the paid call returns what the model put in the tool, with the usage it reports", async () => {
  const { calls, fetchImpl } = fakeFetch(200, {
    stop_reason: "tool_use", usage: { input_tokens: 900, output_tokens: 300 },
    content: [{ type: "text", text: "ignored" }, { type: "tool_use", name: "propose", input: { category: "Air fryers" } }]
  });
  const answer = await callAnthropicTool(request, { apiKey: "test-key", fetch: fetchImpl });
  assert.equal(calls[0]!.url, "https://api.anthropic.com/v1/messages");
  assert.equal(calls[0]!.body.max_tokens, 4096);
  assert.deepEqual(answer.input, { category: "Air fryers" });
  assert.deepEqual(answer.usage, { input_tokens: 900, output_tokens: 300, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 });
});

test("an answer cut short or without the tool is not used, but its usage is still reported", async () => {
  const cut = fakeFetch(200, { stop_reason: "max_tokens", usage: { input_tokens: 900, output_tokens: 4096 },
    content: [{ type: "tool_use", name: "propose", input: { category: "Air" } }] });
  const answer = await callAnthropicTool(request, { apiKey: "test-key", fetch: cut.fetchImpl });
  assert.equal(answer.input, null);
  assert.equal(answer.usage.output_tokens, 4096);
  const other = fakeFetch(200, { stop_reason: "end_turn", usage: { input_tokens: 1, output_tokens: 1 }, content: [{ type: "text", text: "no tool" }] });
  assert.equal((await callAnthropicTool(request, { apiKey: "test-key", fetch: other.fetchImpl })).input, null);
});

test("each failure says what is known about its cost", async () => {
  const failure = (code: string, charged: unknown) => (error: unknown) => {
    assert.ok(error instanceof AnthropicCallError);
    assert.deepEqual([error.code, error.charged], [code, charged]);
    return true;
  };
  const never = (async () => { throw new Error("must not be called"); }) as unknown as typeof fetch;
  // Never sent, or refused by the provider: free.
  await assert.rejects(callAnthropicTool(request, { apiKey: "", fetch: never }), failure("anthropic_key_missing", "none"));
  await assert.rejects(callAnthropicTool(request, { apiKey: "test-key", fetch: fakeFetch(529, { error: { message: "overloaded" } }).fetchImpl }), failure("anthropic_rejected", "none"));
  await assert.rejects(countAnthropicInputTokens(request, { apiKey: "test-key", fetch: fakeFetch(200, { tokens: 3 }).fetchImpl }), failure("anthropic_response_invalid", "none"));
  // Sent, and no readable answer came back: nobody can say it was free.
  const timeout = (async () => { throw Object.assign(new Error("timed out"), { name: "TimeoutError" }); }) as unknown as typeof fetch;
  await assert.rejects(callAnthropicTool(request, { apiKey: "test-key", fetch: timeout }), failure("anthropic_timeout", "unknown"));
  const dropped = (async () => { throw new Error("socket hang up"); }) as unknown as typeof fetch;
  await assert.rejects(callAnthropicTool(request, { apiKey: "test-key", fetch: dropped }), failure("anthropic_request_failed", "unknown"));
  await assert.rejects(callAnthropicTool(request, { apiKey: "test-key", fetch: fakeFetch(200, { content: [] }).fetchImpl }), failure("anthropic_response_invalid", "unknown"));
  const unreadable = (async () => new Response("<html>gateway</html>", { status: 200 })) as unknown as typeof fetch;
  await assert.rejects(callAnthropicTool(request, { apiKey: "test-key", fetch: unreadable }), failure("anthropic_response_invalid", "unknown"));
});
