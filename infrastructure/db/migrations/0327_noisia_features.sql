-- Account defaults and explicit tenant exceptions. No billing limits.
CREATE TABLE IF NOT EXISTS public.noisia_features (
  organization_id uuid REFERENCES public.organizations(id),
  feature text NOT NULL CHECK (feature IN ('onboarding','questions','studies','connectors','search')),
  enabled boolean NOT NULL,
  UNIQUE NULLS NOT DISTINCT (organization_id,feature)
);
CREATE TABLE IF NOT EXISTS public.noisia_feature_changes (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_id uuid NOT NULL REFERENCES public.users(id),
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  organization_id uuid REFERENCES public.organizations(id),
  feature text NOT NULL,
  previous_value boolean,
  next_value boolean
);
ALTER TABLE public.noisia_features ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.noisia_feature_changes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.noisia_features FROM PUBLIC;
REVOKE ALL ON TABLE public.noisia_feature_changes FROM PUBLIC;
REVOKE ALL ON SEQUENCE public.noisia_feature_changes_id_seq FROM PUBLIC;
DO $$ DECLARE r text; BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
  IF EXISTS (SELECT FROM pg_roles WHERE rolname=r) THEN
   EXECUTE format('REVOKE ALL ON TABLE public.noisia_features FROM %I',r);
   EXECUTE format('REVOKE ALL ON TABLE public.noisia_feature_changes FROM %I',r);
   EXECUTE format('REVOKE ALL ON SEQUENCE public.noisia_feature_changes_id_seq FROM %I',r);
  END IF;
 END LOOP;
END $$;
