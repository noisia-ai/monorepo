-- Same rows as 0419 without a set-returning function. A map reader forbids
-- expanding arrays inside its per-mention plan, and the map table already
-- resolves the inherited sources, as signal_map_sources_v1 does.
SET lock_timeout='5s';
CREATE OR REPLACE VIEW public.signal_map_attributes_v1 WITH (security_invoker=true) AS
 SELECT s.workspace_id,s.map_id,a.root_id,a.country,a.country_source,a.category_focus,a.category_focus_probability
 FROM (
  SELECT workspace_id,id map_id,id source_id,'{}'::uuid[] nearer FROM public.signal_mass_labeling_maps
  UNION ALL
  SELECT l.workspace_id,l.map_id,p.id,array_prepend(l.map_id,l.sources[1:array_position(l.sources,p.id)-1])
  FROM public.signal_attribute_layers l
  JOIN public.signal_mass_labeling_maps p ON p.workspace_id=l.workspace_id AND p.id=ANY(l.sources)
 ) s
 JOIN public.signal_mass_labeling_root_attributes a ON a.workspace_id=s.workspace_id AND a.map_id=s.source_id
 WHERE NOT EXISTS(SELECT FROM public.signal_mass_labeling_root_attributes newer
  WHERE newer.map_id=ANY(s.nearer) AND newer.root_id=a.root_id);
RESET lock_timeout;
