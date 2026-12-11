/**
 * Why a listening pass or a map review stopped, in the few words the screen has. The workers store a code; the person
 * who operates needs to know whether to wait for the provider, to try again, or to go on with what is left.
 */
export type SignalListeningStopReasonV1 = "provider_balance" | "provider_access" | "provider_error" | "database" | "statement_timeout" | "round_run" | "system";

const DATABASE = /(^|_)(database|db|connection|connections|pool)(_|$)/u;

/** A code the screen has no words for, or none at all, is said as what it is: an error of the system. */
export function signalListeningStopReasonV1(error_code: string | null | undefined): SignalListeningStopReasonV1 {
  const code = error_code ?? "";
  if (/(^|_)http_402$/u.test(code)) return "provider_balance";
  if (/(^|_)http_40[13]$/u.test(code) || code === "jev_configuration_invalid") return "provider_access";
  // The provider did not attend the request: too many at once, overloaded, down, or never reached. Trying later helps.
  // A request it refused as malformed (any other 4xx) is ours to fix, and is said as an error of the system.
  if (/(^|_)http_(429|5\d\d)$/u.test(code) || code.endsWith("_unreachable")) return "provider_error";
  // The review of the map stops when the listening pass of one of its rounds does not finish.
  if (code.startsWith("listening_round_run_")) return "round_run";
  if (DATABASE.test(code)) return "database";
  // A statement that ran out of time may run out again: the words do not promise that trying again helps.
  if (/(^|_)statement_timeout$/u.test(code)) return "statement_timeout";
  return "system";
}

/**
 * What the button of the listening says. A pass that stopped for lack of balance goes on with what is pending once the
 * provider is paid; one that failed is tried again. Both ask only what is not answered, and both say what it costs.
 */
export function listeningRunButtonKeyV1(args: { active: boolean; resend: boolean; status: string | null; error_code: string | null; pending: number }):
  "running" | "retry" | "continue" | "retryPending" | "update" {
  if (args.active) return "running";
  if (args.resend) return "retry";
  if (args.pending > 0 && args.status === "cap_reached") return "continue";
  if (args.pending > 0 && args.status === "failed") return signalListeningStopReasonV1(args.error_code) === "provider_balance" ? "continue" : "retryPending";
  return "update";
}

/**
 * What the screen says of the last pass. A failed one is said by its cause. One paused at its ceiling says how much is
 * left only when that has been worked out: what is pending is no longer computed by opening the screen.
 */
export function listeningRunStatusKeyV1(args: { status: string; error_code: string | null; estimated: boolean }): string {
  if (args.status === "failed") return `run.stopped.${signalListeningStopReasonV1(args.error_code)}`;
  if (args.status === "cap_reached" && !args.estimated) return "run.cap_reached_unestimated";
  return `run.${args.status}`;
}

/** What the button of the map review says: a review that failed is tried again; one that never ran, or ended, starts. */
export function listeningCycleButtonKeyV1(args: { active: boolean; resend: boolean; state: string | null }): "running" | "retry" | "startAgain" | "start" {
  if (args.active) return "running";
  if (args.resend || args.state === "failed") return "retry";
  return args.state ? "startAgain" : "start";
}
