/**
 * How the two sides of a brand are named on the screens. A brand of consumers has motivators and barriers. A brand
 * whose subject is a matter of position has people for it and against it, and may be named so.
 *
 * That it is named so was decided by the product (12 Dec 2026): a brand of position reads «for» and «against», and a
 * brand of consumers keeps its motivators and barriers. It is this one line; turned off, every brand reads the words
 * of a brand of consumers again.
 */
export const SIGNAL_POSITION_WORDING_ON = true;

type Named = "title" | "trigger" | "barrier" | "triggerExamples" | "barrierExamples";
/** The message of a side, of its list of examples or of the card's title: the one of position only for a brand of position, and only when it is on. */
export function signalConsumerMessageKeyV1<K extends Named>(key: K, of_position: boolean, on: boolean = SIGNAL_POSITION_WORDING_ON): `consumers.${K}` | `consumers.position.${K}` {
  return on && of_position ? `consumers.position.${key}` : `consumers.${key}`;
}
/** A brand of position is the one whose counts tell apart the mentions that are for and against at once. */
export function signalIndicatorsOfPositionV1(indicators: { mixed?: number } | null | undefined): boolean {
  return indicators?.mixed !== undefined;
}
