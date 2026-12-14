-- Independent revision for the operator registry. No mention text or actor data.
SET lock_timeout = '5s';
CREATE TABLE IF NOT EXISTS public.signal_registry_facets (
  workspace_id uuid PRIMARY KEY REFERENCES public.signal_workspaces(id) ON DELETE CASCADE,
  revision bigint NOT NULL DEFAULT 1,
  built_revision bigint NOT NULL DEFAULT 0,
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  facets jsonb,
  receipt jsonb,
  rights_digest text,
  CHECK (built_revision <= revision)
);
ALTER TABLE public.signal_registry_facets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.signal_registry_facets FROM PUBLIC;

-- Before classification only. No text, profiles or prepared assets are copied.
CREATE TABLE IF NOT EXISTS public.signal_import_root_facts (
  workspace_id uuid NOT NULL REFERENCES public.signal_registry_facets(workspace_id) ON DELETE CASCADE,
  root_id uuid NOT NULL,
  published_at timestamptz,
  lang text,
  platform text,
  metrics boolean NOT NULL,
  evidence boolean NOT NULL,
  text_valid boolean NOT NULL,
  population_hash bigint NOT NULL,
  PRIMARY KEY (workspace_id, root_id)
);
ALTER TABLE public.signal_import_root_facts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.signal_import_root_facts FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.dirty_registry_facets_v1() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public,pg_temp AS $body$
BEGIN
  IF TG_OP='UPDATE' THEN
    INSERT INTO public.signal_registry_facets AS f(workspace_id)
      SELECT workspace_id FROM old_rows WHERE workspace_id IS NOT NULL
      EXCEPT SELECT workspace_id FROM changed ORDER BY 1
    ON CONFLICT (workspace_id) DO UPDATE SET revision=f.revision+1,changed_at=clock_timestamp();
  END IF;
  INSERT INTO public.signal_registry_facets AS f(workspace_id)
    SELECT DISTINCT workspace_id FROM changed WHERE workspace_id IS NOT NULL ORDER BY 1
  ON CONFLICT (workspace_id) DO UPDATE SET revision=f.revision+1,changed_at=clock_timestamp();
  RETURN NULL;
END
$body$;
REVOKE ALL ON FUNCTION public.dirty_registry_facets_v1() FROM PUBLIC;

DO $install$
DECLARE r text; src text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS (SELECT FROM pg_roles WHERE rolname=r) THEN
      EXECUTE format('REVOKE ALL ON TABLE public.signal_registry_facets FROM %I',r);
      EXECUTE format('REVOKE ALL ON TABLE public.signal_import_root_facts FROM %I',r);
      EXECUTE format('REVOKE ALL ON FUNCTION public.dirty_registry_facets_v1() FROM %I',r);
    END IF;
  END LOOP;
  FOREACH src IN ARRAY ARRAY['mentions','signal_mention_attributions','signal_mention_governance_events',
                              'signal_mention_import_memberships','import_batches','data_sources','signal_acquisition_slots'] LOOP
    EXECUTE format('CREATE OR REPLACE TRIGGER registry_facets_insert AFTER INSERT ON public.%I
      REFERENCING NEW TABLE AS changed FOR EACH STATEMENT EXECUTE FUNCTION public.dirty_registry_facets_v1()',src);
    EXECUTE format('CREATE OR REPLACE TRIGGER registry_facets_update AFTER UPDATE ON public.%I
      REFERENCING OLD TABLE AS old_rows NEW TABLE AS changed FOR EACH STATEMENT EXECUTE FUNCTION public.dirty_registry_facets_v1()',src);
    EXECUTE format('CREATE OR REPLACE TRIGGER registry_facets_delete AFTER DELETE ON public.%I
      REFERENCING OLD TABLE AS changed FOR EACH STATEMENT EXECUTE FUNCTION public.dirty_registry_facets_v1()',src);
  END LOOP;
END
$install$;

INSERT INTO public.signal_registry_facets (workspace_id)
  SELECT w.id FROM public.signal_workspaces w
  WHERE EXISTS (SELECT FROM public.mentions m WHERE m.workspace_id=w.id)
  ORDER BY w.id ON CONFLICT DO NOTHING;
RESET lock_timeout;
