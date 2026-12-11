/** The two per-mention filters as a page was read with them: country codes (the empty string is «no country») and labels. */
export type SignalMentionAttributeFilters = { countries?: string[]; category_focus?: string[] };
/** What the relevance control offers. `default` leaves out what is in passing or in another sense; `all` leaves out nothing. */
export const SIGNAL_FOCUS_CHOICES_V1 = ["default", "all", "about", "passing", "other_sense", "undetermined"] as const;

/** The country a page was read for, as its control and its address say it: a code, `none` for «no country», or nothing. */
export function signalCountryChoiceV1(filters: SignalMentionAttributeFilters | undefined): string {
  const first = filters?.countries?.[0];
  return first === undefined ? "" : first === "" ? "none" : first;
}
/**
 * The relevance a page was read for: `default` when it kept what is about the category and what has no label yet, a
 * label when it kept only that one, and `all` when nothing was left out.
 */
export function signalFocusChoiceV1(filters: SignalMentionAttributeFilters | undefined): string {
  const labels = filters?.category_focus;
  if (!labels?.length) return "all";
  if (labels.length === 2 && labels.includes("about") && labels.includes("undetermined")) return "default";
  return labels.length === 1 ? labels[0]! : "all";
}
/**
 * Writes into an address the two filters a page was read with, or the ones a person just chose, so every other reading
 * of the same page (a topic's detail, its evidence, a refresh, the next module) asks for the same mentions.
 */
export function setSignalMentionAttributeParamsV1(params: URLSearchParams, filters: SignalMentionAttributeFilters | undefined,
  choice: { country?: string; focus?: string } = {}): URLSearchParams {
  const country = choice.country ?? signalCountryChoiceV1(filters), focus = choice.focus ?? signalFocusChoiceV1(filters);
  if (country) params.set("country", country); else params.delete("country");
  if (focus && focus !== "default") params.set("focus", focus); else params.delete("focus");
  return params;
}
/**
 * The countries the filter offers: the ones the map places mentions in, in the order they came, with «no country»
 * last, and always the one already chosen, so a choice never disappears from its own control.
 */
export function signalMentionCountryChoicesV1(available: readonly string[], chosen: string): string[] {
  const codes = available.filter(value => value !== ""), none = available.includes("") || chosen === "none";
  return [...new Set([...codes, ...(chosen && chosen !== "none" ? [chosen] : [])]), ...(none ? ["none"] : [])];
}
