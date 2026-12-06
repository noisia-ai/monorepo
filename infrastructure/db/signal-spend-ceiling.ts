/**
 * The ceiling a paid step runs under when nobody typed one.
 *
 * The person is shown what the step is estimated to cost and starts it. The
 * server sets this ceiling on its own, as a guard against a runaway: twice the
 * estimate, because estimates run high. A step that reaches its ceiling stops
 * where it is, keeps what it paid for, and goes on with one click under a new
 * ceiling. There is no ceiling to type and no least amount to ask for.
 */
export const SIGNAL_SPEND_CEILING_MAX_MICRO_USD_V1 = 200_000_000;
/** The least a ceiling can be: below this a step could not pay for its first request. */
export const SIGNAL_SPEND_CEILING_MIN_MICRO_USD_V1 = 100_000;
/** A study has no estimate before it runs: its ceiling is about three times what one has cost. */
export const SIGNAL_STUDY_CEILING_MICRO_USD_V1 = 6_000_000;
/** A cycle of topics has no estimate either: one has cost a third of this. */
export const SIGNAL_LISTENING_CYCLE_CEILING_MICRO_USD_V1 = 10_000_000;

export function signalAutomaticCeilingMicroUsdV1(estimated_micro_usd: number): number {
  const estimate = Number.isFinite(estimated_micro_usd) && estimated_micro_usd > 0 ? estimated_micro_usd : 0;
  return Math.min(SIGNAL_SPEND_CEILING_MAX_MICRO_USD_V1, Math.max(SIGNAL_SPEND_CEILING_MIN_MICRO_USD_V1, Math.ceil(estimate * 2)));
}

/** A ceiling somebody did send: any whole amount up to the most a step may spend. */
export function isSignalSpendCeilingV1(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 && value <= SIGNAL_SPEND_CEILING_MAX_MICRO_USD_V1;
}
