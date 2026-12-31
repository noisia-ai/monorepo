import ts from "typescript";
import { randomUUID } from "node:crypto";
import { openLimit, sealLimit } from "../api/operation-quote";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

import { BRAND_RESEARCH_TOOL, brandResearchInputSchema, brandResearchRequest, brandResearchRequestDigest, brandResearchSuggestions } from "./brand-research";
import { BrandResearchError, estimateBrandResearch, runBrandResearch, type BrandResearchDeps } from "./brand-research-service";

// An invented brand. No company, brand or person here is real.
const input = brandResearchInputSchema.parse({
  brand: "Freidora Uno", organization_name: "Casa Ejemplo", countries: ["MX"], industry: "Electrodomésticos", subindustries: ["Freidoras de aire"], locale: "es-MX"
});
const limits = { model: "claude-sonnet-4-6", maxOutputTokens: 4096, maxWebSearches: 2 };
const usage = { input_tokens: 21_400, output_tokens: 1_900, web_search_requests: 2 };
// (2,000 + 2 x 15,000) x 3 + 4,096 x 15 + 2 x 10,000
const CAP = 177_440;
const answer = {
  strategic_description: "Freidora Uno es la freidora de aire de Casa Ejemplo, vendida en México en tiendas departamentales y en línea. ".repeat(2),
  aliases: ["Freidora Uno", "freidora uno"], competitors: ["Kitchen Co", "Fry House"], knowledge_base_notes: "- Vende freidoras de aire.", research_assumptions: []
};

function harness(overrides: Partial<BrandResearchDeps> = {}) {
  const log: string[] = [];
  const runs = new Map<string, { result: Record<string, unknown> | null; status: string; usage: typeof usage | null }>();
  const reserved: Array<Parameters<BrandResearchDeps["reserveRun"]>[0]> = [];
  const run = (id: string) => {
    const stored = runs.get(id)!;
    return {
      id, kind: "brand_research" as const, brand_id: null, engagement_id: null, transcript_id: null, model: "claude-sonnet-4-6", estimated_input_tokens: 2_000,
      max_output_tokens: 4_096, cap_micro_usd: CAP, status: stored.status as "reserved", input_tokens: stored.usage?.input_tokens ?? null,
      output_tokens: stored.usage?.output_tokens ?? null, web_searches: stored.usage?.web_search_requests ?? null,
      cost_micro_usd: stored.usage ? stored.usage.input_tokens * 3 + stored.usage.output_tokens * 15 + stored.usage.web_search_requests * 10_000 : null,
      result: stored.result, error_code: null, exceeded_cap: false, created_at: "2026-12-05T00:00:00.000Z", completed_at: null
    };
  };
  const deps: BrandResearchDeps = {
    costLimit: 500_000,
    costCap: ({ input_tokens, max_output_tokens, max_web_searches }) => (input_tokens + max_web_searches * 15_000) * 3 + max_output_tokens * 15 + max_web_searches * 10_000,
    countTokens: async () => { log.push("count"); return 2_000; },
    reserveRun: async (args) => {
      log.push("reserve"); reserved.push(args);
      if (runs.has(args.idempotency_key)) return { state: "replay", run: run(args.idempotency_key) };
      runs.set(args.idempotency_key, { status: "reserved", result: null, usage: null });
      return { state: "reserved", run: run(args.idempotency_key) };
    },
    callTool: async () => { log.push("call"); return { input: answer, usage, stop_reason: "tool_use", text: "" }; },
    completeRun: async ({ run_id, result, usage: spent }) => { log.push("complete"); runs.set(run_id, { status: "completed", result, usage: spent as typeof usage }); return run(run_id); },
    failRun: async ({ run_id, error_code, charged }) => { log.push(`fail:${error_code}:${typeof charged === "string" ? charged : "usage"}`); return run(run_id); },
    ...overrides
  };
  return { deps, log, reserved };
}
const refuses = (work: Promise<unknown>, code: string, status: number) => assert.rejects(work, (error: unknown) =>
  error instanceof BrandResearchError && error.code === code && error.status === status, code);
const paid = { input, limits, actor_user_id: "actor", idempotency_key: "research-key-1", accepted_cap_micro_usd: CAP };

test("managed research leaves tool selection automatic and omits sampling settings", () => {
  const request=brandResearchRequest(input,{...limits,model:"claude-sonnet-5-5"});
  assert.equal(request.model,"claude-sonnet-5-5");
  assert.equal("temperature" in request,false);
  assert.deepEqual(request.tool_choice,{type:"auto"});
});

test("the request is the one the research always made: Sonnet 4.6, at most two searches, and the tool it ends with", () => {
  const request = brandResearchRequest(input, limits);
  assert.deepEqual([request.model, request.max_tokens, request.temperature, request.tool_choice], ["claude-sonnet-4-6", 4096, 0.1, { type: "auto" }]);
  const tools = request.tools as Array<Record<string, unknown>>;
  assert.deepEqual([tools[0]!.name, tools[0]!.max_uses, tools[1]!.name], ["web_search", 2, BRAND_RESEARCH_TOOL]);
  assert.match(request.system, /No inventes hechos verificables/u);
  assert.match(request.messages[0]!.content, /"brand": "Freidora Uno"/u);
  // Asking the same thing twice is the same request; a refinement is another one.
  assert.equal(brandResearchRequestDigest(request), brandResearchRequestDigest(brandResearchRequest(input, limits)));
  assert.notEqual(brandResearchRequestDigest(request), brandResearchRequestDigest(brandResearchRequest({ ...input, refine_instruction: "más retail" }, limits)));
});

test("the cost shown before the call counts the searches and what they can bring back, and nothing is spent to show it", async () => {
  const { deps, log } = harness();
  assert.deepEqual(await estimateBrandResearch({ input, limits }, deps), {
    model: "claude-sonnet-4-6", input_tokens: 2_000, max_output_tokens: 4096, max_web_searches: 2, cap_micro_usd: CAP, limit_micro_usd: 500_000, allowed: true
  });
  assert.deepEqual(log, ["count"]);
  // A request so long that its worst case passes the limit is said to be not allowed, and still nothing is spent.
  const long = harness({ countTokens: async () => 120_000 });
  assert.equal((await estimateBrandResearch({ input, limits }, long.deps)).allowed, false);
});

test("the paid call is made once, at most at the cost that was shown, and its receipt says what it cost and how many searches it made", async () => {
  const { deps, log, reserved } = harness();
  const result = await runBrandResearch(paid, deps);
  assert.deepEqual(log, ["count", "reserve", "call", "complete"]);
  assert.deepEqual([reserved[0]!.max_web_searches, reserved[0]!.limit_micro_usd, reserved[0]!.model, reserved[0]!.estimated_input_tokens], [2, CAP, "claude-sonnet-4-6", 2_000]);
  assert.deepEqual([result.cost_micro_usd, result.web_searches, result.replayed], [21_400 * 3 + 1_900 * 15 + 20_000, 2, false]);
  assert.deepEqual(result.suggestions.competitors, ["Kitchen Co", "Fry House"]);
  // The same key again returns the stored answer and calls nobody.
  const again = await runBrandResearch(paid, deps);
  assert.equal(again.replayed, true);
  assert.deepEqual(log.slice(4), ["count", "reserve"]);
});

test("a call is not made without the cost that was shown, nor when what was typed made it dearer", async () => {
  const { deps, log } = harness();
  await refuses(runBrandResearch({ ...paid, accepted_cap_micro_usd: 0 }, deps), "agent_estimate_required", 422);
  await refuses(runBrandResearch({ ...paid, accepted_cap_micro_usd: CAP - 1 }, deps), "agent_estimate_stale", 409);
  assert.equal(log.includes("reserve") || log.includes("call"), false);
});

test("an answer with nothing usable in it is charged and recorded, and not shown; one written as text is still read", async () => {
  const empty = harness({ callTool: async () => ({ input: null, usage, stop_reason: "end_turn", text: "No encontré nada." }) });
  await refuses(runBrandResearch(paid, empty.deps), "agent_answer_invalid", 502);
  assert.deepEqual(empty.log, ["count", "reserve", "fail:agent_answer_invalid:usage"]);
  // The model wrote the JSON instead of calling the tool: the research was paid for and is not thrown away.
  const written = harness({ callTool: async () => ({ input: null, usage, stop_reason: "end_turn", text: `Listo:\n${JSON.stringify(answer)}` }) });
  assert.deepEqual((await runBrandResearch(paid, written.deps)).suggestions.aliases.slice(0, 2), ["Freidora Uno", "freidora uno"]);
  assert.equal(brandResearchSuggestions({ input: null, text: "sin json" }, input), null);
  // A call whose end nobody knows is closed at its cap and not made again by itself.
  const lost = harness({ callTool: async () => { throw Object.assign(new Error("timeout"), { code: "anthropic_timeout", charged: "unknown" }); } });
  await refuses(runBrandResearch(paid, lost.deps), "agent_outcome_unknown", 502);
  assert.deepEqual(lost.log, ["count", "reserve", "fail:anthropic_timeout:unknown"]);
});

test("the estimate of a real research request reaches the counting address without the search tool", async () => {
  const { countAnthropicInputTokens, SERVER_TOOL_DEFINITION_TOKENS } = await import("../anthropic/messages");
  const sent: Array<Record<string, unknown>> = [];
  const fetchImpl = (async (_url: string, init: RequestInit) => {
    const body = JSON.parse(init.body as string) as Record<string, unknown>;
    sent.push(body);
    // What the provider does with a tool it runs itself in a count: it refuses the request.
    const refused = (body.tools as Array<{ type?: string }>).some((tool) => typeof tool.type === "string" && tool.type.startsWith("web_search"));
    return new Response(JSON.stringify(refused ? { type: "error", error: { type: "invalid_request_error" } } : { input_tokens: 2_000 }), { status: refused ? 400 : 200 });
  }) as unknown as typeof fetch;
  const { deps } = harness({ countTokens: (request) => countAnthropicInputTokens(request, { apiKey: "test-key", fetch: fetchImpl }) });
  const estimate = await estimateBrandResearch({ input, limits }, deps);
  assert.equal(estimate.input_tokens, 2_000 + SERVER_TOOL_DEFINITION_TOKENS);
  assert.equal(estimate.cap_micro_usd, CAP + SERVER_TOOL_DEFINITION_TOKENS * 3);
  assert.deepEqual((sent[0]!.tools as Array<{ name: string }>).map((tool) => tool.name), [BRAND_RESEARCH_TOOL]);
  // The real wiring counts with that same function.
  const wiring = readFileSync(path.resolve(import.meta.dirname, "brand-research-deps.ts"), "utf8");
  assert.match(wiring, /countTokens: \(request\) => countAnthropicInputTokens\(request\),/u);
});

test("brand research only accepts the reference for the exact preview and never returns amounts", async () => {
  process.env.KINDE_CLIENT_SECRET = randomUUID();
  const { deps, log, reserved } = harness();
  const source = readFileSync(new URL("../../app/api/brands/intake-suggestions/route.ts", import.meta.url), "utf8");
  const handlers: Record<string, unknown> = {};
  let actor = "actor";
  const bindings = { ...await import("./client-reader"), brandResearchInputSchema, estimateBrandResearch, runBrandResearch, openLimit, sealLimit,
    getAuthenticatedAppUser: async () => actor ? { appUser: { id: actor, userType: "noisia_internal", primaryRole: "analyst" } } : null, unauthorized: () => new Response(null, { status: 401 }),
    canCreateBrandOrTheme: () => true, clientBrandCreationDecisionV1: () => ({ allowed: false }), brandResearchDeps: () => deps };
  new Function("require", "exports", ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
  }).outputText)(() => bindings, handlers);
  const post = handlers.POST as (request: Request) => Promise<Response>;
  const send = (body: unknown, suffix = "") => post(new Request("https://studio.invalid/research" + suffix,
    { method: "POST", body: JSON.stringify(body), headers: { "Idempotency-Key": "research-key-1" } }));
  const preview = await (await send(input, "?estimate=1")).json();
  assert.doesNotMatch(JSON.stringify(preview), /micro_usd|input_tokens/);
  const reference = preview.estimate.reference;
  assert.ok(reference);
  assert.equal((await send({ ...input, cap_micro_usd: CAP })).status, 422);
  assert.equal((await send({ ...input, reference, industry: "other" })).status, 422);
  actor = "";
  assert.equal((await send({ ...input, reference })).status, 401);
  actor = "other";
  assert.equal((await send({ ...input, reference })).status, 422);
  assert.equal(reserved.length, 0);
  actor = "actor";
  for (const replayed of [false, true]) {
    const result = await (await send({ ...input, reference })).json();
    assert.equal(result.receipt.replayed, replayed);
    assert.doesNotMatch(JSON.stringify(result), /micro_usd|run_id|input_tokens/);
  }
  assert.equal(log.filter(x => x === "call").length, 1);
});

test("the form keeps the preview and idempotency key without accepting a user-defined limit", () => {
  const read = (relative: string) => readFileSync(path.resolve(import.meta.dirname, relative), "utf8");
  const route = read("../../app/api/brands/intake-suggestions/route.ts");
  // No call to the provider of its own: counting and calling both go through the service.
  assert.equal(/fetch\(|api\.anthropic\.com/u.test(route), false);
  assert.ok(route.indexOf("if (!session) return unauthorized();") < route.indexOf("estimateBrandResearch(") && route.indexOf("estimateBrandResearch(") < route.indexOf("runBrandResearch("));
  assert.match(route, /if \(idempotency_key\.length < 8 \|\| idempotency_key\.length > 200\) return Response\.json\(\{ error: "idempotency_key_required" \}, \{ status: 400 \}\);/u);
  assert.match(route, /actor_user_id: session\.appUser\.id/u);
  // Who may spend is decided by the receipts, for a brand that does not exist yet.
  const wiring = read("brand-research-deps.ts");
  assert.match(wiring, /reserveBrandIntakeAgentRunV1\(\{ database: pool, kind: "brand_research", \.\.\.args \}\)/u);

  const form = read("../../components/brands/BrandOsForm.tsx");
  const estimate = form.indexOf('fetch("/api/brands/intake-suggestions?estimate=1"'), pay = form.indexOf('fetch("/api/brands/intake-suggestions", {');
  assert.ok(estimate > 0 && pay > estimate);
  assert.match(form, /if \(aiEstimate\?\.signature !== signature\) \{/u);
  assert.doesNotMatch(form, /micro_usd|currency: "USD"/u);
  // It is offered only to those who may spend, and an attempt of unknown end is not repeated by itself.
  assert.match(form, /if \(!aiContextReady \|\| !agentSpendAllowed\) return;/u);
  assert.match(form, /if \(RESEARCH_CHARGE_UNKNOWN\.includes\(json\?\.error\)\) setAiUnknown\(true\);/u);
  assert.match(form, /if \(aiUnknown\) startResearchOver\(\); else void generateIntakeDraft\(\);/u);
  const page = read("../../app/(app)/new/brand/page.tsx");
  assert.ok(page.includes("await requireTeamUser(APP_NEW_BRAND_PATH)"));
  assert.doesNotMatch(page,/ClassicBrand|agentSpendAllowed|classicHref/u);
  assert.equal(read("../../app/signal/brands/new/page.tsx").includes("agentSpendAllowed"), false);
  // Every refusal has its words in both languages.
  const es = JSON.parse(read("../../../messages/es-MX.json")).BrandOs.form, en = JSON.parse(read("../../../messages/en-US.json")).BrandOs.form;
  assert.deepEqual(Object.keys(es.aiErrors).sort(), Object.keys(en.aiErrors).sort());
  for (const key of ["aiAdminOnly", "aiCost", "aiAboveLimit", "aiStartConfirm", "aiRegenerateConfirm", "aiSpent", "aiReplayed", "aiStartOver"]) assert.ok(es[key] && en[key], key);
});
