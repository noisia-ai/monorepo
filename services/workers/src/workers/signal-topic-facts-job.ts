import { type TopicStep, nextTopicRefresh, refreshQueuedTopicFacts, seedTopicRefresh } from "@noisia/db/signal-topic-refresh";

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
  const failed = new Map<string, { until:number; attempts:number }>();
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
    const cooling:string[]=[], retrying:string[]=[];
    for (const [id,state] of failed) (state.until>now()?cooling:retrying).push(id);
    const id = await (options.next ?? nextTopicRefresh)(db, cooling, [], retrying);
    if (!id || options.busy?.()) return;
    refreshing = true;
    let step:TopicStep="queue", brand:string|undefined;
    try {
      const outcome = await (options.refresh ?? refreshQueuedTopicFacts)(db, id, (name,brandId)=>{
        step=name;
        if(brandId) brand=brandId;
      });
      if(outcome!=="busy")failed.delete(id);
    } catch(error) {
      const attempts = (failed.get(id)?.attempts ?? 0)+1;
      const delay = 60_000 * 2 ** Math.min(6,attempts-1);
      failed.set(id,{attempts,until:now()+delay});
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
