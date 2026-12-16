import en from "../../../messages/team/monitoring.en-US.json";
import es from "../../../messages/team/monitoring.es-MX.json";
import { previewRequested } from "../navigation/listening-preview";
import { appSessionAudience } from "@/lib/navigation/app-navigation";

/**
 * Whether the reader is Noisia's team. The per-mention signal of motivators and barriers is the team's until it is
 * validated: for anyone else it does not leave the server, in a page's answer or in the examples of consumers.
 */
export function readsConsumerSignalV1(user: { primaryRole: string; userType: string }, request?: Request, workspaceId?: string): boolean {
  return appSessionAudience(user) === "team" && !(request && workspaceId && previewRequested(request, workspaceId));
}
/** Keep even the templates out of the shared NextIntl provider and the client hydration payload. */
export function monitoringHelpForReaderV1(locale: string, team: boolean) {
  return team ? (locale === "es-MX" ? es : en) : undefined;
}

export type MonitoringAvailability = {
  roles: boolean;
  threads: boolean;
  sentiment: boolean;
  emotions: boolean;
  interactions: boolean;
  views: boolean;
};

function publicMonitoring(source: Record<string, unknown>) {
  const result = { ...source };
  delete result.population;
  delete result.metadata_digest;
  delete result.source_coverage;
  const coverage = source.source_coverage as Record<string, unknown> | undefined;
  const prior = source.availability as Partial<MonitoringAvailability> | undefined;
  // Preserve booleans on an already projected bundle. A missing observation is not a measured zero.
  function present(key: string, flag: keyof MonitoringAvailability) {
    const value = coverage?.[key];
    return coverage ? typeof value === "number" && value > 0 : prior?.[flag] === true;
  }
  result.availability = {
    roles: present("content_type_known", "roles"),
    threads: present("thread_id_known", "threads"),
    sentiment: present("sentiment_known", "sentiment"),
    emotions: present("emotion_classified", "emotions"),
    interactions: present("engagement_known_root_posts", "interactions"),
    views: present("views_known_root_posts", "views")
  } satisfies MonitoringAvailability;
  if (source.summary && typeof source.summary === "object") {
    const summary = { ...source.summary } as Record<string, unknown>;
    delete summary.unknown_roles;
    delete summary.classified_sentiment;
    result.summary = summary;
  }
  function categories(value: unknown) {
    const { positive, neutral, negative } = (value ?? {}) as Record<string, unknown>;
    return { positive, neutral, negative };
  }
  if (source.sentiment) result.sentiment = categories(source.sentiment);
  if (Array.isArray(source.series)) {
    result.series = source.series.map(point => point?.sentiment ? { ...point, sentiment: categories(point.sentiment) } : point);
  }
  return result;
}

/**
 * A page's overview as its reader may have it. Anyone who is not the team is shown the conversation that was collected
 * and what was found in it, never a count of what was processed. So for them the answer leaves the server without:
 * - the consumers' signal box;
 * - how many mentions were classified, put in a topic, left out or still pending, and how many are in each group of the
 *   map (`coverage`, `membership_population`, `interpretation_coverage`, and the daily count of mentions in a topic);
 * - which run of the engine the map came from (`source_engine_execution_id`). `generation_id` stays: it is the one
 *   the pages navigate with.
 * A figure of what was analysed is not a figure of the conversation, whether or not a screen draws it.
 *
 * The answer keeps its shape, as an answer for a brand that was never classified has it: the counts are there and
 * empty. What screens told from those counts about the kind of map travels in words (`reader_cut`). What is counted
 * over the collected conversation stays whole: the mentions, the days, the segments, the page's own aggregates, and
 * each topic with its name and its mentions.
 */
export function overviewForReaderV1<T extends object | null>(overview: T, team: boolean): T {
  if (team || !overview) return overview;
  if (!(["consumer_indicators", "coverage", "membership_population", "monitoring", "interpretation_coverage", "series",
    "source_engine_execution_id"] as const).some(key => key in overview)) return overview;
  const rest = { ...overview } as Record<string, unknown>;
  delete rest.consumer_indicators;
  if (rest.monitoring && typeof rest.monitoring === "object") {
    rest.monitoring = publicMonitoring(rest.monitoring as Record<string, unknown>);
  }
  if (rest.coverage && typeof rest.coverage === "object") {
    // A page that drew its narratives, or named its groups, because a count was there goes on drawing them.
    const noise = (rest.coverage as { noise?: unknown }).noise;
    rest.reader_cut = { membership: Boolean(rest.membership_population), consolidated: noise !== null && noise !== undefined };
    rest.coverage = Object.fromEntries(Object.keys(rest.coverage).map(key => [key, null]));
  }
  delete rest.membership_population;
  if ("interpretation_coverage" in rest) rest.interpretation_coverage = null;
  // As a brand never classified has it: the field is there and empty.
  if ("source_engine_execution_id" in rest) rest.source_engine_execution_id = null;
  if (Array.isArray(rest.series)) {
    rest.series = rest.series.map(point => point && typeof point === "object" && "assigned_unique" in point ? { ...point, assigned_unique: null } : point);
  }
  return rest as T;
}
/** The Monitoring page's answer is the same object and leaves the same way. */
export const monitoringOverviewForReaderV1 = overviewForReaderV1;
/** The same for a page's bundle, whose overview carries the counts. */
export function bundleForReaderV1<T extends { overview: object | null } | null>(bundle: T, team: boolean): T {
  return bundle ? { ...bundle, overview: overviewForReaderV1(bundle.overview, team) } : bundle;
}
/** The bundle of the Monitoring page: its overview is the page's answer. */
export const monitoringBundleForReaderV1 = bundleForReaderV1;
