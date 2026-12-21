-- Same per-workspace revision, RLS and grants as the registry. No mention text.
SET lock_timeout='5s';
ALTER TABLE public.signal_registry_facets
  ADD COLUMN IF NOT EXISTS readiness jsonb,
  ADD COLUMN IF NOT EXISTS readiness_revision bigint,
  ADD COLUMN IF NOT EXISTS readiness_until timestamptz,
  ADD COLUMN IF NOT EXISTS root_dates jsonb;
ALTER TABLE public.signal_registry_facets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.signal_registry_facets FROM PUBLIC;
DO $install$
DECLARE src text; r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS (SELECT FROM pg_roles WHERE rolname=r) THEN
      EXECUTE format('REVOKE ALL ON TABLE public.signal_registry_facets FROM %I',r);
    END IF;
  END LOOP;
  -- 0319 already tracks roots, batches, memberships, sources and attributions.
  FOREACH src IN ARRAY ARRAY['signal_provider_mention_observations','signal_provenance_policy_bindings',
      'signal_retention_policies','signal_licensing_policies','signal_licensing_policy_usages'] LOOP
    EXECUTE format('CREATE OR REPLACE TRIGGER registry_facets_insert AFTER INSERT ON public.%I
      REFERENCING NEW TABLE AS changed FOR EACH STATEMENT EXECUTE FUNCTION public.dirty_registry_facets_v1()',src);
    EXECUTE format('CREATE OR REPLACE TRIGGER registry_facets_update AFTER UPDATE ON public.%I
      REFERENCING OLD TABLE AS old_rows NEW TABLE AS changed FOR EACH STATEMENT EXECUTE FUNCTION public.dirty_registry_facets_v1()',src);
    EXECUTE format('CREATE OR REPLACE TRIGGER registry_facets_delete AFTER DELETE ON public.%I
      REFERENCING OLD TABLE AS changed FOR EACH STATEMENT EXECUTE FUNCTION public.dirty_registry_facets_v1()',src);
  END LOOP;
END
$install$;
UPDATE public.signal_registry_facets SET revision=revision+1,changed_at=clock_timestamp()
  WHERE built_revision=revision AND readiness IS NULL;
RESET lock_timeout;
