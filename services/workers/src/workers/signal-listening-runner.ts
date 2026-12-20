import { setMaxListeners } from "node:events";
import type { JevRequestV1, JevResponseV1 } from "../providers/typesafe-jev";
import { JevFatalErrorV1, type JevPacedClientV1 } from "../providers/jev-paced-client";

export type ListeningStreamItemV1 = { root_id: string; request: JevRequestV1 };
export type ListeningStreamDoneV1<Item> = { item: Item; response: JevResponseV1; raw_body: string; latency_ms: number };
export type ListeningStreamPageV1<Item> = {
  page_no: number; done: Array<ListeningStreamDoneV1<Item>>; failed: Array<{ item: Item; code: string }>;
};
export type ListeningStreamReceiptV1 = {
  roots_done: number; roots_failed: number; input_tokens: number; pages: number; requests: number; throttled: number;
  wall_ms: number; load_ms: number; flush_ms: number; roots_per_second: number;
  provider_p50_ms: number | null; provider_p95_ms: number | null;
  stop_reason: "exhausted" | "stopped" | "fatal"; fatal_code?: string;
};

/**
 * What several passes over the same roots add up to. A root that fails stays pending and is asked again in the next
 * pass, so two numbers tell two things: `roots_failed` is how many roots ended without an answer (those of the last
 * pass), and `failed_attempts` is how many times a root failed in any pass. A root that failed once and was answered in
 * the next pass is one failed attempt and no failed root. The run's own `roots_failed` column grows with every page
 * written, so it is the second number, not the first.
 */
export function summarizeListeningPassesV1(passes: ReadonlyArray<Pick<ListeningStreamReceiptV1, "roots_done" | "roots_failed" | "input_tokens" | "pages" | "requests" | "throttled" | "wall_ms" | "load_ms" | "flush_ms">>) {
  const totals = { roots_done: 0, roots_failed: 0, failed_attempts: 0, input_tokens: 0, pages: 0, requests: 0, throttled: 0, wall_ms: 0, load_ms: 0, flush_ms: 0 };
  for (const pass of passes) {
    for (const key of ["roots_done", "input_tokens", "pages", "requests", "throttled", "wall_ms", "load_ms", "flush_ms"] as const) totals[key] += pass[key];
    totals.failed_attempts += pass.roots_failed;
    totals.roots_failed = pass.roots_failed;
  }
  return totals;
}

const percentile = (sorted: number[], q: number) => sorted.length ? Math.round(sorted[Math.ceil(sorted.length * q) - 1]!) : null;

/**
 * Keeps JEV busy up to `max_in_flight` while pages are written behind it.
 *
 * - `next` returns the following slice of pending roots, or an empty list when
 *   there are none left. It is never called concurrently.
 * - `flush` makes one page durable: raw responses as one object, answers in one
 *   batch. At most two pages wait to be written; beyond that, sending pauses.
 * - `should_stop` is checked before each slice is loaded (spending cap, cancel).
 *
 * With before_send, a dispatch without a committed page requires reconciliation.
 */
export async function runListeningStreamV1<Item extends ListeningStreamItemV1>(args: {
  client: JevPacedClientV1; max_in_flight: number; page_size: number;
  next(): Promise<Item[]>;
  before_send?(roots: string[]): Promise<void>;
  release_unsent?(root:string):Promise<void>;
  flush(page: ListeningStreamPageV1<Item>): Promise<void>;
  should_stop?(): boolean;
  signal?: AbortSignal;
}): Promise<ListeningStreamReceiptV1> {
  if (!Number.isSafeInteger(args.max_in_flight) || args.max_in_flight < 1 || args.max_in_flight > 1024
    || !Number.isSafeInteger(args.page_size) || args.page_size < 1 || args.page_size > 10_000) throw new Error("listening_stream_configuration_invalid");
  const started = performance.now(), abort = new AbortController();
  // Every request in flight listens for the same stop.
  setMaxListeners(args.max_in_flight * 2 + 16, abort.signal);
  // SIGTERM stops admission. Already dispatched requests still settle and flush.
  if (args.signal?.aborted) abort.abort();

  const queue: Item[] = [], latencies: number[] = [];
  let exhausted = false, stopped = false, loading: Promise<void> | undefined, loadMs = 0, flushMs = 0;
  let done: Array<ListeningStreamDoneV1<Item>> = [], failed: Array<{ item: Item; code: string }> = [];
  let pageNo = 0, pendingFlushes = 0, flushChain: Promise<void> = Promise.resolve(), flushError: unknown, loadError: unknown, fatal: JevFatalErrorV1 | undefined;
  const totals = { roots_done: 0, roots_failed: 0, input_tokens: 0, requests: 0, throttled: 0 };

  // A failed load ends the stream, but what was already answered is still written.
  const load = () => loading ??= (async () => {
    if (args.signal?.aborted || args.should_stop?.()) { stopped = true; exhausted = true; return; }
    const t = performance.now();
    try {
      const items = await args.next();
      if (items.length) queue.push(...items); else exhausted = true;
    } catch (error) { loadError ??= error; exhausted = true; }
    finally { loadMs += performance.now() - t; }
  })().finally(() => { loading = undefined; });

  const schedule = (force = false) => {
    if (!done.length && !failed.length) return;
    if (!force && done.length + failed.length < args.page_size) return;
    const page: ListeningStreamPageV1<Item> = { page_no: ++pageNo, done, failed };
    done = []; failed = []; pendingFlushes++;
    flushChain = flushChain.then(async () => {
      if (flushError) return;
      const t = performance.now();
      try { await args.flush(page); } catch (error) { flushError = error; abort.abort(); }
      finally { flushMs += performance.now() - t; pendingFlushes--; }
    });
  };

  // Batch requests ready in the same event-loop turn, without marking
  // prefetched items that have not reached a worker.
  let batch: { roots: string[]; ready: Promise<void> } | undefined;
  function dispatch(root: string) {
    if (!batch) {
      const roots: string[] = [];
      const ready = new Promise<void>(resolve => setImmediate(resolve)).then(() => {
        batch = undefined;
        return args.before_send!(roots);
      });
      batch = { roots, ready };
    }
    batch.roots.push(root);
    return batch.ready;
  }

  async function worker() {
    for (;;) {
      if (abort.signal.aborted || args.signal?.aborted) return;
      // Backpressure: never hold more than two unwritten pages in memory.
      while (pendingFlushes >= 2 && !abort.signal.aborted) await flushChain;
      let item = queue.shift();
      if (!item) {
        if (exhausted) return;
        await load();
        item = queue.shift();
        if (!item) { if (exhausted) return; continue; }
      }
      if (abort.signal.aborted || args.signal?.aborted) return;
      if (queue.length < args.max_in_flight && !exhausted && !loading) void load();
      const draining=Error("listening_draining");
      let dispatched=false;
      try {
        const result = await args.client.evaluate(item.request, { signal: abort.signal, beforeSend:async()=>{
          // The provider calls this after waiting for its account slot.
          if(args.signal?.aborted)throw draining;
          if(args.before_send && !dispatched){
            await dispatch(item.root_id);
            dispatched=true;
            if(args.signal?.aborted){
              await args.release_unsent?.(item.root_id);
              throw draining;
            }
          }
        } });
        totals.requests += result.attempts + result.throttled; totals.throttled += result.throttled;
        if (result.ok) {
          totals.roots_done++; totals.input_tokens += result.response.usage.input_tokens; latencies.push(result.latency_ms);
          done.push({ item, response: result.response, raw_body: result.raw_body, latency_ms: result.latency_ms });
        } else { totals.roots_failed++; failed.push({ item, code: result.code }); }
        schedule();
      } catch (error) {
        if(error===draining)return;
        if (error instanceof JevFatalErrorV1) { fatal ??= error; abort.abort(); return; }
        if (abort.signal.aborted) return;
        flushError ??= error; abort.abort(); return;
      }
    }
  }

  try {
    await load();
    await Promise.all(Array.from({ length: args.max_in_flight }, worker));
  } catch (error) { flushError ??= error; abort.abort(); }
  // Whatever was answered and paid for is still written, even after a fatal stop.
  schedule(true);
  await flushChain;
  if (flushError && !fatal) throw flushError;
  if (loadError && !fatal) throw loadError;
  latencies.sort((a, b) => a - b);
  const wall = performance.now() - started;
  return { ...totals, pages: pageNo, wall_ms: Math.round(wall), load_ms: Math.round(loadMs), flush_ms: Math.round(flushMs),
    roots_per_second: wall > 0 ? Math.round(totals.roots_done / (wall / 1000) * 10) / 10 : 0,
    provider_p50_ms: percentile(latencies, 0.5), provider_p95_ms: percentile(latencies, 0.95),
    stop_reason: fatal ? "fatal" : stopped || args.signal?.aborted ? "stopped" : "exhausted", ...(fatal ? { fatal_code: fatal.code } : {}) };
}

/** Free lanes keep polling while another lease is busy. Each tick can fill
 * each slot once, and shutdown waits for every active lease. */
export function pollListeningLanesV1(width: number, interval: number, tick: (lane: number) => Promise<void|string>, name: string) {
  const active = new Map<number, Promise<void>>();
  let closed=false, soon:ReturnType<typeof setTimeout>|undefined;
  function start(slots:number){
    if(closed)return;
    for(let lane=0;lane<slots;lane++){
      if(active.has(lane))continue;
      active.set(lane,tick(lane).then(outcome=>{
        if(outcome==="continue" && !closed && !soon){
          soon=setTimeout(()=>{soon=undefined;wake();},Math.min(100,interval));
          soon.unref?.();
        }
      }).catch(()=>console.warn("["+name+"] drainer unavailable"))
        .finally(()=>{active.delete(lane);}));
    }
  }
  const wake=()=>start(width);
  const timer=setInterval(wake,interval);
  timer.unref?.();
  start(1);
  return {wake,async close(){
    closed=true;
    clearInterval(timer);
    clearTimeout(soon);
    await Promise.all(active.values());
  }};
}
