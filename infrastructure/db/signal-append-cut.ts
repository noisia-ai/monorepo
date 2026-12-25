// Both ends of the interval are written by 0411 while holding the input
// state row. A missing checkpoint, a gap or a non-additive revision closes
// it. The caller must still check the actual preparation and policy expiry.
export function appendCovers(state:string, revision:string) {
  return `coalesce((to_jsonb(${state})->>'append_through')::bigint=${state}.input_revision
    AND ${revision} BETWEEN (to_jsonb(${state})->>'append_from')::bigint AND ${state}.input_revision,false)`;
}

// A newer published or in-progress map is never replaced by its ancestor.
export function liveExtension(state:string,map:string) {
  return `(${map}.extends_map_id IS NOT NULL AND ${appendCovers(state,map+".input_revision")}
    AND NOT EXISTS (SELECT FROM signal_mass_labeling_maps later WHERE later.workspace_id=${map}.workspace_id
      AND later.family_map_id=${map}.family_map_id AND later.input_revision>${map}.input_revision))`;
}
