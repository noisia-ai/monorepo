import type { PoolClient } from "pg";
import { studioMap } from "../signal-workspace-topics-serving";

// The projection owns today's licenses. The study owns the population.
// Only follow map metadata, never memberships or the full root inventory.
// UNION also terminates on a malformed cycle.
export async function studyMapReady(db:PoolClient,workspace:string,base:string,current:string|null) {
  if (!current) return false;
  if (current!==base) {
    const chain=await db.query(`WITH RECURSIVE ancestors AS (
      SELECT id,extends_map_id,coalesce(family_map_id,id) family
      FROM signal_mass_labeling_maps WHERE workspace_id=$1 AND id=$2
      UNION
      SELECT m.id,m.extends_map_id,a.family FROM ancestors a
      JOIN signal_mass_labeling_maps m ON m.workspace_id=$1 AND m.id=a.extends_map_id
        AND coalesce(m.family_map_id,m.id)=a.family
      WHERE a.id<>$3
    ) SELECT FROM ancestors WHERE id=$3`,[workspace,current,base]);
    if (!chain.rowCount) throw Error("mapa_reemplazado");
  }
  return !!await studioMap(db,workspace,current);
}
