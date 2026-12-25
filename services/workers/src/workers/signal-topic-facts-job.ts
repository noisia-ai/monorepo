import { type TopicStep, type TopicJob, nextTopicRefresh, refreshQueuedTopicFacts, seedTopicRefresh } from "@noisia/db/signal-topic-refresh";

// PostgreSQL can include a whole offending row in detail, context or message.
 // Only fixed server messages may cross the log boundary.
function diagnostic(error: unknown) {
  const {code,message} = (error ?? {}) as { code?: unknown; message?: unknown };
  const sqlstate = typeof code==="string" && /^[0-9A-Z]{5}$/.test(code) ? code : "unknown";
  const safe = typeof message==="string" && /^(?:canceling statement due to (?:statement timeout|lock timeout|user request)|deadlock detected|could not serialize access due to (?:concurrent update|read\/write dependencies among transactions)|out of shared memory|out of memory|terminating connection due to administrator command)$/.test(message);
  return { code:sqlstate, message:safe ? message : "database operation failed (details withheld)" };
}

// One map at a time on the existing Data OS worker. No classifier, Redis job or provider.
export function startTopicFactsDrainer(
  options: {
    database?: Parameters<typeof nextTopicRefresh>[0];
    busy?: () => boolean;
    now?: () => number;
    interval?: number;
    warn?: (message:string, info:Record<string,unknown>)=>void;
    seed?: typeof seedTopicRefresh;
    next?: typeof nextTopicRefresh;
    refresh?: typeof refreshQueuedTopicFacts;
  } = {},
) {
  const failed = new Map<string, TopicJob & { until:number; attempts:number }>();
  const warn = options.warn ?? console.warn;
  const now = options.now ?? Date.now;
  let active: Promise<void> | undefined,
    seeded = false,
    refreshing = false;
  async function tick() {
    if (options.busy?.()) return;
    const db = options.database ?? (await import("../db/client")).pool;
    if (
      !(await db.query("SELECT to_regclass('public.signal_topic_fact_states') IS NOT NULL AND to_regclass('public.signal_studio_pending') IS NOT NULL ready")).rows[0]
        ?.ready
    )
      return;
    if (!seeded) {
      await (options.seed ?? seedTopicRefresh)(db);
      seeded = true;
    }
    // A dashboard miss explicitly requests a refresh. An ordinary restart
    // need not re-read every map. Prefer untried work over expired retries.
    const time = now();
    // Bound memory even when a queued job disappears without a successful retry.
    for (const [key,state] of failed) if (time-state.until>24*60*60*1000) failed.delete(key);
    const job = await (options.next ?? nextTopicRefresh)(db, Array.from(failed.values(),
      ({workspace_id,step,until})=>({workspace_id, step, cooling:until>time})));
    if (!job || options.busy?.()) return;
    const id = job.workspace_id;
    refreshing = true;
    const step = job.step;
    const key = id+":"+step;
    let brand:string|undefined;
    try {
      const outcome = await (options.refresh ?? refreshQueuedTopicFacts)(db, id, (_name,brandId)=>{
        if(brandId) brand=brandId;
      }, job.step);
      if(outcome!=="busy")failed.delete(key);
    } catch(error) {
      const attempts = (failed.get(key)?.attempts ?? 0)+1;
      // A newer revision won the race. Re-select on the next tick, after
      // rollback, instead of accumulating an outage penalty for normal writes.
      const conflict = step === "rebuildTopicFacts" && diagnostic(error).code === "40001";
      const delay = conflict ? 0 : 60_000 * 2 ** Math.min(6,attempts-1);
      failed.set(key,{workspace_id:id, step, attempts:conflict ? 0 : attempts,until:now()+delay});
      warn("[topic-facts] refresh deferred",{
        workspace_id:id,brand_id:brand,step,attempts,retry_ms:delay,...diagnostic(error)
      });
    } finally {
      refreshing = false;
    }
  }
  const run = () =>
    (active ??= tick()
      .catch(error => warn("[topic-facts] unavailable",{step:"queue",...diagnostic(error)}))
      .finally(() => {
        active = undefined;
      }));
  const timer = setInterval(run, options.interval ?? 15_000);
  timer.unref();
  void run();
  return {
    refreshing: () => refreshing,
    run,
    async close() {
      clearInterval(timer);
      await active;
    },
  };
}
