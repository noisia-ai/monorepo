import type { SignalTaxonomyOverviewSectionV1, SignalTaxonomyTermDetailV1, SignalTopicsNarrativesOverviewV1 } from "@noisia/query-engine";
import type { SignalTriggersBarriersOverviewV2 } from "./signal-triggers-barriers-serving";
import type { BrandMonitoringBreakdown, SignalBrandMonitoringV1 } from "../signal-v2/brand-monitoring";
import { clientMonthlyCards } from "./monthly-sentiment-reader";

// These projections run at the HTTP and page boundaries. The private readers,
// including shadow comparisons, still have the original measures.
function omit<T extends object, K extends keyof T>(source: T, ...keys: K[]): Omit<T, K> {
  const copy = { ...source };
  for (const key of keys) delete copy[key];
  return copy;
}

export function clientMonitoring(data: SignalBrandMonitoringV1): SignalBrandMonitoringV1 {
  const structure = data.conversation_structure;
  const point = (row: typeof structure.points[number]) => ({ ...row, sentiment: omit(row.sentiment, "classified") });
  const current = data.volume.current_value ?? structure.summary.mentions;
  const previous = data.volume.previous_value ?? structure.previous_summary?.mentions ?? null;
  // For a share metric the legacy bucket stores the label count in sample_size.
  // For volume metrics the label count is value. Match the native chart DTO.
  const counts = (rows: BrandMonitoringBreakdown["buckets"], total: number | null, share = true) =>
    rows.map(row => {
      const count = share ? row.sample_size : row.value;
      return { ...row, value: count, denominator: total, sample_size: count ?? 0 };
    });
  const { new_data_pending, view_updating } = data.freshness.data;
  return {
    ...data,
    freshness: { state: data.freshness.state, data: { new_data_pending, view_updating }, interpretation: {} },
    volume: { ...data.volume, points: data.volume.points.map(row => ({ ...row, sample_size: row.value ?? 0, denominator: current })),
      previous_points: data.volume.previous_points.map(row => ({ ...row, sample_size: row.value ?? 0, denominator: previous })) },
    conversation_structure: {
      ...structure, points: structure.points.map(point), previous_points: structure.previous_points.map(point),
      summary: omit(structure.summary, "classified_sentiment"),
      previous_summary: structure.previous_summary && omit(structure.previous_summary, "classified_sentiment"),
      attention: omit(structure.attention, "viewed_root_posts")
    },
    attention: { ...omit(data.attention, "viewed_root_posts"),
      previous: data.attention.previous && omit(data.attention.previous, "viewed_root_posts") },
    sentiment: { ...data.sentiment, buckets: counts(data.sentiment.buckets, current),
      previous_buckets: counts(data.sentiment.previous_buckets, previous) },
    emotions: { ...data.emotions, buckets: counts(data.emotions.buckets, current) },
    platforms: { ...data.platforms, buckets: counts(data.platforms.buckets, current) },
    topics: { ...data.topics, buckets: counts(data.topics.buckets, current, false) },
    narratives: { ...data.narratives, buckets: counts(data.narratives.buckets, current, false) },
    monthly_insights: { ...data.monthly_insights, items: clientMonthlyCards(data.monthly_insights.items) }
  };
}

function clientSection(section: SignalTaxonomyOverviewSectionV1) {
  return {
    ...section,
    coverage: { included_mentions: section.coverage.included_mentions },
    terms: section.terms.map(term => omit(term, "share_of_classified")),
    // The section series counts assigned roots. Individual term series are public.
    series: [] as SignalTaxonomyOverviewSectionV1["series"]
  };
}

export function clientTaxonomy(data: SignalTopicsNarrativesOverviewV1): SignalTopicsNarrativesOverviewV1 {
  return { ...data, topics: clientSection(data.topics), narratives: clientSection(data.narratives) } as SignalTopicsNarrativesOverviewV1;
}

export function clientTerm(data: SignalTaxonomyTermDetailV1): SignalTaxonomyTermDetailV1 {
  return {
    ...data, coverage: { included_mentions: data.coverage.included_mentions },
    term: omit(data.term, "share_of_classified"),
    sentiment: omit(data.sentiment, "classified_mentions", "unclassified_mentions")
  } as SignalTaxonomyTermDetailV1;
}

/** The published corpus is already filtered to the chosen dates. Findings
 * may overlap. The sum of their frequencies is not a conversation volume. */
export function clientPublishedStudy(report: SignalTriggersBarriersOverviewV2): SignalTriggersBarriersOverviewV2 {
  return {
    ...omit(report, "metrics"),
    findings: report.findings.map(row => omit(row, "share_of_findings_pct"))
  };
}
