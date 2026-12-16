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

/**
 * The same choices in two groups: the brand's own markets first, in the brand's order, and every other country after
 * them. Only a market the map places mentions in is offered, and «no country» stays last. With no market among the
 * choices there is one group, as before.
 */
export function signalMentionCountryGroupsV1(available: readonly string[], chosen: string, brand: readonly string[]): { brand: string[]; rest: string[] } {
  const choices = signalMentionCountryChoicesV1(available, chosen), offered = new Set(choices);
  const first = brand.filter(code => offered.has(code)), own = new Set(first);
  return { brand: first, rest: choices.filter(code => !own.has(code)) };
}

/**
 * What the two controls show while the page reads what a choice asked for. The page hands back the filters it was read
 * with, so until the new reading arrives the control would go back to the old choice and look as if nothing happened:
 * a reading of a large brand takes about a minute. The choice just made is kept on the control, and said to be applying.
 */
export function signalAttributeFilterShownV1(args: { reading: boolean; picked: { country?: string; focus?: string } | null; country: string; focus: string }):
  { applying: boolean; country: string; focus: string } {
  const applying = args.reading && args.picked !== null;
  return { applying, country: applying ? args.picked?.country ?? args.country : args.country, focus: applying ? args.picked?.focus ?? args.focus : args.focus };
}

/**
 * Which line goes under the two filters. A brand whose relevance was never calculated says so; one whose labels are
 * being brought up to date says that; otherwise the line says what the chosen relevance leaves out. «Undetermined»
 * has a line of its own: it shows the mentions that name the category and were not judged yet, not every unjudged one.
 */
export function signalFocusNoteKeyV1(options: { category_focus_asked: boolean; current: boolean }, focus: string): "focusNotAsked" | "behind" | "focusUndeterminedHelp" | "focusDefaultHelp" {
  if (!options.category_focus_asked) return "focusNotAsked";
  if (!options.current) return "behind";
  return focus === "undetermined" ? "focusUndeterminedHelp" : "focusDefaultHelp";
}

/** Reuse the applied selection, including the civil-day bounds, while another request is in flight. */
export function listeningCut(count: number, range: {start: string; end: string}, filters?: SignalMentionAttributeFilters & {
  conversation_segment?: string; audience?: { networks: string[]; language: string; author: string }
}) {
  const params = new URLSearchParams({start:range.start, end:range.end, conversation_segment: filters?.conversation_segment ?? "conversation"});
  if (filters) setSignalMentionAttributeParamsV1(params, filters);
  for (const network of filters?.audience?.networks ?? []) params.append("network", network);
  if (filters?.audience?.language) params.set("language", filters.audience.language);
  if (filters?.audience?.author) params.set("author", filters.audience.author);
  return {count, start:range.start, end:range.end, query:params.toString(), audience:filters?.audience};
}
