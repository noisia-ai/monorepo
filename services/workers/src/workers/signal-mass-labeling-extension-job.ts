import { runMassLabelingExtensionRequestV2 } from "@noisia/db";
import { startSignalAutomaticProcessingDrainerV1 } from "./signal-automatic-processing-job";

/** The worker sends what is asked for: it says the provider is there when its own key and switch say so. */
export function massLabelingExtensionProviderAvailableV2(env: Readonly<Record<string, string | undefined>> = process.env) {
  return env.NOISIA_MASS_LABELING_ENABLED !== "false" && env.NOISIA_JEV_PROVIDER_ENABLED !== "false" && Boolean(env.TYPESAFE_API_KEY?.trim());
}

/**
 * «Add the load to the map», done here. A request left on the web waits in `signal_mass_labeling_extension_requests`;
 * this takes them one at a time, oldest first, extends the map and asks for the classification of what is new.
 * It has its own turn, apart from the one that classifies: extending a large map takes long, and a classification
 * already running must not wait for it.
 *
 * With it starts the turn that leaves those requests by itself when new mentions arrive (`automatic`): the two are one
 * job seen from the worker, a load that ends up on the map. A caller that passes its own database or its own `run`
 * (a test) gets only what it passes, unless it asks for the other too.
 */
export function startMassLabelingExtensionDrainerV2(options: {
  database?: Parameters<typeof runMassLabelingExtensionRequestV2>[0]["database"]; interval_ms?: number;
  run?: typeof runMassLabelingExtensionRequestV2;
  automatic?: false | Parameters<typeof startSignalAutomaticProcessingDrainerV1>[0] } = {}) {
  let active: Promise<void> | undefined;
  const tick = async () => {
    if (process.env.NOISIA_MASS_LABELING_ENABLED === "false") return;
    const database = options.database ?? (await import("../db/client")).pool;
    if (!(await database.query<{ ready: boolean }>("SELECT to_regclass('signal_mass_labeling_extension_requests') IS NOT NULL ready")).rows[0]?.ready) return;
    // Every request that waits, one after another. A request that fails keeps its reason on its row and does not
    // stop the next.
    for (;;) {
      const outcome = await (options.run ?? runMassLabelingExtensionRequestV2)({ database, provider_available: massLabelingExtensionProviderAvailableV2() });
      if (outcome.status === "idle") return;
      console.log(`[mass-labeling] load request ${outcome.request_id} ${outcome.status}${outcome.error_code ? `: ${outcome.error_code}` : ""}`);
    }
  };
  const start = () => {
    if (!active) active = tick().catch(() => console.warn("[mass-labeling] load request unavailable")).finally(() => { active = undefined; });
  };
  const timer = setInterval(start, options.interval_ms ?? 10_000);
  timer.unref?.();
  start();
  const automatic = options.automatic === false || options.automatic === undefined && (options.database || options.run) ? null
    : startSignalAutomaticProcessingDrainerV1(options.automatic ?? {});
  return { async close() { clearInterval(timer); await automatic?.close(); if (active) await active; } };
}
