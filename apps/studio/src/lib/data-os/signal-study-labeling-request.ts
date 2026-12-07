import { z } from "zod";

export const studyLabelingRequestSchemaV2 = z.discriminatedUnion("action", [
  z.object({ action: z.literal("start"), map_id: z.string().uuid(), idempotency_key: z.string().uuid(),
    // Nobody types it: without one the server sets the ceiling at three times the estimate.
    cap_micro_usd: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).optional() }).strict(),
  z.object({ action: z.literal("continue"), run_id: z.string().uuid(), idempotency_key: z.string().uuid() }).strict(),
  z.object({ action: z.literal("retry"), run_id: z.string().uuid(), idempotency_key: z.string().uuid() }).strict(),
  // Adds the load that arrived to the map the brand is served from, and classifies only what is new. It names no map and
  // no ceiling: the server takes the brand's own map and sets the ceiling from the estimate.
  z.object({ action: z.literal("add_load"), idempotency_key: z.string().uuid() }).strict()
]);

/** Studio advertises worker availability. The sending worker owns its credentials. */
export function studyLabelingProviderAvailableV2(env: Readonly<Record<string, string | undefined>> = process.env) {
  if (env.NOISIA_JEV_PROVIDER_ENABLED === "false") return false;
  if (env.NOISIA_JEV_PROVIDER_ENABLED === "true") return true;
  return env.NOISIA_JEV_PROVIDER_ENABLED === undefined && Boolean(env.TYPESAFE_API_KEY?.trim());
}
