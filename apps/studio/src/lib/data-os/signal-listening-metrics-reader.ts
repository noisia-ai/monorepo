import type { SignalListeningQuestionMetricsV1 } from "@noisia/db";

/** Summing the option counts would reveal the processed base even without "answered". */
function clientQuestionTables(metrics: SignalListeningQuestionMetricsV1) {
  function shares<T extends { roots: number; option: string }>(rows: T[], group: (row: T) => string) {
    const totals = new Map<string, number>();
    for (const row of rows) totals.set(group(row), (totals.get(group(row)) ?? 0) + row.roots);
    const total = (row: T) => totals.get(group(row)) ?? 0;
    return [...rows].sort((a, b) => total(b) - total(a)).map(row => ({
      row, percentage: total(row) ? Math.round(row.roots * 1000 / total(row)) / 10 : 0
    }));
  }
  return {
    question_key: metrics.question_key,
    distribution: shares(metrics.distribution, () => "").map(({ row, percentage }) => ({ option: row.option, percentage })),
    by_topic: shares(metrics.by_topic, row => row.topic_key)
      .map(({ row, percentage }) => ({ topic_key: row.topic_key, option: row.option, percentage })),
    trend: shares(metrics.trend, row => row.period)
      .map(({ row, percentage }) => ({ period: row.period, option: row.option, percentage }))
  };
}
export type ClientQuestionTables = ReturnType<typeof clientQuestionTables>;
export function listeningMetricsForReaderV1(metrics: SignalListeningQuestionMetricsV1, team: false): ClientQuestionTables;
export function listeningMetricsForReaderV1(metrics: SignalListeningQuestionMetricsV1, team: boolean): SignalListeningQuestionMetricsV1 | ClientQuestionTables;
export function listeningMetricsForReaderV1(metrics: SignalListeningQuestionMetricsV1, team: boolean) {
  return team ? metrics : clientQuestionTables(metrics);
}
