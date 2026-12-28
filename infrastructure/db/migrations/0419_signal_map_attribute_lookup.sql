-- Resolve the attribute lineage first, then seek the mention.
-- The former UNION ALL kept its inherited branch opaque to the planner. A join
-- on root_id could not enter it, so each mention read every stored attribute
-- again. Same columns, same rows and same nearest-map rule.
SET lock_timeout='5s';
CREATE OR REPLACE VIEW public.signal_map_attributes_v1 WITH (security_invoker=true) AS
 SELECT s.workspace_id,s.map_id,a.root_id,a.country,a.country_source,a.category_focus,a.category_focus_probability
 FROM (
  SELECT workspace_id,id map_id,id source_id,'{}'::uuid[] nearer FROM public.signal_mass_labeling_maps
  UNION ALL
  SELECT l.workspace_id,l.map_id,x.id,array_prepend(l.map_id,l.sources[1:x.place::int-1])
  FROM public.signal_attribute_layers l CROSS JOIN LATERAL unnest(l.sources) WITH ORDINALITY x(id,place)
 ) s
 JOIN public.signal_mass_labeling_root_attributes a ON a.workspace_id=s.workspace_id AND a.map_id=s.source_id
 WHERE NOT EXISTS(SELECT FROM public.signal_mass_labeling_root_attributes newer
  WHERE newer.map_id=ANY(s.nearer) AND newer.root_id=a.root_id);
REVOKE ALL ON TABLE public.signal_map_attributes_v1 FROM PUBLIC;
DO $$ DECLARE r text; BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
  IF EXISTS(SELECT FROM pg_roles WHERE rolname=r) THEN
   EXECUTE format('REVOKE ALL ON TABLE public.signal_map_attributes_v1 FROM %I',r);
  END IF;
 END LOOP;
END $$;
RESET lock_timeout;
