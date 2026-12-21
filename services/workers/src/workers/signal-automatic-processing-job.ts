import { advanceSignalAutomaticProcessingV1, carryOwedSignalListeningAnswersV1 } from "@noisia/db";
import { samplePipelineStages } from "@noisia/db/signal-pipeline-stage-timings";
import { SIGNAL_WORKSPACE_EMBEDDING_PROFILE_V1 } from "@noisia/query-engine";

/** What this worker can send today, by its own keys and switches. A step whose provider is off waits for it. */
export function signalAutomaticProcessingAvailableV1(env: Readonly<Record<string, string | undefined>> = process.env) {
  const judge = env.NOISIA_JEV_PROVIDER_ENABLED !== "false" && Boolean(env.TYPESAFE_API_KEY?.trim());
  return { vectors: env.NOISIA_WORKSPACE_EMBEDDINGS_PROVIDER_ENABLED === "true" && Boolean(env.VOYAGE_API_KEY?.trim()),
    classification: env.NOISIA_MASS_LABELING_ENABLED !== "false" && judge,
    listening: env.NOISIA_SIGNAL_LISTENING_ENABLED === "true" && judge };
}

/**
 * New mentions processed without anyone asking: every minute it looks at the brands whose corpus moved (a file was
 * imported, a connector brought mentions) and starts the next step of each: the vectors of what is new, the load added
 * to the map and classified, the listening questions asked of it. It only starts steps; each one is done by the worker
 * that already does it when a person asks, under the ceiling the server sets and with the same receipt.
 *
 * The same turn hands over, to a map that began to be served, the answers its mentions already had. It has a turn of
 * its own for that: for a real brand it takes minutes, and the requests of other brands must not wait for it. `NOISIA_AUTOMATIC_PROCESSING_ENABLED=false` turns it off for the whole
 * worker; the switch of each brand is in the database.
 */
export function startSignalAutomaticProcessingDrainerV1(options: {
  database?: Parameters<typeof advanceSignalAutomaticProcessingV1>[0]["database"]; interval_ms?: number;
  env?: Readonly<Record<string, string | undefined>>; advance?: typeof advanceSignalAutomaticProcessingV1;
  carry?: typeof carryOwedSignalListeningAnswersV1 } = {}) {
  let active: Promise<void> | undefined;
  const tick = async () => {
    const env = options.env ?? process.env;
    // Off means untouched: with the worker's switch off nothing is looked at, and a brand whose own switch is off is
    // left out of both parts of the turn.
    if (env.NOISIA_AUTOMATIC_PROCESSING_ENABLED === "false") return;
    const database = options.database ?? (await import("../db/client")).pool;
    // Deployed before its migration: nothing to look at yet.
    if (!(await database.query<{ ready: boolean }>("SELECT to_regclass('signal_automatic_processing_steps') IS NOT NULL ready")).rows[0]?.ready) return;
    // First, a map that began to be served gets the answers its mentions already had, so what the screens say is left
    // to ask is only what the load brought. It asks nothing of a provider. If it breaks, the rest of the turn goes on:
    // a pass hands over by itself before it reads anything.
    try {
      for (const brand of await (options.carry ?? carryOwedSignalListeningAnswersV1)({ database })) {
        if (brand.status === "carried" || brand.status === "failed") console.log(`[listening-carry] ${brand.status} ${brand.answers_carried} answers workspace ${brand.workspace_id}`);
      }
    } catch { console.warn("[listening-carry] turn unavailable"); }
    const steps = await (options.advance ?? advanceSignalAutomaticProcessingV1)({ database, embedding_profile: SIGNAL_WORKSPACE_EMBEDDING_PROFILE_V1,
      available: signalAutomaticProcessingAvailableV1(env) });
    for (const step of steps) {
      // What waits is looked at again next minute; saying so every minute would only fill the log.
      if (step.outcome !== "waiting") console.log(`[automatic-processing] ${step.step} ${step.outcome}${step.code ? `: ${step.code}` : ""} workspace ${step.workspace_id}`);
    }
  };
  const start = () => {
    if (!active) active = tick().catch(() => console.warn("[automatic-processing] turn unavailable")).finally(() => { active = undefined; });
  };
  // Sampling stays independent of the automatic spending switch and slow turns.
  let sampling:Promise<void>|undefined;
  const sample=()=>{
    if(sampling)return;
    const env = options.env ?? process.env;
    const deliveryEnabled = Boolean(env.POSTHOG_KEY?.trim() && env.POSTHOG_HOST?.trim());
    sampling=(async()=>samplePipelineStages(options.database??(await import("../db/client")).pool,deliveryEnabled))()
      .catch(()=>console.warn("[pipeline] sampling unavailable")).finally(()=>{sampling=undefined;});
  };
  const sampler=setInterval(sample,15000);
  sampler.unref();
  const timer = setInterval(start, options.interval_ms ?? 60_000);
  timer.unref?.();
  start();
  return { async close() { clearInterval(timer); clearInterval(sampler); await sampling; if (active) await active; } };
}
