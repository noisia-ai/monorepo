import { persistTbSignalObservations as persist, type PersistTbSignalObservationsArgs } from "@noisia/db/studio-tb-observations";

export {
  type PersistTbSignalObservationsArgs,
  type LiveIntelligenceFindingLink,
  type TbObservationContext,
  type TbFindingObservationRow,
  type TbCanonicalSignalDraft,
  type TbSignalObservationDraft,
  buildTbCanonicalSignalDraft,
  buildTbSignalObservationDraft,
  buildLiveIntelligenceFindingLink,
  getTbObservationConflictTarget,
  buildTbSemanticKey
} from "@noisia/db/studio-tb-observations";

export async function persistTbSignalObservations(args: PersistTbSignalObservationsArgs) {
  const { pool } = await import("@/lib/db");
  return persist(pool, args);
}
