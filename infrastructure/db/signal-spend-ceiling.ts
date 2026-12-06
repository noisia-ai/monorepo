/**
 * The ceiling a paid step runs under when nobody typed one.
 *
 * The person is shown what the step is estimated to cost and starts it. The
 * server sets this ceiling on its own, as a guard against a runaway and nothing
 * else: three times the estimate, so that a step whose estimate fell short still
 * finishes without anybody coming back. A step that reaches its ceiling stops
 * where it is, keeps what it paid for, and goes on with one click under a new
 * ceiling. There is no ceiling to type and no least amount to ask for.
 */
export const SIGNAL_SPEND_CEILING_MAX_MICRO_USD_V1 = 200_000_000;
/** The least a ceiling can be: below this a step could not pay for its first request. */
export const SIGNAL_SPEND_CEILING_MIN_MICRO_USD_V1 = 100_000;
/** How many times its estimate a step may cost before it is paused. Estimates have run from a fifth over to half under. */
export const SIGNAL_SPEND_CEILING_TIMES_V1 = 3;
/** A study has no estimate before it runs: its ceiling is about ten times what one has cost, with room for a corpus several times larger. */
export const SIGNAL_STUDY_CEILING_MICRO_USD_V1 = 20_000_000;
/** A cycle of topics has no estimate either: one has cost a fifth of this. */
export const SIGNAL_LISTENING_CYCLE_CEILING_MICRO_USD_V1 = 15_000_000;
/** The ceiling of a step that should have an estimate and has none: a fixed amount with room, never the least. */
export const SIGNAL_UNESTIMATED_CEILING_MICRO_USD_V1 = 20_000_000;

export function signalAutomaticCeilingMicroUsdV1(estimated_micro_usd: number): number {
  const estimate = Number.isFinite(estimated_micro_usd) && estimated_micro_usd > 0 ? estimated_micro_usd : 0;
  return Math.min(SIGNAL_SPEND_CEILING_MAX_MICRO_USD_V1, Math.max(SIGNAL_SPEND_CEILING_MIN_MICRO_USD_V1, Math.ceil(estimate * SIGNAL_SPEND_CEILING_TIMES_V1)));
}

/**
 * The new ceiling of a step that reached its own and goes on: what it has spent, plus the larger of three times what is
 * estimated to be left and the whole ceiling it started with. When what it spent already passed its estimate nothing is
 * "left" by the estimate, and going on with a sliver would only pause it again.
 */
export function signalContinuedCeilingMicroUsdV1(args: { spent_micro_usd: number; estimated_micro_usd: number; remaining_micro_usd: number }): number {
  const whole = signalAutomaticCeilingMicroUsdV1(args.estimated_micro_usd);
  return Math.min(SIGNAL_SPEND_CEILING_MAX_MICRO_USD_V1,
    Math.max(0, Math.ceil(args.spent_micro_usd)) + Math.max(whole, signalAutomaticCeilingMicroUsdV1(args.remaining_micro_usd)));
}

/** A ceiling somebody did send: any whole amount up to the most a step may spend. */
export function isSignalSpendCeilingV1(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 && value <= SIGNAL_SPEND_CEILING_MAX_MICRO_USD_V1;
}
