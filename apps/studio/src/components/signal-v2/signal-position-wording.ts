/**
 * How the two sides of a brand are named on the screens. A brand of consumers has motivators and barriers. A brand
 * whose subject is a matter of position has people for it and against it, and may be named so.
 *
 * Whether it is named so is a product decision that has not been made. Until it is, every brand reads the words of a
 * brand of consumers. Turning the other words on is this one line: the messages are already there, in both languages.
 */
export const SIGNAL_POSITION_WORDING_ON = false;

type Named = "title" | "trigger" | "barrier" | "triggerExamples" | "barrierExamples";
/** The message of a side, of its list of examples or of the card's title: the one of position only for a brand of position, and only when it is on. */
export function signalConsumerMessageKeyV1<K extends Named>(key: K, of_position: boolean, on: boolean = SIGNAL_POSITION_WORDING_ON): `consumers.${K}` | `consumers.position.${K}` {
  return on && of_position ? `consumers.position.${key}` : `consumers.${key}`;
}
/** A brand of position is the one whose counts tell apart the mentions that are for and against at once. */
export function signalIndicatorsOfPositionV1(indicators: { mixed?: number } | null | undefined): boolean {
  return indicators?.mixed !== undefined;
}
