import type { BrandMonitoringMonthlyInsight as Card } from "../signal-v2/brand-monitoring";

type Labels = Extract<Card["chart"], { type: "donut" }>["items"];
function balance(labels: Labels, collected: number | null) {
  if (!collected || !Number.isSafeInteger(collected) || collected < 0) return null;
  const known = labels.reduce((sum, item) => sum + item.value, 0);
  if (!known || known > collected) return null;
  const count = (key: string) => labels.find(item => item.key === key)?.value ?? 0;
  return (count("positive") - count("negative")) / collected;
}

/** Published cards may predate the public denominator. Their rolling window
 * is independent of the page filter. Never infer its volume from the labels. */
export function clientMonthlyCards(items: Card[]) {
  const volume = items.find(item => item.kind === "volume_momentum")?.metric;
  const visible = items.flatMap((item): Card[] => {
    if (item.kind !== "sentiment_balance") return [item];
    if (!volume || item.chart.type !== "donut") return [];
    const current = balance(item.chart.items, volume.current);
    if (current === null) return [];
    const previous = balance(item.chart.previous_items, volume.previous);
    const delta = previous === null ? null : current - previous;
    return [{
      ...item,
      tone: current > 0.1 ? "positive" : current < -0.1 ? "negative" : "neutral",
      metric: { current, previous, delta, delta_ratio: previous && delta !== null ? delta / previous : null, unit: "ratio" },
      chart: { ...item.chart, collected: volume.current, previousCollected: previous === null ? null : volume.previous },
      evidence: { evidence_count: volume.current, mention_ids: [] },
      // Old editorial copy can quote the original denominator and balance.
      editorial: { state: "deterministic", short_title: null, headline: null, explanation: null,
        why_it_matters: null, confidence: null, limitations: [] }
    }];
  });
  return { items: visible, ...(visible.length < items.length ? { sentiment_unavailable: true } : {}) };
}
