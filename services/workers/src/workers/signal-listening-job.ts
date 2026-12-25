import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import type { Pool } from "pg";
import {
  claimSignalListeningRunV1, releaseUnsentListeningDispatch, reconcileListeningDispatchesV1, markListeningDispatchV1, ensureSignalListeningAnswersCarriedV1, createSignalListeningLegacySourceV1, createSignalListeningDefinitionSourceV1, createSignalCategoryFocusSourceV1, createSignalCategoryFocusCommentsSourceV1, createSignalPositionDirectionSourceV1, createSignalListeningRoundSourceV1, createSignalListeningSourceV1, createSignalStudySourceV1,
  finishSignalListeningRunV1, releaseSignalListeningRunV1,
  renewSignalListeningRunV1, SIGNAL_LISTENING_MAX_CLAIMS_V1, writeSignalListeningPageV1, type SignalListeningRunV1,
} from "@noisia/db";
import { mapSignalListeningAnswersV1, signalListeningCostMicroUsdV1, type SignalListeningItemV1 } from "@noisia/query-engine";
import { createJevAccountRateLimiter, type JevAccountRateLimiter } from "../providers/jev-account-rate-limit";
import { createJevPacedClientV1, createLocalJevRateLimiterV1, type JevPacedClientV1 } from "../providers/jev-paced-client";
import { signalListeningCycleErrorCodeV1, signalListeningCycleErrorDetailV1, signalListeningCycleWaitsForConnectionV1 } from "./signal-listening-cycle-job";
import { pollListeningLanesV1, runListeningStreamV1, summarizeListeningPassesV1, type ListeningStreamPageV1, type ListeningStreamReceiptV1 } from "./signal-listening-runner";

type Database = Pick<Pool, "connect" | "query">;
export type ListeningRawStoreV1 = (args: { workspace_id: string; run_id: string; page_no: number; content: Buffer; sha256: string }) => Promise<string>;

const positive = (value: string | undefined, fallback: number, max: number) => {
  const parsed = Number(value ?? fallback);
  return Number.isSafeInteger(parsed) && parsed >= 1 && parsed <= max ? parsed : fallback;
};
/** Account limits observed in the provider console on 2026-11-21: 80 requests/s and
 * 100,000 input tokens/s for every key of the organization. The defaults keep 10 % free. */
export function readListeningJevSettingsV1(env: NodeJS.ProcessEnv = process.env) {
  return {
    account_id: env.NOISIA_TYPESAFE_ACCOUNT_ID?.trim() || "noisia",
    requests_per_second: positive(env.NOISIA_TYPESAFE_ACCOUNT_RPS, 72, 100_000),
    input_tokens_per_second: positive(env.NOISIA_TYPESAFE_ACCOUNT_INPUT_TPS, 90_000, 100_000_000),
    max_in_flight: positive(env.NOISIA_LISTENING_MAX_IN_FLIGHT, 64, 1024),
    page_size: positive(env.NOISIA_LISTENING_PAGE_SIZE, 1000, 10_000),
  };
}

/** One compressed JSONL object per page in the private corpus bucket. */
export function createListeningRawStoreV1(options: { url?: string; service_role_key?: string; bucket?: string; fetch?: typeof fetch } = {}): ListeningRawStoreV1 {
  const url = (options.url ?? process.env.SUPABASE_URL ?? "").replace(/\/$/u, "");
  const key = options.service_role_key ?? process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  const bucket = options.bucket ?? process.env.SUPABASE_STORAGE_BUCKET_IMPORTS ?? process.env.SUPABASE_STORAGE_BUCKET_CORPUS_FILES ?? "corpus-files";
  if (!url || !key || !/^[A-Za-z0-9._-]+$/u.test(bucket)) throw new Error("listening_raw_storage_unconfigured");
  const transport = options.fetch ?? fetch;
  const headers = { apikey: key, ...(key.startsWith("eyJ") ? { Authorization: `Bearer ${key}` } : {}) };
  let checked: Promise<void> | undefined;
  const privateBucket = () => checked ??= (async () => {
    const response = await transport(`${url}/storage/v1/bucket/${encodeURIComponent(bucket)}`, { headers, signal: AbortSignal.timeout(30_000) });
    const body = response.ok ? await response.json() as { public?: boolean } : null;
    if (body?.public !== false) throw new Error("listening_raw_storage_not_private");
  })().catch(error => { checked = undefined; throw error; });
  return async args => {
    await privateBucket();
    const path = `signal-listening/${args.workspace_id}/${args.run_id}/page-${String(args.page_no).padStart(6, "0")}-${args.sha256.slice(7, 19)}.jsonl.gz`;
    for (let attempt = 0; ; attempt++) {
      const response = await transport(`${url}/storage/v1/object/${encodeURIComponent(bucket)}/${path}`, { method: "POST",
        // The bucket only admits a short list of content types; gzip is stored as opaque bytes.
        headers: { ...headers, "Content-Type": "application/octet-stream", "x-upsert": "true" }, body: new Uint8Array(args.content),
        signal: AbortSignal.timeout(120_000) }).catch(() => null);
      await response?.body?.cancel().catch(() => undefined);
      if (response?.ok) return `${bucket}/${path}`;
      if (attempt >= 3 || (response && response.status < 500 && response.status !== 429)) throw new Error("listening_raw_storage_failed");
      await new Promise(resolve => setTimeout(resolve, 500 * 2 ** attempt));
    }
  };
}

/** The pass cannot start yet and nothing about it went wrong: it is let go and a later turn takes it again. Each time
 * it is taken is counted, so a pass that keeps waiting ends on its own (`listening_run_claims_exhausted`). */
export class SignalListeningRunWaitsV1 extends Error {
  constructor(readonly code: string) { super(code); this.name = "SignalListeningRunWaitsV1"; }
}

/** Runs one claimed run to its end: stream, pages, cap, receipt. */
export async function processSignalListeningRunV1(args: {
  database: Database; run: SignalListeningRunV1; client: JevPacedClientV1; store_raw: ListeningRawStoreV1;
  max_in_flight: number; page_size: number; signal?: AbortSignal; lease_renewal_ms?: number;
  /** The hand-over of answers to an extended map. The product's own; a test passes another in its place. */
  carry?: typeof ensureSignalListeningAnswersCarriedV1;
}): Promise<ListeningStreamReceiptV1 & { status: string; spent_micro_usd: number }> {
  const { database, run } = args;
  if (Number(run.receipt.claims ?? 0) > SIGNAL_LISTENING_MAX_CLAIMS_V1) {
    await finishSignalListeningRunV1(database, run, { status: "failed", receipt: {}, error_code: "listening_run_claims_exhausted" });
    throw new Error("listening_run_claims_exhausted");
  }
  const planner = (run.plan as { planner?: string }).planner;
  // On a map that extends another, the answers its mentions already had are handed over before anything is read: a
  // pass that started without them would ask again, and pay again, for every one. Usually done already; then it is one
  // read. For a large map it takes minutes, so the pass says it is still at it while it lasts. If it cannot be done now
  // (something else is asking, or it breaks), the pass does not go on without it: it is let go and taken again later.
  const map_id = (run.plan as { map_id?: unknown }).map_id;
  const id = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu;
  if (typeof map_id === "string" && id.test(map_id) && id.test(run.workspace_id) && id.test(run.id)) {
    const still = setInterval(() => { void renewSignalListeningRunV1(database, run).catch(() => undefined); }, args.lease_renewal_ms ?? 30_000);
    still.unref?.();
    let handed: Awaited<ReturnType<typeof ensureSignalListeningAnswersCarriedV1>>;
    try { handed = await (args.carry ?? ensureSignalListeningAnswersCarriedV1)({ database, workspace_id: run.workspace_id, map_id, during_run_id: run.id }); }
    catch (error) {
      if (signalListeningCycleWaitsForConnectionV1(error)) throw error;
      throw new SignalListeningRunWaitsV1("listening_carry_failed");
    } finally { clearInterval(still); }
    if (handed.status === "busy" || handed.status === "moved" || handed.status === "not_ready") throw new SignalListeningRunWaitsV1(`listening_carry_${handed.status}`);
  }
  const listening = planner === "listening_v1" ? await createSignalListeningSourceV1(database, run) : null;
  const source = listening ?? (planner === "topics_round_v1" ? await createSignalListeningRoundSourceV1(database, run)
    : planner === "topics_definition_v1" ? await createSignalListeningDefinitionSourceV1(database, run)
    : planner === "category_focus_v1" ? await createSignalCategoryFocusSourceV1(database, run)
    : planner === "category_focus_comments_v1" ? await createSignalCategoryFocusCommentsSourceV1(database, run)
    : planner === "position_direction_v1" ? await createSignalPositionDirectionSourceV1(database, run)
    : planner === "study_market_v1" || planner === "study_axes_v1" || planner === "study_motives_v1" ? await createSignalStudySourceV1(database, run)
    : await createSignalListeningLegacySourceV1(database, run));
  const unknown = await reconcileListeningDispatchesV1(database, run);
  let spent = run.spent_micro_usd, leaseLost = false, rawMs = 0, dbMs = 0, rawFailures = 0, pricedTokens = 0;
  const heartbeat = setInterval(() => {
    void renewSignalListeningRunV1(database, run).then(owned => { if (!owned) leaseLost = true; }).catch(() => undefined);
  }, args.lease_renewal_ms ?? 30_000); heartbeat.unref?.();
  const flush = async (page: ListeningStreamPageV1<SignalListeningItemV1 & { request: SignalListeningItemV1["request"] }>) => {
    const tokens = page.done.reduce((sum, entry) => sum + entry.response.usage.input_tokens, 0);
    let raw: { storage_key: string; sha256: string; size_bytes: number } | null = null;
    if (page.done.length) {
      const started = performance.now();
      const content = gzipSync(Buffer.from(page.done.map(entry => JSON.stringify({ root_id: entry.item.root_id,
        input_digest: entry.item.input_digest, latency_ms: Math.round(entry.latency_ms), body: entry.raw_body })).join("\n") + "\n"));
      const sha256 = `sha256:${createHash("sha256").update(content).digest("hex")}`;
      // Answers that were paid for are kept even when the raw copy cannot be stored.
      try {
        raw = { storage_key: await args.store_raw({ workspace_id: run.workspace_id, run_id: run.id, page_no: run.pages + page.page_no, content, sha256 }),
          sha256, size_bytes: content.length };
      } catch { rawFailures++; }
      rawMs += performance.now() - started;
    }
    const started = performance.now();
    const written = await writeSignalListeningPageV1({ database, run, page_no: run.pages + page.page_no, model: source.model,
      dispatched: [...page.done, ...page.failed].map(entry => entry.item.root_id),
      questions: page.done.flatMap(entry => entry.item.questions),
      answers: page.done.flatMap(entry => mapSignalListeningAnswersV1(entry.item, entry.response)), raw,
      roots_done: page.done.length, roots_failed: page.failed.length, input_tokens: tokens,
      cost_micro_usd: signalListeningCostMicroUsdV1(tokens, source.input_usd_per_mtok) });
    dbMs += performance.now() - started;
    spent = written.spent_micro_usd; pricedTokens += tokens;
  };
  // Spending is recorded when a page is written. The cap therefore counts three
  // things before a new slice may load: what is written, what was answered but
  // is not written yet, and room for the slice plus the requests in flight.
  let answeredTokens = 0, answeredRoots = 0, settledRoots = 0, loadedRoots = 0, capped = false;
  const metered: JevPacedClientV1 = { async evaluate(request, options) {
    try {
      const result = await args.client.evaluate(request, options);
      if (result.ok) { answeredTokens += result.response.usage.input_tokens; answeredRoots++; }
      return result;
    } finally { settledRoots++; }
  } };
  // How many more roots the remaining budget can pay for, at the observed size
  // per root with a quarter of slack. A slice is never larger than that, so a
  // small pass runs with a small cap and a large one stops exactly at its cap.
  const reservePerRoot = () => Math.ceil((answeredRoots ? Math.max(1,answeredTokens / answeredRoots) : 2000) * 1.25 * source.input_usd_per_mtok);
  const affordableRoots = () => {
    const remaining = run.cap_micro_usd - spent - unknown.reserve - Math.ceil((answeredTokens - pricedTokens) * source.input_usd_per_mtok);
    return Math.floor(remaining / reservePerRoot()) - (loadedRoots - settledRoots);
  };
  const overCap = () => { if (affordableRoots() < 1) capped = true; return capped; };
  let stage: Pick<typeof source, "next" | "rewind"> = source;
  const nextSlice = async () => {
    for (;;) {
      const slice = await stage.next(Math.max(1, Math.min(args.page_size, affordableRoots())));
      const items = slice.filter(item => !unknown.blocked.has(item.root_id));
      if (items.length || !slice.length || args.signal?.aborted || leaseLost) {
        loadedRoots += items.length;
        return items;
      }
    }
  };
  const needsRescan = () => (source as { needs_rescan?: () => boolean }).needs_rescan?.() ?? false;
  let receipt!: ListeningStreamReceiptV1;
  let priorFailures = 0;
  const passes: ListeningStreamReceiptV1[] = [];
  try {
    // Finish and flush every ordinary page before sending another state for
    // the same root. Both stages share the lease, receipt, dispatches and cap.
    const stages = listening?.focus ? [source, listening.focus] : [source];
    for (stage of stages) {
      // One failed base answer must not block focus for the rest of a map.
      // Unknown deliveries remain reserved and excluded by nextSlice.
      if (stage !== source) priorFailures = receipt.roots_failed;
      // Roots that failed stay pending; two more passes give transient failures another chance.
      for (let pass = 0; pass < 3; pass++) {
        receipt = await runListeningStreamV1({ client: metered, max_in_flight: args.max_in_flight, page_size: args.page_size,
          release_unsent:root=>releaseUnsentListeningDispatch(database,run,root),
          next: nextSlice, before_send: roots => markListeningDispatchV1(database, run, roots, reservePerRoot()), flush, should_stop: () => leaseLost || overCap(), signal: args.signal });
        run.pages += receipt.pages;
        passes.push(receipt);
        // Another pass serves two cases: roots that failed, and questions that were
        // waiting for the base answers this pass just wrote. A pass that asked nothing ends the run.
        if (receipt.stop_reason !== "exhausted" || pass === 2 || !(receipt.roots_failed || (stage === source && needsRescan()))) break;
        stage.rewind();
      }
      if (receipt.stop_reason !== "exhausted" || leaseLost || args.signal?.aborted) break;
    }
  } finally { clearInterval(heartbeat); }
  // `roots_failed`: roots that ended without an answer. `failed_attempts`: every failure of a root in any pass.
  const totals = summarizeListeningPassesV1(passes);
  const summary = { ...receipt, ...totals, roots_failed: priorFailures + totals.roots_failed + unknown.blocked.size, roots_per_second: totals.wall_ms ? Math.round(totals.roots_done / (totals.wall_ms / 1000) * 10) / 10 : 0 };
  const status = receipt.stop_reason === "fatal" ? "failed" : receipt.stop_reason === "exhausted" ? "completed"
    : leaseLost ? "running" : capped ? "cap_reached" : "running";
  const stored = { stream: summary,
    ...(stage === listening?.focus && receipt.stop_reason === "exhausted" ? { category_focus: "all_roots_v1", question_set: listening.questionSet } : {}),
    raw_upload_ms: Math.round(rawMs), database_write_ms: Math.round(dbMs), raw_pages_failed: rawFailures,
    tokens_per_root: summary.roots_done ? Math.round(summary.input_tokens / summary.roots_done) : null,
    settings: { max_in_flight: args.max_in_flight, page_size: args.page_size } };
  if (status === "running") await releaseSignalListeningRunV1(database, run);
  else await finishSignalListeningRunV1(database, run, { status, receipt: stored, error_code: receipt.fatal_code ?? null });
  return { ...summary, status, spent_micro_usd: spent };
}

/** The code a pass that ends on an error is kept with: its own when it raised one, the cause when the database gave
 * it (a statement out of time, a database that could not be reached), and the general one for anything else. */
export function signalListeningRunErrorCodeV1(error: unknown) {
  return signalListeningCycleErrorCodeV1(error).replace(/^listening_cycle_(failed|statement_timeout|database_unavailable)$/u, "listening_run_$1");
}

/** Polls for queued runs. Off unless `NOISIA_SIGNAL_LISTENING_ENABLED=true`. */
export function startSignalListeningDrainerV1(options: { database?: Database; env?: NodeJS.ProcessEnv; interval_ms?: number } = {}) {
  const env = options.env ?? process.env;
  let ready = false, limiter: JevAccountRateLimiter | undefined, client: JevPacedClientV1 | undefined;
  let redis: { quit(): Promise<unknown> } | undefined;
  const stop = new AbortController();
  const settings = readListeningJevSettingsV1(env);
  const lanes = Math.min(2, settings.max_in_flight);
  const tick = async (lane: number) => {
    if (env.NOISIA_SIGNAL_LISTENING_ENABLED !== "true" || env.NOISIA_JEV_PROVIDER_ENABLED === "false") return;
    const database = options.database ?? (await import("../db/client")).pool;
    ready ||= Boolean((await database.query("SELECT to_regclass('signal_listening_runs') IS NOT NULL AND to_regclass('signal_listening_dispatches') IS NOT NULL AND to_regclass('signal_listening_unknown_deliveries') IS NOT NULL ready")).rows[0]?.ready);
    if (!ready) return;
    if (!client) {
      if (env.REDIS_URL) {
        const { default: Redis } = await import("ioredis");
        if (client) return;
        const connection = new Redis(env.REDIS_URL, { maxRetriesPerRequest: 2, tls: env.REDIS_URL.startsWith("rediss://") ? {} : undefined });
        redis = connection;
        limiter = createJevAccountRateLimiter(settings, (script, keys, values) => connection.eval(script, keys.length, ...keys, ...values));
      } else limiter = createLocalJevRateLimiterV1(settings);
      client = createJevPacedClientV1({ api_key: env.TYPESAFE_API_KEY ?? "", limiter,
        max_input_tokens_per_request: Math.min(65_536, settings.input_tokens_per_second) });
    }
    const width = Math.floor((settings.max_in_flight + lane) / lanes);
    for (;;) {
      if (stop.signal.aborted) return;
      const run = await claimSignalListeningRunV1(database);
      if (!run) return;
      try {
        const outcome = await processSignalListeningRunV1({ database, run, client, store_raw: createListeningRawStoreV1(),
          max_in_flight: width, page_size: settings.page_size, signal: stop.signal });
        console.log(`[listening] run ${run.id} ${outcome.status}: ${outcome.roots_done} roots, ${outcome.roots_per_second}/s, ${outcome.spent_micro_usd} micro USD`);
        if (outcome.status === "running") return;
      } catch (error) {
        // No connection came free in time: nothing about the pass went wrong. What it already wrote is kept and never
        // asked again, so the pass is let go and a later tick goes on with it. Each time it is taken is counted, and a
        // pass that keeps being let go ends on its own (`listening_run_claims_exhausted`).
        if (signalListeningCycleWaitsForConnectionV1(error) || error instanceof SignalListeningRunWaitsV1) {
          console.warn(`[listening] run ${run.id} waits: ${error instanceof SignalListeningRunWaitsV1 ? error.code : "no database connection"}`);
          await releaseSignalListeningRunV1(database, run).catch(() => undefined);
          return;
        }
        const code = signalListeningRunErrorCodeV1(error);
        console.warn(`[listening] run ${run.id} failed: ${code} (${signalListeningCycleErrorDetailV1(error)})`);
        await finishSignalListeningRunV1(database, run, { status: "failed", receipt: {}, error_code: code }).catch(() => undefined);
      }
    }
  };
  const poller = pollListeningLanesV1(lanes, options.interval_ms ?? 5000, tick, "listening");
  return { wake:poller.wake,async close() { stop.abort(); await poller.close(); await redis?.quit().catch(() => undefined); } };
}
