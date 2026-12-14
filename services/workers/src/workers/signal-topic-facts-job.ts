import { nextTopicRefresh, refreshQueuedTopicFacts, seedTopicRefresh } from "@noisia/db/signal-topic-refresh";

// One map at a time on the existing Data OS worker. No classifier, Redis job or provider.
export function startTopicFactsDrainer(
  options: {
    database?: Parameters<typeof nextTopicRefresh>[0];
    busy?: () => boolean;
    now?: () => number;
    interval?: number;
    seed?: typeof seedTopicRefresh;
    next?: typeof nextTopicRefresh;
    refresh?: typeof refreshQueuedTopicFacts;
  } = {},
) {
  const failed = new Map<string, number>(),
    inspected = new Map<string, number>();
  const now = options.now ?? Date.now;
  let active: Promise<void> | undefined,
    seeded = false,
    refreshing = false;
  async function tick() {
    if (options.busy?.()) return;
    const db = options.database ?? (await import("../db/client")).pool;
    if (
      !(await db.query("SELECT to_regclass('public.signal_topic_fact_states') IS NOT NULL ready")).rows[0]
        ?.ready
    )
      return;
    if (!seeded) {
      await (options.seed ?? seedTopicRefresh)(db);
      seeded = true;
    }
    for (const m of [failed, inspected]) for (const [id, until] of m) if (until <= now()) m.delete(id);
    const id = await (options.next ?? nextTopicRefresh)(db, [...failed.keys()], [...inspected.keys()]);
    if (!id || options.busy?.()) return;
    refreshing = true;
    try {
      const outcome = await (options.refresh ?? refreshQueuedTopicFacts)(db, id);
      if (outcome !== "busy") inspected.set(id, now() + 5 * 60_000);
    } catch {
      failed.set(id, now() + 60_000);
      console.warn("[topic-facts] refresh deferred");
    } finally {
      refreshing = false;
    }
  }
  const run = () =>
    (active ??= tick()
      .catch(() => console.warn("[topic-facts] unavailable"))
      .finally(() => {
        active = undefined;
      }));
  const timer = setInterval(run, options.interval ?? 15_000);
  timer.unref();
  void run();
  return {
    refreshing: () => refreshing,
    async close() {
      clearInterval(timer);
      await active;
    },
  };
}
