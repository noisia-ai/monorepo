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
  return { question_key: metrics.question_key, distribution: metrics.distribution, by_topic: metrics.by_topic, trend: metrics.trend };
}
/** How many mentions the shares of the distribution are read over. The team is told how many were answered; a client
 * is not, and its shares are read over the mentions its own table counts. */
export function listeningDistributionBaseV1(metrics: Pick<ClientQuestionTables, "distribution"> & { answered?: number }) {
  return typeof metrics.answered === "number" ? metrics.answered : metrics.distribution.reduce((sum, row) => sum + row.roots, 0);
}
