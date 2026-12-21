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

export function providerBlock(code:string|null|undefined){
  const reason=signalListeningStopReasonV1(code);
  return reason==="provider_balance"||reason==="provider_access"?reason:null;
}

/** Why a study stopped. It has the causes of a listening pass, since its questions are asked by one, and two of its own. */
export type SignalStudyStopReasonV1 = Exclude<SignalListeningStopReasonV1, "round_run"> | "run" | "market_mismatch";

/**
 * A study stores `study_run_<what happened to its pass>`. When the pass says why it stopped the study says the same;
 * when it only says that it failed, the study says that one of its passes did not finish, which is what is known.
 */
export function signalStudyStopReasonV1(error_code: string | null | undefined): SignalStudyStopReasonV1 {
  const code = error_code ?? "";
  // The study stopped itself before paying: the posts the provider places are mostly outside the brand's countries.
  if (code === "study_market_mismatch") return "market_mismatch";
  const reason = signalListeningStopReasonV1(code);
  if (reason !== "system" && reason !== "round_run") return reason;
  return code.startsWith("study_run_") ? "run" : "system";
}

/**
 * What the button of the listening says. A pass that stopped for lack of balance goes on with what is pending once the
 * provider is paid; one that failed is tried again. Both ask only what is not answered, and both say what it costs.
 */
export function listeningRunButtonKeyV1(args: { active: boolean; resend: boolean; status: string | null; error_code: string | null; pending: number;
  /** The click was sent and has not been answered yet: the button says so instead of only going grey. */
  sending?: boolean }): "asking" | "running" | "retry" | "continue" | "retryPending" | "update" {
  if (args.sending) return "asking";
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
