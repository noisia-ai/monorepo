import { findSignalMentionAttributesBehindV1, refreshSignalMentionAttributesV1 } from "@noisia/db";

/** A map whose refresh failed is left alone this long before it is tried again: a statement that does not fit is not
 * sent every minute. */
export const SIGNAL_MENTION_ATTRIBUTES_RETRY_MS_V1 = 10 * 60_000;
/** How many maps one turn refreshes at most: each reads a whole map. */
export const SIGNAL_MENTION_ATTRIBUTES_TURN_V1 = 3;

/**
 * Keeps the country and the label kept for each mention of a served map up to date. Every minute it looks for a map
 * whose kept attributes are behind what they are read from (a map just made, extended or chosen; a pass of the
 * listening that ended; the listening saved again; a study that placed pages) and writes them again. Nobody has to
 * remember to ask for it after each of those.
 */
export function startSignalMentionAttributesDrainerV1(options: {
  database?: Parameters<typeof refreshSignalMentionAttributesV1>[0]["database"]; interval_ms?: number; now?: () => number;
  find?: typeof findSignalMentionAttributesBehindV1; refresh?: typeof refreshSignalMentionAttributesV1 } = {}) {
  let active: Promise<void> | undefined, refreshing = false;
  const failed = new Map<string, number>(), now = options.now ?? Date.now;
  const tick = async () => {
    const database = options.database ?? (await import("../db/client")).pool;
    if (!(await database.query<{ ready: boolean }>("SELECT to_regclass('signal_mass_labeling_attribute_states') IS NOT NULL ready")).rows[0]?.ready) return;
    for (const [map_id, at] of failed) if (now() - at >= SIGNAL_MENTION_ATTRIBUTES_RETRY_MS_V1) failed.delete(map_id);
    for (let done = 0; done < SIGNAL_MENTION_ATTRIBUTES_TURN_V1; done++) {
      const behind = await (options.find ?? findSignalMentionAttributesBehindV1)(database, [...failed.keys()]);
      if (!behind) return;
      try {
        refreshing = true;
        const written = await (options.refresh ?? refreshSignalMentionAttributesV1)({ database, ...behind });
        console.log(`[mention-attributes] map ${behind.map_id}: ${written.mentions} mentions, ${written.written} written`);
      } catch {
        failed.set(behind.map_id, now());
        console.warn(`[mention-attributes] map ${behind.map_id} could not be refreshed`);
      } finally { refreshing = false; }
    }
  };
  const start = () => {
    if (!active) active = tick().catch(() => console.warn("[mention-attributes] unavailable")).finally(() => { active = undefined; });
  };
  const timer = setInterval(start, options.interval_ms ?? 60_000);
  timer.unref?.();
  start();
  return { async close() { clearInterval(timer); if (active) await active; },
    /** Whether a map is being read whole right now. Another heavy read of the same worker can wait for it. */
    refreshing: () => refreshing };
}
