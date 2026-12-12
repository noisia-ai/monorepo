import { appSessionAudience } from "@/lib/navigation/app-navigation";

/**
 * Whether the reader is Noisia's team. The per-mention signal of motivators and barriers is the team's until it is
 * validated: for anyone else it does not leave the server, in a page's answer or in the examples of consumers.
 */
export function readsConsumerSignalV1(user: { primaryRole: string; userType: string }): boolean {
  return appSessionAudience(user) === "team";
}
/** A page's overview as its reader may have it: without the consumers' signal box for anyone who is not the team. */
export function overviewForReaderV1<T extends object | null>(overview: T, team: boolean): T {
  if (team || !overview || !("consumer_indicators" in overview)) return overview;
  const rest = { ...overview } as T & { consumer_indicators?: unknown };
  delete rest.consumer_indicators;
  return rest;
}
/**
 * The Monitoring page's answer as its reader may have it. The page shows the conversation that was collected. Its
 * answer is the same object the Topics page reads, and that one also counts what was processed: how many mentions were
 * classified, put in a topic, left out or still pending, and how many are in each group of the map. The Monitoring page
 * shows none of those, and for anyone who is not the team they do not leave the server with it either: a figure of
 * what was analysed is not a figure of the conversation, whether or not a screen draws it.
 *
 * The answer keeps its shape, as an answer for a brand that was never classified has it: the counts are there and
 * empty. What is counted over the collected conversation stays: the mentions, the days, the segments, the page's own
 * aggregates and the names of the topics.
 */
export function monitoringOverviewForReaderV1<T extends object | null>(overview: T, team: boolean): T {
  const base = overviewForReaderV1(overview, team);
  if (team || !base) return base;
  const rest = { ...base } as Record<string, unknown>;
  if (rest.coverage && typeof rest.coverage === "object") {
    // What the counts told a screen about the kind of map travels in words: a page that drew its narratives, or named
    // its groups, because a count was there goes on drawing them.
    const noise = (rest.coverage as { noise?: unknown }).noise;
    rest.reader_cut = { membership: Boolean(rest.membership_population), consolidated: noise !== null && noise !== undefined };
    rest.coverage = Object.fromEntries(Object.keys(rest.coverage).map(key => [key, null]));
  }
  delete rest.membership_population;
  if ("interpretation_coverage" in rest) rest.interpretation_coverage = null;
  if (Array.isArray(rest.series)) {
    rest.series = rest.series.map(point => point && typeof point === "object" && "assigned_unique" in point ? { ...point, assigned_unique: null } : point);
  }
  return rest as T;
}
/** The same for a page's bundle, whose overview carries the box. */
export function bundleForReaderV1<T extends { overview: object | null } | null>(bundle: T, team: boolean): T {
  return bundle ? { ...bundle, overview: overviewForReaderV1(bundle.overview, team) } : bundle;
}
/** The bundle of the Monitoring page: its overview is the page's answer. */
export function monitoringBundleForReaderV1<T extends { overview: object | null } | null>(bundle: T, team: boolean): T {
  return bundle ? { ...bundle, overview: monitoringOverviewForReaderV1(bundle.overview, team) } : bundle;
}
