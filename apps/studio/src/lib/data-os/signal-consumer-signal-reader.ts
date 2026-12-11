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
/** The same for a page's bundle, whose overview carries the box. */
export function bundleForReaderV1<T extends { overview: object | null } | null>(bundle: T, team: boolean): T {
  return bundle ? { ...bundle, overview: overviewForReaderV1(bundle.overview, team) } : bundle;
}
