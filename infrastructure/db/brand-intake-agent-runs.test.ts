import assert from "node:assert/strict";
import test from "node:test";

import {
  BRAND_INTAKE_AGENT_DAILY_LIMIT_MICRO_USD_V1, BRAND_INTAKE_AGENT_MAX_CAP_MICRO_USD_V1, BRAND_INTAKE_AGENT_MODEL_V1,
  BRAND_INTAKE_AGENT_MAX_WEB_SEARCHES_V1, BRAND_INTAKE_AGENT_SPENDER_ROLES_V1, BRAND_INTAKE_AGENT_WEB_SEARCH_INPUT_TOKENS_V1,
  BRAND_INTAKE_AGENT_WEB_SEARCH_MICRO_USD_V1, BrandIntakeAgentError,
  brandIntakeAgentCapMicroUsdV1, brandIntakeAgentCostMicroUsdV1, reserveBrandIntakeAgentRunV1
} from "./brand-intake-agent-runs";

const refused = (work: () => unknown, code: string) => assert.throws(work, (error: unknown) =>
  error instanceof BrandIntakeAgentError && error.code === code, code);
const neverConnects = { connect: (async () => { throw new Error("the database must not be reached"); }) as never };

test("legacy and managed intake price only the two approved versions", () => {
  assert.equal(BRAND_INTAKE_AGENT_MODEL_V1, "claude-sonnet-4-6");
  assert.equal(brandIntakeAgentCostMicroUsdV1("claude-sonnet-5-5", {
    input_tokens: 1000, output_tokens: 10, cache_creation_input_tokens: 10, cache_read_input_tokens: 100
  }), 2135);
  for (const model of ["claude-opus-4-8", "claude-opus-5-5", "claude-fable-5-2", "constructor", ""]) {
    refused(() => brandIntakeAgentCostMicroUsdV1(model, { input_tokens: 1, output_tokens: 1 }), "agent_model_not_allowed");
  }
});

test("a call costs three millionths of a dollar per input token and fifteen per output token", () => {
  const model = BRAND_INTAKE_AGENT_MODEL_V1;
  assert.equal(brandIntakeAgentCostMicroUsdV1(model, { input_tokens: 1_000_000, output_tokens: 0 }), 3_000_000);
  assert.equal(brandIntakeAgentCostMicroUsdV1(model, { input_tokens: 0, output_tokens: 1_000_000 }), 15_000_000);
  // A one-hour call transcript: about 16 thousand tokens in, 4 thousand out. Eleven cents.
  assert.equal(brandIntakeAgentCostMicroUsdV1(model, { input_tokens: 16_000, output_tokens: 4_000 }), 108_000);
  // Cache tokens are priced too, and a fraction of a millionth rounds up.
  assert.equal(brandIntakeAgentCostMicroUsdV1(model, { input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 1, cache_read_input_tokens: 1 }), 5);
  refused(() => brandIntakeAgentCostMicroUsdV1(model, { input_tokens: -1, output_tokens: 0 }), "agent_usage_invalid");
  refused(() => brandIntakeAgentCostMicroUsdV1(model, { input_tokens: 1.5, output_tokens: 0 }), "agent_usage_invalid");
});

test("the cap shown before a call is its worst case", () => {
  const model = BRAND_INTAKE_AGENT_MODEL_V1;
  assert.equal(brandIntakeAgentCapMicroUsdV1(model, { input_tokens: 16_000, max_output_tokens: 8_000 }), 168_000);
  refused(() => brandIntakeAgentCapMicroUsdV1(model, { input_tokens: 10, max_output_tokens: 0 }), "agent_estimate_invalid");
});

test("a call whose worst case is above the limit is refused before the database or the provider is reached", async () => {
  const base = { database: neverConnects, actor_user_id: "00000000-0000-4000-8000-000000000001", kind: "transcript_to_intake" as const,
    idempotency_key: "air-fryer-call-1", request_digest: `sha256:${"a".repeat(64)}`, model: BRAND_INTAKE_AGENT_MODEL_V1 };
  const rejects = (work: Promise<unknown>, code: string) => assert.rejects(work, (error: unknown) =>
    error instanceof BrandIntakeAgentError && error.code === code, code);
  // 120 thousand tokens of input alone is 36 cents; with 16 thousand of output it passes half a dollar.
  assert.ok(brandIntakeAgentCapMicroUsdV1(base.model, { input_tokens: 120_000, max_output_tokens: 16_000 }) > BRAND_INTAKE_AGENT_MAX_CAP_MICRO_USD_V1);
  await rejects(reserveBrandIntakeAgentRunV1({ ...base, estimated_input_tokens: 120_000, max_output_tokens: 16_000 }), "agent_cost_above_limit");
  // A caller can lower the limit for one call, never raise it.
  await rejects(reserveBrandIntakeAgentRunV1({ ...base, estimated_input_tokens: 16_000, max_output_tokens: 8_000, limit_micro_usd: 100_000 }), "agent_cost_above_limit");
  await rejects(reserveBrandIntakeAgentRunV1({ ...base, estimated_input_tokens: 120_000, max_output_tokens: 16_000, limit_micro_usd: 9_000_000 }), "agent_cost_above_limit");
  await rejects(reserveBrandIntakeAgentRunV1({ ...base, model: "claude-opus-4-8", estimated_input_tokens: 10, max_output_tokens: 10 }), "agent_model_not_allowed");
  await rejects(reserveBrandIntakeAgentRunV1({ ...base, idempotency_key: "short", estimated_input_tokens: 10, max_output_tokens: 10 }), "agent_idempotency_key_required");
  await rejects(reserveBrandIntakeAgentRunV1({ ...base, request_digest: "nope", estimated_input_tokens: 10, max_output_tokens: 10 }), "agent_request_invalid");
  await rejects(reserveBrandIntakeAgentRunV1({ ...base, engagement_id: "00000000-0000-4000-8000-000000000002", estimated_input_tokens: 10, max_output_tokens: 10 }), "agent_scope_invalid");
});

test("the limits are half a dollar a call and two dollars a day per brand, and only administrators spend", () => {
  assert.equal(BRAND_INTAKE_AGENT_MAX_CAP_MICRO_USD_V1, 500_000);
  assert.equal(BRAND_INTAKE_AGENT_DAILY_LIMIT_MICRO_USD_V1, 2_000_000);
  assert.deepEqual([...BRAND_INTAKE_AGENT_SPENDER_ROLES_V1], ["noisia_admin", "founder", "admin"]);
  assert.equal((BRAND_INTAKE_AGENT_SPENDER_ROLES_V1 as readonly string[]).includes("analyst"), false);
});

test("what a brand spent includes the reading of the call it was created from, in its receipts and in its daily limit", async () => {
  const { readFileSync } = await import("node:fs");
  const source = readFileSync(new URL("./brand-intake-agent-runs.ts", import.meta.url), "utf8");
  assert.match(source, /const OF_BRAND = `\(brand_id=\$1::uuid OR transcript_id IN \(SELECT id FROM brand_call_transcripts WHERE brand_id=\$1::uuid\)\)`;/u);
  // The list, its total and the admission of a new call all read the same rule.
  assert.equal(source.split("${OF_BRAND}").length - 1, 3);
  assert.match(source, /CASE WHEN \$1::uuid IS NULL THEN brand_id IS NULL AND actor_user_id=\$2::uuid ELSE \$\{OF_BRAND\} END/u);
  assert.equal(/WHERE brand_id=\$1::uuid ORDER BY|ELSE brand_id=\$1::uuid END/u.test(source), false);
});

test("a call that may search the web is capped with each search and with what a search can bring back", () => {
  const model = BRAND_INTAKE_AGENT_MODEL_V1;
  assert.deepEqual([BRAND_INTAKE_AGENT_WEB_SEARCH_MICRO_USD_V1, BRAND_INTAKE_AGENT_WEB_SEARCH_INPUT_TOKENS_V1, BRAND_INTAKE_AGENT_MAX_WEB_SEARCHES_V1], [10_000, 15_000, 2]);
  // Brand research: about 2 thousand tokens of request, 4,096 of answer, two searches.
  // (2,000 + 2 x 15,000) x 3 + 4,096 x 15 + 2 x 10,000 = 177,440 millionths: under eighteen cents.
  assert.equal(brandIntakeAgentCapMicroUsdV1(model, { input_tokens: 2_000, max_output_tokens: 4_096, max_web_searches: 2 }), 177_440);
  // Without searches the cap is what it always was.
  assert.equal(brandIntakeAgentCapMicroUsdV1(model, { input_tokens: 2_000, max_output_tokens: 4_096 }), 2_000 * 3 + 4_096 * 15);
  assert.equal(brandIntakeAgentCapMicroUsdV1(model, { input_tokens: 2_000, max_output_tokens: 4_096, max_web_searches: 0 }), 2_000 * 3 + 4_096 * 15);
  // No call is allowed more searches than the limit, and half a search is not a number of searches.
  refused(() => brandIntakeAgentCapMicroUsdV1(model, { input_tokens: 10, max_output_tokens: 10, max_web_searches: 3 }), "agent_estimate_invalid");
  refused(() => brandIntakeAgentCapMicroUsdV1(model, { input_tokens: 10, max_output_tokens: 10, max_web_searches: 1.5 }), "agent_estimate_invalid");
  // What it cost is what the provider reports: its tokens, which include what the searches brought back, and each search made.
  assert.equal(brandIntakeAgentCostMicroUsdV1(model, { input_tokens: 21_400, output_tokens: 1_900, web_search_requests: 2 }), 21_400 * 3 + 1_900 * 15 + 20_000);
  assert.equal(brandIntakeAgentCostMicroUsdV1(model, { input_tokens: 21_400, output_tokens: 1_900, web_search_requests: 0 }), 21_400 * 3 + 1_900 * 15);
  refused(() => brandIntakeAgentCostMicroUsdV1(model, { input_tokens: 1, output_tokens: 1, web_search_requests: -1 }), "agent_usage_invalid");
});

test("the searches a call made are written on its receipt when it is settled, whether it answered or failed", async () => {
  const { readFileSync } = await import("node:fs");
  const source = readFileSync(new URL("./brand-intake-agent-runs.ts", import.meta.url), "utf8");
  assert.equal(source.split("web_searches=$7").length - 1, 2);
  assert.match(source, /args\.usage\.web_search_requests \?\? null\]\)\)\.rows\[0\]!;/u);
  assert.match(source, /usage\?\.web_search_requests \?\? null\]\)\)\.rows\[0\]!;/u);
  // The cap a receipt is reserved with counts the searches it was allowed.
  assert.match(source, /max_output_tokens: args\.max_output_tokens, max_web_searches: args\.max_web_searches/u);
});

test("only the person who paid for a reading gets it back, and only one that answered", async () => {
  const { readFileSync } = await import("node:fs");
  const { loadLatestOwnTranscriptReadingV1 } = await import("./brand-intake-agent-runs");
  await assert.rejects(loadLatestOwnTranscriptReadingV1({ database: neverConnects, actor_user_id: "00000000-0000-4000-8000-000000000001", transcript_id: "nope", brief_kind: "brand_study" }),
    (error: unknown) => error instanceof BrandIntakeAgentError && error.code === "agent_run_not_found");
  const source = readFileSync(new URL("./brand-intake-agent-runs.ts", import.meta.url), "utf8");
  assert.match(source, /WHERE transcript_id=\$1::uuid AND actor_user_id=\$2::uuid AND kind='transcript_to_intake' AND status='completed' AND result->>'kind'=\$3\s+ORDER BY completed_at DESC, id LIMIT 1/u);
});
