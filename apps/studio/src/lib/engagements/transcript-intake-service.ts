import type { BrandCallTranscriptV1, BrandIntakeAgentReservationV1, BrandIntakeAgentRunV1, BrandIntakeAgentUsageV1 } from "@noisia/db";

import { currentBriefTemplate } from "@/lib/engagements/brief";
import type { BriefLabels } from "@/lib/engagements/brief-to-brand-os";
import { makePaidAgentCall } from "@/lib/engagements/paid-agent-call";
import {
  TRANSCRIPT_MAX_CHARS, TRANSCRIPT_TO_INTAKE_MAX_OUTPUT_TOKENS, TRANSCRIPT_TO_INTAKE_MODEL, type IntakeProposal, type TranscriptToIntakeRequest,
  normalizeTranscript, parseIntakeProposal, transcriptToIntakeRequest, transcriptToIntakeRequestDigest
} from "@/lib/engagements/transcript-to-intake";

/**
 * The agent that reads the transcript of a call and proposes the brand and
 * its brief. Two steps, each its own request from the screen: `estimate`
 * counts the tokens (free) and says the most the call can cost; `run` makes
 * the one paid call through the shared receipt and returns what was stored.
 * Nothing is created from the proposal here: the person accepts it in the
 * form that creates the brand.
 */

export class TranscriptIntakeError extends Error {
  constructor(readonly code: string, readonly status = 409) {
    super(code);
    this.name = "TranscriptIntakeError";
  }
}
const fail = (code: string, status = 409): never => { throw new TranscriptIntakeError(code, status); };

type Scope = { actor_user_id: string; kind: string; transcript_id: string };

export type TranscriptIntakeDeps = {
  callTool(request: TranscriptToIntakeRequest): Promise<{ input: unknown; stop_reason: string | null; usage: BrandIntakeAgentUsageV1 }>;
  completeRun(args: { actor_user_id: string; result: Record<string, unknown>; run_id: string; usage: BrandIntakeAgentUsageV1 }): Promise<BrandIntakeAgentRunV1>;
  costCap(estimate: { input_tokens: number; max_output_tokens: number }): number;
  costLimit: number;
  countTokens(request: TranscriptToIntakeRequest): Promise<number>;
  failRun(args: { actor_user_id: string; charged: BrandIntakeAgentUsageV1 | "none" | "unknown"; error_code: string; run_id: string }): Promise<BrandIntakeAgentRunV1>;
  labels: BriefLabels & { kind(kind: string): string };
  loadTranscript(args: { actor_user_id: string; transcript_id: string }): Promise<BrandCallTranscriptV1>;
  /** The extracted text of the transcript, from private storage. */
  readText(transcript: BrandCallTranscriptV1): Promise<string>;
  reserveRun(args: {
    actor_user_id: string; brand_id: string | null; estimated_input_tokens: number; idempotency_key: string; limit_micro_usd: number;
    max_output_tokens: number; model: string; request_digest: string; transcript_id: string;
  }): Promise<BrandIntakeAgentReservationV1>;
};

async function prepare(scope: Scope, deps: TranscriptIntakeDeps) {
  const template = currentBriefTemplate(scope.kind);
  if (!template) return fail("engagement_kind_invalid", 422);
  const transcript = await deps.loadTranscript(scope);
  // A scan has no text to read. Nothing is sent and nothing is spent.
  if (transcript.status === "no_text") fail("transcript_no_text", 422);
  if (transcript.status !== "text_ready") fail("transcript_not_ready");
  const text = normalizeTranscript(await deps.readText(transcript));
  if (!text) fail("transcript_no_text", 422);
  // A longer one is not cut to fit: half a call would be proposed as if it were all of it.
  if (text.length > TRANSCRIPT_MAX_CHARS) fail("transcript_too_long", 422);
  const request = transcriptToIntakeRequest({ kindTitle: deps.labels.kind(scope.kind), labels: deps.labels, template, transcript: text });
  return { request, digest: transcriptToIntakeRequestDigest(request), template, text, transcript };
}

export type TranscriptIntakeEstimate = {
  allowed: boolean; cap_micro_usd: number; input_tokens: number; limit_micro_usd: number; max_output_tokens: number; model: string;
};

/** What the call would cost at most. Nothing is spent and nothing is written. */
export async function estimateTranscriptIntake(scope: Scope, deps: TranscriptIntakeDeps): Promise<TranscriptIntakeEstimate> {
  const prepared = await prepare(scope, deps);
  const input_tokens = await deps.countTokens(prepared.request);
  const cap_micro_usd = deps.costCap({ input_tokens, max_output_tokens: TRANSCRIPT_TO_INTAKE_MAX_OUTPUT_TOKENS });
  return {
    model: TRANSCRIPT_TO_INTAKE_MODEL, input_tokens, max_output_tokens: TRANSCRIPT_TO_INTAKE_MAX_OUTPUT_TOKENS,
    cap_micro_usd, limit_micro_usd: deps.costLimit, allowed: cap_micro_usd <= deps.costLimit
  };
}

export type TranscriptIntakeResult = {
  cost_micro_usd: number; input_tokens: number; kind: string; output_tokens: number; proposal: IntakeProposal; replayed: boolean;
  run_id: string; transcript_id: string;
};

function stored(run: BrandIntakeAgentRunV1, replayed: boolean): TranscriptIntakeResult {
  const result = run.result as { kind?: string; proposal?: IntakeProposal } | null;
  if (run.status !== "completed" || !result?.proposal || !run.transcript_id) return fail("agent_run_not_completed");
  return {
    run_id: run.id, transcript_id: run.transcript_id, replayed, kind: result.kind ?? "", proposal: result.proposal,
    cost_micro_usd: run.cost_micro_usd ?? 0, input_tokens: run.input_tokens ?? 0, output_tokens: run.output_tokens ?? 0
  };
}

export type TranscriptIntakeRecovery = {
  reading: TranscriptIntakeResult | null;
  transcript: { file_name: string; id: string; page_count: number | null; size_bytes: number; status: BrandCallTranscriptV1["status"]; text_chars: number | null };
};

/**
 * What a reloaded screen needs to go on where it was: the call it had
 * uploaded and, if the agent already read it for this kind of brief, that
 * reading. Nothing is counted, asked or spent. A call that already belongs to
 * a brand is not offered to the form that creates another one.
 */
export async function recoverTranscriptIntake(
  scope: Scope,
  deps: Pick<TranscriptIntakeDeps, "loadTranscript"> & {
    loadLatestReading(args: { actor_user_id: string; brief_kind: string; transcript_id: string }): Promise<BrandIntakeAgentRunV1 | null>;
  }
): Promise<TranscriptIntakeRecovery> {
  if (!currentBriefTemplate(scope.kind)) return fail("engagement_kind_invalid", 422);
  const transcript = await deps.loadTranscript(scope);
  if (transcript.brand_id) return fail("transcript_already_linked");
  const run = await deps.loadLatestReading({ actor_user_id: scope.actor_user_id, transcript_id: transcript.id, brief_kind: scope.kind });
  return {
    transcript: {
      id: transcript.id, file_name: transcript.file_name, status: transcript.status, size_bytes: transcript.size_bytes,
      page_count: transcript.page_count, text_chars: transcript.text_chars
    },
    reading: run ? stored(run, true) : null
  };
}

/** Makes the one paid call, at most at the cost the person was shown. */
export async function runTranscriptIntake(
  scope: Scope & { accepted_cap_micro_usd: number; idempotency_key: string }, deps: TranscriptIntakeDeps
): Promise<TranscriptIntakeResult> {
  if (!Number.isInteger(scope.accepted_cap_micro_usd) || scope.accepted_cap_micro_usd < 1) fail("agent_estimate_required", 422);
  const prepared = await prepare(scope, deps);
  const input_tokens = await deps.countTokens(prepared.request);
  if (deps.costCap({ input_tokens, max_output_tokens: TRANSCRIPT_TO_INTAKE_MAX_OUTPUT_TOKENS }) > scope.accepted_cap_micro_usd) fail("agent_estimate_stale");
  const { run, replayed } = await makePaidAgentCall({
    request: prepared.request,
    refuse: fail,
    reserve: () => deps.reserveRun({
      actor_user_id: scope.actor_user_id, brand_id: prepared.transcript.brand_id, transcript_id: prepared.transcript.id,
      idempotency_key: scope.idempotency_key, request_digest: prepared.digest, model: TRANSCRIPT_TO_INTAKE_MODEL,
      estimated_input_tokens: input_tokens, max_output_tokens: TRANSCRIPT_TO_INTAKE_MAX_OUTPUT_TOKENS, limit_micro_usd: scope.accepted_cap_micro_usd
    }),
    call: (request) => deps.callTool(request),
    result: (input) => ({ kind: scope.kind, proposal: parseIntakeProposal(input, { template: prepared.template, transcript: prepared.text }) }),
    complete: (run_id, usage, result) => deps.completeRun({ actor_user_id: scope.actor_user_id, run_id, usage, result }),
    fail: (run_id, error_code, charged) => deps.failRun({ actor_user_id: scope.actor_user_id, run_id, error_code, charged })
  });
  return stored(run, replayed);
}
