import { advanceSignalAutomaticProcessingV1 } from "@noisia/db";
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
 * It has a turn of its own: handing the answers of a real brand over to its extended map takes minutes, and the
 * requests of other brands must not wait for it. `NOISIA_AUTOMATIC_PROCESSING_ENABLED=false` turns it off for the whole
 * worker; the switch of each brand is in the database.
 */
export function startSignalAutomaticProcessingDrainerV1(options: {
  database?: Parameters<typeof advanceSignalAutomaticProcessingV1>[0]["database"]; interval_ms?: number;
  env?: Readonly<Record<string, string | undefined>>; advance?: typeof advanceSignalAutomaticProcessingV1 } = {}) {
  let active: Promise<void> | undefined;
  const tick = async () => {
    const env = options.env ?? process.env;
    if (env.NOISIA_AUTOMATIC_PROCESSING_ENABLED === "false") return;
    const database = options.database ?? (await import("../db/client")).pool;
    // Deployed before its migration: nothing to look at yet.
    if (!(await database.query<{ ready: boolean }>("SELECT to_regclass('signal_automatic_processing_steps') IS NOT NULL ready")).rows[0]?.ready) return;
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
  const timer = setInterval(start, options.interval_ms ?? 60_000);
  timer.unref?.();
  start();
  return { async close() { clearInterval(timer); if (active) await active; } };
}
