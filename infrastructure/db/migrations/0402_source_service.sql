-- Dedicated internal identity. No administrator role, invitation or login.
SET lock_timeout='5s';
INSERT INTO public.users(id,email,full_name,user_type,primary_role,status)
VALUES ('00000000-0000-4000-8000-000000000844','sources-service@example.invalid','Fuentes','noisia_internal','source_service','active');
ALTER TABLE public.studio_identity_bindings ADD CONSTRAINT source_service_no_identity
  CHECK (user_id <> '00000000-0000-4000-8000-000000000844');
ALTER TABLE public.users ADD CONSTRAINT source_service_no_login CHECK (
  id <> '00000000-0000-4000-8000-000000000844' OR
  (last_login_at IS NULL AND primary_role='source_service' AND user_type='noisia_internal' AND email='sources-service@example.invalid')
);
CREATE TABLE public.signal_source_limits (
  organization_id uuid PRIMARY KEY REFERENCES public.organizations(id),
  version uuid NOT NULL DEFAULT gen_random_uuid(),
  cap_micro_usd bigint NOT NULL CHECK(cap_micro_usd BETWEEN 1 AND 200000000),
  updated_by uuid NOT NULL REFERENCES public.users(id),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.signal_source_plans ADD COLUMN grants integer NOT NULL DEFAULT 1 CHECK(grants>0),
  ADD COLUMN resume_version integer NOT NULL DEFAULT 1;
ALTER TABLE public.signal_source_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.signal_source_limits FROM PUBLIC;
DO $$ DECLARE r text; BEGIN
  FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS (SELECT FROM pg_roles WHERE rolname=r) THEN
      EXECUTE format('REVOKE ALL ON TABLE public.signal_source_limits FROM %I',r);
    END IF;
  END LOOP;
END $$;

-- Register before the upload so partial writes are collected as well.
CREATE TABLE public.signal_monid_outputs (
  attempt_id uuid PRIMARY KEY REFERENCES public.signal_connector_attempts(id),
  sha256 text NOT NULL CHECK (sha256 ~ '^sha256:[a-f0-9]{64}$'),
  size_bytes bigint NOT NULL CHECK (size_bytes > 0),
  expires_at timestamptz NOT NULL,
  next_check timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.signal_monid_outputs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.signal_monid_outputs FROM PUBLIC;
DO $$ DECLARE r text; BEGIN
  FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS (SELECT FROM pg_roles WHERE rolname=r) THEN
      EXECUTE format('REVOKE ALL ON TABLE public.signal_monid_outputs FROM %I',r);
    END IF;
  END LOOP;
END $$;
RESET lock_timeout;
