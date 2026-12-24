import type { SignalListeningQuestionMetricsV1 } from "@noisia/db";

/**
 * What a client reads of a question's tables: how many mentions chose each option, by topic and by period. Those counts
 * are what the client is served. How many mentions were answered and the revision of the pass are about the processing,
 * and only the team reads them.
 */
export type ClientQuestionTables = Omit<SignalListeningQuestionMetricsV1, "answered" | "revision">;
export function listeningMetricsForReaderV1(metrics: SignalListeningQuestionMetricsV1, team: false): ClientQuestionTables;
export function listeningMetricsForReaderV1(metrics: SignalListeningQuestionMetricsV1, team: boolean): SignalListeningQuestionMetricsV1 | ClientQuestionTables;
export function listeningMetricsForReaderV1(metrics: SignalListeningQuestionMetricsV1, team: boolean): SignalListeningQuestionMetricsV1 | ClientQuestionTables {
  if (team) return metrics;
  // Named one by one: a field added to the read later does not reach a client by itself.
  return {
    question_key: metrics.question_key,
    distribution: metrics.distribution.map(({ option, roots }) => ({ option, roots })),
    by_topic: metrics.by_topic.map(({ topic_key, option, roots }) => ({ topic_key, option, roots })),
    trend: metrics.trend.map(({ period, option, roots }) => ({ period, option, roots }))
  };
}
/** Only the team can inspect shares over the answered subset. */
export function listeningDistributionBaseV1(metrics: Pick<ClientQuestionTables, "distribution"> & {answered?: number}, collected: number) {
  return metrics.answered ?? collected;
}
