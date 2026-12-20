import { recoverMassLabelingJevReceiptsV1 } from "./signal-mass-labeling-jev-recovery";
import { materializeMassLabelingProductMapV2 } from "./signal-mass-labeling-product-map";
import { JevAccessDenied,assertMassJevConsumerV1 } from "../providers/mass-labeling-consumer";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createMassLabelingStoreV1,
  finalizeMassLabelingProductRunV2,
  drainMassLabelingProductFinalizationV2,
  signalWorkspaceFeatureEnabledV1,
  type LabelingRunV1,
} from "@noisia/db";
import {
  buildMassLabelingJevRequestV1,
  buildMassLabelingJevRequestV2,
  mapMassLabelingJevResponseV2,
  massLabelingJevIdentityV2,
  massLabelingConfigurationV2,
  mapMassLabelingJevResponseV1,
  massLabelingJevIdentityV1,
  labelerDigestV1,
  llmPriceV1,
  llmCostMicroUsdV1,
  signalWorkspaceEmbeddingDigestV1 as digest,
  type MassLabelingInputV1,
  type MassLabelingResultV1,
} from "@noisia/query-engine";
import {
  createTypesafeJevClientV1, createMassPacedProviderV1,
  type JevProviderV1,
} from "../providers/typesafe-jev";
import {
  processJevLabelingPageV1,
  jevUsageV1,
} from "./signal-jev-labeling-page";
import { createWorkspaceEngineStorageV1 } from "./signal-workspace-engine-storage";
import { createJevAccountRateLimiter } from "../providers/jev-account-rate-limit";
import { readListeningJevSettingsV1 } from "./signal-listening-job";
import { createJevPageStorageV1, readSignalLabelingReceiptV1 } from "./signal-labeling-receipt-storage";

type Store = ReturnType<typeof createMassLabelingStoreV1>;
function priceOf(run: LabelingRunV1) {
  if (
    run.kind !== "mass_labeling" ||
    labelerDigestV1(run.identity) !==
      labelerDigestV1(run.identity.params.request_version === "mass-labeling-jev-v2"
        ? massLabelingJevIdentityV2(massLabelingConfigurationV2(run.identity.params))
        : massLabelingJevIdentityV1())
  )
    throw new Error("mass_labeling_identity_invalid");
  return llmPriceV1(
    "typesafe",
    run.identity.model,
    "sync",
    Number(run.identity.params.input_usd_per_mtok),
  );
}

/** Each root has one frozen fragment and one request. Every completed response
 * is made durable before waiting for unrelated provider requests to finish. */
export function processMassLabelingJevV1(args: {
  run_id: string;
  store: Store;
  provider: JevProviderV1;
  lease_renewal_ms?: number;
  recovery_only?: boolean;
  drain?: AbortSignal;
}) {
  return processJevLabelingPageV1<MassLabelingInputV1, MassLabelingResultV1>({
    ...args,
    hooks: {
      price: priceOf,
      max_in_flight: run => run.identity.params.request_version === "mass-labeling-jev-v2"
        ? args.store.dispatch ? 64 : Math.min(8, args.provider.max_concurrency ?? 8) : undefined,
      propose: (run, inputs) =>
        inputs.map((input) => {
          const request = run.identity.params.request_version === "mass-labeling-jev-v2"
            ? buildMassLabelingJevRequestV2(input, run.context, massLabelingConfigurationV2(run.identity.params), run.identity.model)
            : buildMassLabelingJevRequestV1(input, run.context, run.identity.model);
          const request_digest = digest({
            request_version: run.identity.params.request_version,
            run_id: run.id,
            root_id: input.root_id,
            input_digest: input.input_digest,
            map_digest: input.map_digest,
            entity_context_digest: run.entity_context_digest,
            labeler_digest: run.labeler_digest,
            request,
          });
          return {
            custom_id: `mass_${request_digest.slice(7, 67)}`,
            request_digest,
            request,
            inputs: [input],
            reserved_micro_usd: llmCostMicroUsdV1(
              jevUsageV1({
                input_tokens:
                  Buffer.byteLength(JSON.stringify(request)) * 4 + 8192,
                output_tokens: 0,
              }),
              priceOf(run),
            ),
          };
        }),
      map: (run, call, parsed) => {
        if (call.inputs.length !== 1)
          throw new Error("mass_labeling_input_invalid");
        return [
          run.identity.params.request_version === "mass-labeling-jev-v2"
            ? mapMassLabelingJevResponseV2(call.inputs[0]!, run.context, massLabelingConfigurationV2(run.identity.params), parsed)
            : mapMassLabelingJevResponseV1(call.inputs[0]!, run.context, parsed),
        ];
      },
      error: (run, call, code) =>
        call.inputs.map((input) => ({
          root_id: input.root_id,
          input_digest: input.input_digest,
          entity_context_digest: run.entity_context_digest,
          status: "error" as const,
          error_code: code,
        })),
      labeled: (result) => result.status === "labeled",
      durable_raw_per_response: !args.store.dispatch,
      recovery_only: args.recovery_only,
    },
  });
}

export async function processMassLabelingProductPageV2(args: Parameters<typeof processMassLabelingJevV1>[0] & {
  database: Parameters<typeof createMassLabelingStoreV1>[0]["database"];
}) {
  const outcome = await processMassLabelingJevV1(args);
  await finalizeMassLabelingProductRunV2({ database: args.database, run_id: args.run_id });
  return outcome;
}

export function createMassLabelingRuntimeStoreV1(
  database: Parameters<typeof createMassLabelingStoreV1>[0]["database"],
  options: { product_v2?: boolean } = {},
) {
  const storage = createWorkspaceEngineStorageV1({ retry_429_min_delay_ms: options.product_v2 ? 3000 : undefined });
  const pages=createJevPageStorageV1();
  return createMassLabelingStoreV1({
    ...(options.product_v2?{storeJevPage:pages.put}:{}),
    database,
    storeRawVerified: true,
    assertRawReady: async () => {
      await storage.assertReady?.();
    },
    storeRaw: async (args) => {
      const directory = await mkdtemp(join(tmpdir(), "noisia-mass-labeling-"));
      try {
        const file = join(directory, `response-${args.call_id}.json`);
        await writeFile(file, args.raw_text, { mode: 0o600 });
        return (
          await storage.put({
            workspace_id: args.workspace_id,
            execution_id: args.run_id,
            file,
            sha256: args.raw_sha256,
            size_bytes: Buffer.byteLength(args.raw_text),
            media_type: "application/json",
          })
        ).storage_key;
      } finally {
        await rm(directory, { recursive: true, force: true });
      }
    },
    loadRaw: async (args) =>
      args.storage_key.startsWith("signal-jev/") ? pages.get(args.storage_key,args.workspace_id,args.run_id,args.call_id,args.raw_sha256,args.size_bytes) : readSignalLabelingReceiptV1({
        storage,
        workspace_id: args.workspace_id,
        run_id: args.run_id,
        storage_key: args.storage_key,
        raw_sha256: args.raw_sha256,
        size_bytes: args.size_bytes,
      }),
  });
}

export const SIGNAL_MASS_LABELING_JEV_JOB_V1 = "signal-mass-labeling-jev-v1";
let runtimeProvider: JevProviderV1 | undefined;
export function cachedJevProviderV1(create:()=>Promise<JevProviderV1>){
  let cached:Promise<JevProviderV1>|undefined;
  return ()=>cached??=create().catch(error=>{cached=undefined;throw error;});
}
let paced=cachedJevProviderV1(pacedProvider);
let connection:import("ioredis").Redis|undefined;
/** Both the BullMQ worker and the independent drainer borrow this limiter. */
export function closeMassLabelingLimiter(){
  connection?.disconnect();
  connection=undefined;
  paced=cachedJevProviderV1(pacedProvider);
}

async function pacedProvider(){
  const url=process.env.REDIS_URL;
  if(!url)throw Error("jev_rate_limiter_unavailable");
  const settings=readListeningJevSettingsV1();
  const {default:Redis}=await import("ioredis");
  const redis=connection??=new Redis(url,{maxRetriesPerRequest:2,tls:url.startsWith("rediss://")?{}:undefined});
  const limiter=createJevAccountRateLimiter(settings,(script,keys,values)=>redis.eval(script,keys.length,...keys,...values));
  return createMassPacedProviderV1(process.env.TYPESAFE_API_KEY??"",limiter,Math.min(65536,settings.input_tokens_per_second));
}
export async function signalMassLabelingJevJobV1(job: {
  data: { run_id: string };
}, options: {
  database?: Parameters<typeof createMassLabelingStoreV1>[0]["database"];
  store?: Store;
  provider?: JevProviderV1;
  drain?: AbortSignal;
  provider_preflight?: { api_key?: string; fetch_impl?: typeof fetch };
} = {}) {
  if (
    process.env.NOISIA_MASS_LABELING_ENABLED === "false" ||
    process.env.NOISIA_JEV_PROVIDER_ENABLED === "false"
  )
    throw new Error("mass_labeling_provider_disabled");
  const pool = options.database ?? (await import("../db/client")).pool;
  await assertMassJevConsumerV1({
    api_key: options.provider_preflight?.api_key ?? process.env.TYPESAFE_API_KEY ?? "",
    enabled: process.env.NOISIA_JEV_PROVIDER_ENABLED !== "false",
    fetch_impl: options.provider_preflight?.fetch_impl,
  }).catch(async error=>{
    if(error instanceof JevAccessDenied){
      // Fail only unclaimed work. Never overwrite another worker's lease or
      // an ambiguous receipt with the result of an access probe.
      await pool.query(`UPDATE signal_labeling_runs r SET status='failed',error_code=$2,updated_at=now()
        WHERE r.id=$1 AND r.kind='mass_labeling' AND r.status IN ('queued','running')
          AND (r.lease_until IS NULL OR r.lease_until<now())
          AND EXISTS(SELECT FROM signal_labeler_versions WHERE id=r.labeler_version_id AND provider='typesafe')
          AND NOT EXISTS(SELECT FROM signal_labeling_calls WHERE run_id=r.id AND
            (status IN ('submitting','submitted','unknown') OR (raw_storage_key IS NOT NULL OR jev_checkpoint IS NOT NULL) AND NOT results_applied))`,
        [job.data.run_id,error.reason]);
    }
    throw error;
  });
  const run = (
    await pool.query<{ workspace_id: string; request_version: string }>(
      `SELECT run.workspace_id,labeler.identity#>>'{params,request_version}' request_version
       FROM signal_labeling_runs run JOIN signal_labeler_versions labeler ON labeler.id=run.labeler_version_id
       WHERE run.id=$1::uuid AND run.kind='mass_labeling'`,
      [job.data.run_id],
    )
  ).rows[0];
  if (
    !run ||
    !(await signalWorkspaceFeatureEnabledV1({
      queryable: pool,
      workspace_id: run.workspace_id,
      feature: "mass_labeling",
    }))
  )
    throw new Error("mass_labeling_not_enabled");
  const fast=run.request_version==="mass-labeling-jev-v2"&&!options.provider&&!options.store;
  if (!options.provider&&!fast) runtimeProvider ??= createTypesafeJevClientV1({ enabled: process.env.NOISIA_JEV_PROVIDER_ENABLED !== "false" });
  const outcome = await processMassLabelingProductPageV2({
    database: pool, run_id: job.data.run_id, drain: options.drain,
    store: options.store ?? createMassLabelingRuntimeStoreV1(pool, { product_v2: fast }),
    provider: fast ? await paced() : options.provider ?? runtimeProvider!,
  });
  return outcome;
}

/** The run whose next page is due: the least recently served workspace, that nobody holds, once the time it was left
 * with has come. A run left half-way by an earlier version of this worker is taken the same way, at the time that
 * version left it with. */
export const MASS_LABELING_NEXT_RUN_SQL_V1 = `SELECT run.id FROM signal_labeling_runs run
  JOIN signal_labeler_versions labeler ON labeler.id=run.labeler_version_id
  WHERE run.kind='mass_labeling' AND labeler.provider='typesafe' AND run.status IN('queued','running')
    AND NOT run.waiting_full_confirmation AND run.next_poll_at<=now()
    AND (run.lease_until IS NULL OR run.lease_until<now()) ORDER BY run.next_poll_at,run.updated_at,run.id LIMIT 1`;
/** How long a turn of the drainer keeps sending pages before it ends and starts again. */
export const MASS_LABELING_PAGES_TURN_MS_V1 = 5 * 60_000;
/** Whether the page just done leaves the run with more to send right away: it is still running and the page did work.
 * A page that was not taken, did nothing, or left the run paused, failed or complete ends the turn. */
export function massLabelingPageGoesOnV1(outcome: { status: string; roots?: number }) {
  return outcome.status === "running" && (outcome.roots ?? 0) > 0;
}
export function startMassLabelingJevDrainerV1(options: { job?: (job: { data: { run_id: string } }) => Promise<{ status: string; roots?: number }> } = {}) {
  const drain=new AbortController();
  let active: Promise<void> | undefined,closed=false;
  const tick = async () => {
    if (
      process.env.NOISIA_MASS_LABELING_ENABLED === "false"
    )
      return;
    const { pool } = await import("../db/client");
    if (
      !(
        await pool.query(
          "SELECT to_regclass('signal_mass_labeling_runs') IS NOT NULL ready",
        )
      ).rows[0]?.ready
    )
      return;
    await materializeMassLabelingProductMapV2({ database: pool }).catch(() => {
      console.warn("[mass-labeling] product map materialization unavailable");
    });
    await drainMassLabelingProductFinalizationV2({ database: pool }).catch(() => {
      console.warn("[mass-labeling] product completion unavailable");
    });
    const interrupted = (await pool.query<{ id: string }>(`SELECT run.id FROM signal_labeling_runs run
      JOIN signal_labeler_versions labeler ON labeler.id=run.labeler_version_id
      JOIN signal_processing_admissions admission ON admission.id=run.processing_admission_id
        AND admission.workspace_id=run.workspace_id AND admission.target_id=run.id
      WHERE labeler.provider='typesafe' AND labeler.identity#>>'{params,request_version}'='mass-labeling-jev-v2'
        AND run.kind='mass_labeling' AND run.status='failed' AND run.error_code='labeling_outcome_unknown'
        AND (run.lease_until IS NULL OR run.lease_until<now()) AND run.next_poll_at<=now()
        AND EXISTS(SELECT 1 FROM signal_labeling_calls receipt WHERE receipt.run_id=run.id AND receipt.status='unknown')
      ORDER BY run.updated_at LIMIT 1`)).rows;
    for (const run of interrupted) {
      try { await recoverMassLabelingJevReceiptsV1({ database: pool, run_id: run.id }); }
      catch { console.warn("[mass-labeling] stored receipt recovery unavailable"); }
      // Bounded storage-only reconciliation. An explicit native retry resumes
      // the same run after recovery, preserving its original smoke limit.
      await pool.query(`UPDATE signal_labeling_runs SET next_poll_at=now()+interval '10 minutes'
        WHERE id=$1 AND status='failed' AND error_code='labeling_outcome_unknown'
          AND EXISTS(SELECT 1 FROM signal_labeler_versions labeler
            JOIN signal_processing_admissions admission ON admission.id=signal_labeling_runs.processing_admission_id
              AND admission.workspace_id=signal_labeling_runs.workspace_id AND admission.target_id=signal_labeling_runs.id
            WHERE labeler.id=signal_labeling_runs.labeler_version_id AND labeler.provider='typesafe'
              AND labeler.identity#>>'{params,request_version}'='mass-labeling-jev-v2')`, [run.id]);
    }
    if (process.env.NOISIA_JEV_PROVIDER_ENABLED === "false") return;
    // Pages go one after another while a run has work: every call of a page is answered before the page ends, so the
    // next has nothing to wait for. After a while the turn ends, and the next one (on the next event loop turn) does the
    // closing work above again before it goes on.
    const until = Date.now() + MASS_LABELING_PAGES_TURN_MS_V1;
    for (;;) {
      const run = (await pool.query<{ id: string }>(MASS_LABELING_NEXT_RUN_SQL_V1)).rows[0];
      if (!run) return;
      if (closed) return;
      const job = { data:{run_id:run.id} };
      const outcome = await (options.job ? options.job(job) : signalMassLabelingJevJobV1(job,{drain:drain.signal}));
      if (closed || !massLabelingPageGoesOnV1(outcome)) return;
      if(Date.now()>=until){
        setImmediate(start);
        return;
      }
    }
  };
  const start = () => {
    if (!closed && !active)
      active = tick()
        .catch(() => console.warn("[mass-labeling] page unavailable"))
        .finally(() => {
          active = undefined;
        });
  };
  const timer = setInterval(start, 10_000);
  timer.unref?.();
  start();
  return {
    wake:start,
    async close() {
      closed=true;
      drain.abort();
      clearInterval(timer);
      if (active) await active;

    },
  };
}
