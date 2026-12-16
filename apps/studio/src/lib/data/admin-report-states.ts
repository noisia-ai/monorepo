// The registry, the current release and a strategic run have distinct lifecycles.
// The workspace reader combines tb_analyses and signal_strategic_run_controls.
export const registryStates = ["active", "paused", "archived", "draft", "not_available"] as const;
export const releaseStates = ["draft", "needs_review", "published", "rejected"] as const;
export const runStates = [
  "queued", "pending", "running", "cancel_requested", "cancelled", "needs_review",
  "approved_by_im", "approved_by_kam", "aborted_preflight", "done", "completed",
  "failed", "dead_letter", "published", "not_available",
] as const;

export type RegistryState = (typeof registryStates)[number];
export type RunState = (typeof runStates)[number];
export type ReleaseState = (typeof releaseStates)[number];
export type ReportSummaryState = Extract<RunState, "needs_review" | "running" | "published" | "not_available">;

export function knownReportState<T extends string>(states: readonly T[], raw: string): T | "not_available" {
  return states.find(state => state === raw) ?? "not_available";
}

export function canOpenStudyReview(state: RunState | null) {
  return state === "needs_review" || state === "approved_by_im" || state === "approved_by_kam";
}
