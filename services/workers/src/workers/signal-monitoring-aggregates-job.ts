import { findSignalWorkspaceMonitoringBehindV1, refreshSignalWorkspaceMonitoringAggregateV1 } from "@noisia/db";
import { canonicalizeSignalTimezone } from "@noisia/query-engine";

/** A brand and segment whose view could not be computed is left alone this long before it is tried again: a statement
 * that does not fit is not sent every minute. */
export const SIGNAL_MONITORING_AGGREGATES_RETRY_MS_V1 = 10 * 60_000;

/** The time zone the page asks with: the brand's, in its canonical spelling. One that cannot be read is asked as it is. */
export function signalMonitoringTimezoneV1(stored: string | null | undefined): string {
  try { return canonicalizeSignalTimezone(stored ?? "UTC"); } catch { return stored?.trim() || "UTC"; }
}

/**
 * Keeps the default view of the Monitoring page of each brand served from a map. Every minute it looks for one brand
 * and segment whose kept view may be behind and computes it: one a turn, because each reads a whole map. While a pass
 * of the classifier, a loop or a study is waiting or at work, of any brand, it computes none: those jobs come first on
 * a small database. Nobody has to ask for it, and nothing depends on it: a view that is not kept, or is behind, is
 * computed for whoever visits, as before.
 */
export function startSignalMonitoringAggregatesDrainerV1(options: {
  database?: Parameters<typeof refreshSignalWorkspaceMonitoringAggregateV1>[0]["database"]; interval_ms?: number; now?: () => number;
  find?: typeof findSignalWorkspaceMonitoringBehindV1; refresh?: typeof refreshSignalWorkspaceMonitoringAggregateV1;
  /** True while another heavy read of this same worker is at work (the labels kept per mention being written again):
   * this turn is then left for the next minute. It is the read that once took every session of the worker. */
  busy_elsewhere?: () => boolean } = {}) {
  let active: Promise<void> | undefined;
  // Every kept view is looked at once after this worker starts: a new version may compute a view from other things
  // than the version that kept it, and a view that is still right is only confirmed.
  const failed = new Map<string, number>(), now = options.now ?? Date.now, started = new Date(now());
  const tick = async () => {
    const database = options.database ?? (await import("../db/client")).pool;
    if (!(await database.query<{ ready: boolean }>("SELECT to_regclass('signal_workspace_monitoring_aggregates') IS NOT NULL ready")).rows[0]?.ready) return;
    for (const [key, at] of failed) if (now() - at >= SIGNAL_MONITORING_AGGREGATES_RETRY_MS_V1) failed.delete(key);
    if (options.busy_elsewhere?.()) return;
    const behind = await (options.find ?? findSignalWorkspaceMonitoringBehindV1)(database, [...failed.keys()], started);
    // Asked again after the look, which took a moment: nothing heavy starts beside another heavy read.
    if (!behind || options.busy_elsewhere?.()) return;
    const key = `${behind.workspace_id}:${behind.conversation_segment}`;
    try {
      const written = await (options.refresh ?? refreshSignalWorkspaceMonitoringAggregateV1)({ database, workspace_id: behind.workspace_id,
        conversation_segment: behind.conversation_segment, timezone: signalMonitoringTimezoneV1(behind.timezone) });
      // A brand that is not served from a map has nothing to keep; it is not asked again every minute either.
      if (!written.kept) failed.set(key, now());
      console.log(`[monitoring-aggregates] ${key}: ${written.computed ? "computed" : written.kept ? "already current" : "nothing to keep"}`);
    } catch {
      failed.set(key, now());
      console.warn(`[monitoring-aggregates] ${key} could not be computed`);
    }
  };
  const start = () => {
    if (!active) active = tick().catch(() => console.warn("[monitoring-aggregates] unavailable")).finally(() => { active = undefined; });
  };
  const timer = setInterval(start, options.interval_ms ?? 60_000);
  timer.unref?.();
  start();
  return { async close() { clearInterval(timer); if (active) await active; } };
}
