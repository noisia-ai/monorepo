import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

import { estimateTranscriptIntake, recoverTranscriptIntake, runTranscriptIntake, TranscriptIntakeError, type TranscriptIntakeDeps } from "./transcript-intake-service";

// The invented call about an air fryer in Mexico. No company, brand or person in it is real.
const call = readFileSync(path.resolve(import.meta.dirname, "fixtures/air-fryer-call.es.txt"), "utf8");
const scope = { actor_user_id: "actor", transcript_id: "transcript", kind: "brand_study" };
const usage = { input_tokens: 1_900, output_tokens: 700 };
const shown = { accepted_cap_micro_usd: 1_900 * 3 + 8_192 * 15 };
const answer = {
  brand: [{ field: "brand_name", text: "Freidora Uno", quote: "Freidora Uno es nuestra freidora de aire" },
    { field: "industry", text: "Líder absoluto", quote: "somos el líder absoluto del mercado" }],
  brief: [{ field: "period", options: ["last_12_months"], quote: "Los últimos doce meses" }]
};

function harness(overrides: Partial<TranscriptIntakeDeps> = {}, transcript: { status?: string; brand_id?: string | null } = {}) {
  const log: string[] = [];
  const runs = new Map<string, { status: string; result: Record<string, unknown> | null }>();
  const run = (id: string) => ({
    id, kind: "transcript_to_intake" as const, brand_id: null, engagement_id: null, transcript_id: "transcript", model: "claude-sonnet-4-6",
    estimated_input_tokens: 1_900, max_output_tokens: 8_192, cap_micro_usd: shown.accepted_cap_micro_usd, status: runs.get(id)!.status as "reserved",
    input_tokens: usage.input_tokens, output_tokens: usage.output_tokens, cost_micro_usd: 1_900 * 3 + 700 * 15, result: runs.get(id)!.result,
    error_code: null, exceeded_cap: false, web_searches: null, created_at: "2026-12-04T00:00:00.000Z", completed_at: null
  });
  const reserved: Array<Parameters<TranscriptIntakeDeps["reserveRun"]>[0]> = [];
  const deps: TranscriptIntakeDeps = {
    labels: { field: (key) => key, option: (_field, option) => option, kind: (kind) => kind },
    costLimit: 500_000,
    costCap: ({ input_tokens, max_output_tokens }) => input_tokens * 3 + max_output_tokens * 15,
    loadTranscript: async () => ({
      id: "transcript", uploaded_by_user_id: "actor", brand_id: transcript.brand_id ?? null, file_name: "call.pdf", storage_key: "k", text_storage_key: "t",
      sha256: `sha256:${"1".repeat(64)}`, size_bytes: 2048, page_count: 3, text_chars: call.length,
      status: (transcript.status ?? "text_ready") as "text_ready", created_at: ""
    }),
    readText: async () => { log.push("read"); return call; },
    countTokens: async () => { log.push("count"); return 1_900; },
    reserveRun: async (args) => {
      log.push("reserve"); reserved.push(args);
      if (runs.has(args.idempotency_key)) return { state: "replay", run: run(args.idempotency_key) };
      runs.set(args.idempotency_key, { status: "reserved", result: null });
      return { state: "reserved", run: run(args.idempotency_key) };
    },
    callTool: async () => { log.push("call"); return { input: answer, usage, stop_reason: "tool_use" }; },
    completeRun: async ({ run_id, result }) => { log.push("complete"); runs.set(run_id, { status: "completed", result }); return run(run_id); },
    failRun: async ({ run_id, error_code, charged }) => { log.push(`fail:${error_code}:${typeof charged === "string" ? charged : "usage"}`); return run(run_id); },
    ...overrides
  };
  return { deps, log, reserved };
}
const rejects = (work: Promise<unknown>, code: string) => assert.rejects(work, (error: unknown) =>
  error instanceof TranscriptIntakeError && error.code === code, code);

test("the estimate reads the text, counts its tokens and spends nothing", async () => {
  const { deps, log } = harness();
  const estimate = await estimateTranscriptIntake(scope, deps);
  assert.deepEqual(log, ["read", "count"]);
  assert.deepEqual([estimate.model, estimate.cap_micro_usd, estimate.allowed], ["claude-sonnet-4-6", shown.accepted_cap_micro_usd, true]);
});

test("a scan, a transcript still being read, or one too long is never sent", async () => {
  await rejects(estimateTranscriptIntake(scope, harness({}, { status: "no_text" }).deps), "transcript_no_text");
  await rejects(runTranscriptIntake({ ...scope, ...shown, idempotency_key: "key-00001" }, harness({}, { status: "uploaded" }).deps), "transcript_not_ready");
  const long = harness({ readText: async () => "palabra ".repeat(60_000) });
  await rejects(runTranscriptIntake({ ...scope, ...shown, idempotency_key: "key-00001" }, long.deps), "transcript_too_long");
  assert.equal(long.log.includes("count") || long.log.includes("reserve") || long.log.includes("call"), false);
  await rejects(estimateTranscriptIntake({ ...scope, kind: "survey" }, harness().deps), "engagement_kind_invalid");
  await rejects(estimateTranscriptIntake(scope, harness({ readText: async () => "  \n " }).deps), "transcript_no_text");
});

test("the call is reserved before it is made, settled before it is returned, and checked against the call", async () => {
  const { deps, log, reserved } = harness();
  const result = await runTranscriptIntake({ ...scope, ...shown, idempotency_key: "key-00001" }, deps);
  assert.deepEqual(log, ["read", "count", "reserve", "call", "complete"]);
  assert.deepEqual([reserved[0]!.transcript_id, reserved[0]!.brand_id, reserved[0]!.limit_micro_usd, reserved[0]!.model],
    ["transcript", null, shown.accepted_cap_micro_usd, "claude-sonnet-4-6"]);
  assert.deepEqual([result.replayed, result.kind, result.transcript_id], [false, "brand_study", "transcript"]);
  // What was said on the call is backed; what nobody said is kept and shown as not backed.
  assert.deepEqual(result.proposal.brand.map((item) => [item.field, item.verified]), [["brand_name", true], ["industry", false]]);
  assert.deepEqual(result.proposal.brief.map((item) => [item.field, item.verified]), [["period", true]]);
  // The same key again returns what was stored and the provider is not called.
  log.length = 0;
  const again = await runTranscriptIntake({ ...scope, ...shown, idempotency_key: "key-00001" }, deps);
  assert.deepEqual([log, again.replayed], [["read", "count", "reserve"], true]);
});

test("nothing is paid beyond what was shown, and a lost call is counted at its cap", async () => {
  const dearer = harness({ countTokens: async () => 9_000 });
  await rejects(runTranscriptIntake({ ...scope, ...shown, idempotency_key: "key-00001" }, dearer.deps), "agent_estimate_stale");
  assert.equal(dearer.log.includes("reserve"), false);
  await rejects(runTranscriptIntake({ ...scope, accepted_cap_micro_usd: 0, idempotency_key: "key-00001" }, harness().deps), "agent_estimate_required");
  const lost = harness({ callTool: async () => { throw Object.assign(new Error("x"), { code: "anthropic_timeout", charged: "unknown" }); } });
  await rejects(runTranscriptIntake({ ...scope, ...shown, idempotency_key: "key-00001" }, lost.deps), "agent_outcome_unknown");
  assert.deepEqual(lost.log, ["read", "count", "reserve", "fail:anthropic_timeout:unknown"]);
});

test("a reloaded form gets back the call it had and the reading that was already paid for, without asking or spending", async () => {
  const { deps, log } = harness();
  const paid = await runTranscriptIntake({ ...scope, ...shown, idempotency_key: "reload-key-1" }, deps);
  const before = log.length;
  const asked: Array<{ actor_user_id: string; brief_kind: string; transcript_id: string }> = [];
  const recovery = (run: Awaited<ReturnType<TranscriptIntakeDeps["completeRun"]>> | null, overrides: Partial<Pick<TranscriptIntakeDeps, "loadTranscript">> = {}) => ({
    loadTranscript: deps.loadTranscript, ...overrides,
    loadLatestReading: async (args: { actor_user_id: string; brief_kind: string; transcript_id: string }) => { asked.push(args); return run; }
  });
  const stored = await deps.completeRun({ actor_user_id: "actor", run_id: "reload-key-1", usage, result: { kind: "brand_study", proposal: paid.proposal } });
  const back = await recoverTranscriptIntake(scope, recovery(stored));
  assert.deepEqual(asked[0], { actor_user_id: "actor", transcript_id: "transcript", brief_kind: "brand_study" });
  assert.deepEqual([back.transcript.id, back.transcript.status, back.transcript.text_chars], ["transcript", "text_ready", call.length]);
  // The reading comes back as it was stored, marked as already paid, and where the call is kept is never told.
  assert.deepEqual([back.reading?.run_id, back.reading?.replayed, back.reading?.proposal], ["reload-key-1", true, paid.proposal]);
  assert.equal("storage_key" in back.transcript || "text_storage_key" in back.transcript, false);
  // Nothing was counted, reserved or called to do it.
  assert.deepEqual(log.slice(before), ["complete"]);

  // A call that was uploaded and never read comes back without a reading.
  assert.equal((await recoverTranscriptIntake(scope, recovery(null))).reading, null);
  // A kind of brief that does not exist, and a call that already belongs to a brand, are refused.
  await assert.rejects(recoverTranscriptIntake({ ...scope, kind: "survey" }, recovery(stored)),
    (error: unknown) => error instanceof TranscriptIntakeError && error.code === "engagement_kind_invalid" && error.status === 422);
  const linked = harness({}, { brand_id: "brand" });
  await assert.rejects(recoverTranscriptIntake(scope, recovery(stored, { loadTranscript: linked.deps.loadTranscript })),
    (error: unknown) => error instanceof TranscriptIntakeError && error.code === "transcript_already_linked" && error.status === 409);
});
