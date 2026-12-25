// Daily updates have at most a few thousand keys. Resolve the source
// list once, then seek each compound PK. Expanding the bulk view inside
// a lateral join made PostgreSQL scan a million old roots per lookup.
export const sourceIds = (kind: "map" | "attribute", target="$2") =>
  `array_prepend(${target}::uuid,coalesce((SELECT sources FROM signal_${kind}_layers
    WHERE workspace_id=$1 AND map_id=${target}),'{}'::uuid[]))`;

export function pointItems(roots: string, segments=false) {
  const ids=sourceIds("map");
  return `signal_map_items_v1 AS MATERIALIZED (
    SELECT DISTINCT ON (i.root_id) i.workspace_id,$2::uuid map_id,i.root_id,i.input_digest,i.map_id source_id
    FROM signal_mass_labeling_items i
    WHERE i.workspace_id=$1 AND i.map_id=ANY(${ids}) AND i.root_id=ANY(${roots}::uuid[])
    ORDER BY i.root_id,array_position(${ids},i.map_id) DESC
  )${segments ? `, signal_map_segments_v1 AS MATERIALIZED (
    SELECT i.workspace_id,i.map_id,i.root_id,s.conversation_segment
    FROM signal_map_items_v1 i JOIN LATERAL (
      SELECT conversation_segment FROM signal_mass_labeling_root_segments s
      WHERE s.workspace_id=$1 AND s.map_id=i.source_id AND s.root_id=i.root_id OFFSET 0
    ) s ON true
  )` : ""}`;
}

export function pointAttributes(roots: string, preserve=false) {
  const ids=sourceIds("attribute");
  return `signal_map_attributes_v1 AS MATERIALIZED (
    SELECT DISTINCT ON (a.root_id) a.workspace_id,$2::uuid map_id,a.root_id,a.country,a.country_source,a.category_focus
      ${preserve?",a.category_focus_probability":""}
    FROM signal_mass_labeling_root_attributes a
    WHERE a.workspace_id=$1 AND a.map_id=ANY(${ids}) AND a.root_id=ANY(${roots}::uuid[])
    ORDER BY a.root_id,array_position(${ids},a.map_id)
  )`;
}
