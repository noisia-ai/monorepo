import type { BrandIntakeAgentReservationV1, BrandIntakeAgentRunV1, BrandIntakeAgentUsageV1 } from "@noisia/db";

/**
 * The one way the intake agent spends money: reserve a receipt, make the
 * call, settle the receipt, and only then hand anything back. Every agent of
 * the intake goes through here, so the rules about what a failed call cost
 * are written once.
 */
export async function makePaidAgentCall<Request>(args: {
  call(request: Request): Promise<{ input: unknown; stop_reason: string | null; usage: BrandIntakeAgentUsageV1 }>;
  complete(run_id: string, usage: BrandIntakeAgentUsageV1, result: Record<string, unknown>): Promise<BrandIntakeAgentRunV1>;
  fail(run_id: string, error_code: string, charged: BrandIntakeAgentUsageV1 | "none" | "unknown"): Promise<unknown>;
  /** Raises the caller's own kind of error. */
  refuse(code: string, status?: number): never;
  request: Request;
  reserve(): Promise<BrandIntakeAgentReservationV1>;
  /** Turns the model's answer into what is stored. It must not throw for a well-formed answer. */
  result(input: unknown): Record<string, unknown>;
}): Promise<{ replayed: boolean; run: BrandIntakeAgentRunV1 }> {
  const reservation = await args.reserve();
  if (reservation.state === "replay") return { run: reservation.run, replayed: true };
  if (reservation.state === "in_progress") args.refuse("agent_run_in_progress");
  if (reservation.state === "failed") args.refuse("agent_run_failed");
  // The same key again after a call nobody knows the end of: it was counted at its cap, and it is not made again.
  if (reservation.state === "unknown") args.refuse("agent_outcome_unknown");

  const run_id = reservation.run.id;
  let answer: Awaited<ReturnType<typeof args.call>>;
  try {
    answer = await args.call(args.request);
  } catch (error) {
    // Unless the provider helper says otherwise, a call that threw may have been served: it is not free.
    const charged = (error as { charged?: BrandIntakeAgentUsageV1 | "none" | "unknown" }).charged ?? "unknown";
    const code = (error as { code?: string }).code;
    await args.fail(run_id, typeof code === "string" ? code : "agent_call_failed", charged);
    return args.refuse(charged === "unknown" ? "agent_outcome_unknown" : "agent_call_failed", 502);
  }
  if (answer.input === null || answer.input === undefined) {
    // It answered and was charged, but not with something usable: the charge is kept, the answer is not.
    await args.fail(run_id, "agent_answer_invalid", answer.usage);
    return args.refuse("agent_answer_invalid", 502);
  }
  try {
    return { run: await args.complete(run_id, answer.usage, args.result(answer.input)), replayed: false };
  } catch {
    // The call was made and paid for, and the answer could not be stored. Its real cost is recorded
    // if that is still possible; if not, the receipt stays open and is closed at its cap.
    await args.fail(run_id, "agent_settle_failed", answer.usage).catch(() => undefined);
    return args.refuse("agent_settle_failed", 500);
  }
}
