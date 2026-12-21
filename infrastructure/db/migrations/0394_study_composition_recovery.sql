-- Internal state only. Never include this metadata in the frozen client edition.
SET lock_timeout='5s';
ALTER TABLE public.study_agent_units
  ADD COLUMN degraded boolean NOT NULL DEFAULT false,
  ADD COLUMN pending text[] NOT NULL DEFAULT '{}',
  ADD COLUMN profile_version integer CHECK (profile_version > 0),
  ADD COLUMN sandbox_mode text CHECK (sandbox_mode IN ('tools','mount')),
  ADD COLUMN context_bytes bigint NOT NULL DEFAULT 0 CHECK(context_bytes>=0);
ALTER TABLE public.study_spec_revisions
  ADD COLUMN degraded boolean NOT NULL DEFAULT false,
  ADD COLUMN pending text[] NOT NULL DEFAULT '{}',
  ADD COLUMN authorship jsonb NOT NULL DEFAULT '{}' CHECK(jsonb_typeof(authorship)='object'),
  ADD COLUMN suggestions jsonb NOT NULL DEFAULT '[]' CHECK(jsonb_typeof(suggestions)='array');
ALTER TABLE public.study_agent_units ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.study_spec_revisions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.study_agent_units, public.study_spec_revisions FROM PUBLIC;
DO $$ DECLARE r text; BEGIN
  FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS (SELECT FROM pg_roles WHERE rolname=r) THEN
      EXECUTE format('REVOKE ALL ON TABLE public.study_agent_units, public.study_spec_revisions FROM %I',r);
    END IF;
  END LOOP;
END $$;
RESET lock_timeout;
