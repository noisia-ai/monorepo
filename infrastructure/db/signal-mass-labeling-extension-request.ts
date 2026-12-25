import { extendMassLabelingMapV1, type MassLabelingMapExtensionV1 } from "./signal-mass-labeling-extension";
import { enableMassLabelingProductV2, loadMassLabelingProductStatusV2, requestMassLabelingProductV2 } from "./signal-mass-labeling-product";
import type { LabelingDatabaseV1 } from "./signal-mention-facets";
import { SIGNAL_UNESTIMATED_CEILING_MICRO_USD_V1, signalAutomaticCeilingMicroUsdV1 } from "./signal-spend-ceiling";

/**
 * «Add the load to the map», in one step: the brand's map is extended to the corpus it has today, and the mentions
 * the load brought are sent to be classified. Nobody has to come back for the second half.
 *
 * What follows runs by itself, as it does for a first map: the first thousand are measured, the rest go on, and when
 * the classification is complete the extended map takes the place of the one the brand is served from. Until then the
 * brand keeps being served from the map before.
 *
 * Asking again finds what was done: the extension already made, and its classification already asked for.
 */
export type MassLabelingExtensionRequestV2 = { contract_version: "mass-labeling-extension-request-v2";
  map_id: string; extends_map_id: string; family_map_id: string; root_count: number; extension: MassLabelingMapExtensionV1;
  /** `requested`: the new mentions were sent to be classified now. `already_requested`: they had been. `nothing_to_classify`:
   * every mention of the extended map came classified, so no pass is made. */
  classification: "requested" | "already_requested" | "nothing_to_classify";
  /** What classifying the new mentions is estimated to cost, and the ceiling the server set for it: the pass pauses
   * there and goes on with one click. Null when nothing is classified, or when it had been asked before. */
  estimated_micro_usd: number | null; cap_micro_usd: number | null };

export async function requestMassLabelingExtensionV2(args: { target_revision?:string; database: LabelingDatabaseV1; workspace_id: string; actor_user_id: string;
  /** The key of this attempt, as for any classification. */
  idempotency_key: string; provider_available: boolean;
  /** A ceiling of the caller's. Without it the server sets its own from the estimate. */
  cap_micro_usd?: number;
  /** The steps it chains. They are the product's own; a test passes others in their place. */
  parts?: { extend?: typeof extendMassLabelingMapV1; status?: typeof loadMassLabelingProductStatusV2; enable?: typeof enableMassLabelingProductV2;
    request?: typeof requestMassLabelingProductV2 } }): Promise<MassLabelingExtensionRequestV2> {
  const extend = args.parts?.extend ?? extendMassLabelingMapV1, status = args.parts?.status ?? loadMassLabelingProductStatusV2,
    enable = args.parts?.enable ?? enableMassLabelingProductV2, request = args.parts?.request ?? requestMassLabelingProductV2;
  const access = { database: args.database, workspace_id: args.workspace_id, actor_user_id: args.actor_user_id };
  const made = await extend({...access,target_revision:args.target_revision});
  const base = { contract_version: "mass-labeling-extension-request-v2" as const, map_id: made.map_id, extends_map_id: made.extends_map_id,
    family_map_id: made.family_map_id, root_count: made.root_count, extension: made.extension };
  if (made.extension.classification.pending < 1) return { ...base, classification: "nothing_to_classify", estimated_micro_usd: null, cap_micro_usd: null };
  const now = await status(access);
  // A pass was already asked for on the extension (this is a second click, or a retry after a lost answer).
  if (now.map?.id === made.map_id && now.run) return { ...base, classification: "already_requested", estimated_micro_usd: null, cap_micro_usd: null };
  const estimated = now.map?.id === made.map_id ? now.estimated_micro_usd : null;
  // The person saw the estimate and asked. The ceiling is the server's, the same rule as for a first map.
  const cap_micro_usd = args.cap_micro_usd ?? (estimated === null || estimated <= 0 ? SIGNAL_UNESTIMATED_CEILING_MICRO_USD_V1 : signalAutomaticCeilingMicroUsdV1(estimated));
  await enable({ ...access, cap_micro_usd });
  await request({ ...access, map_id: made.map_id, idempotency_key: args.idempotency_key, cap_micro_usd, provider_available: args.provider_available });
  return { ...base, classification: "requested", estimated_micro_usd: estimated, cap_micro_usd };
}
