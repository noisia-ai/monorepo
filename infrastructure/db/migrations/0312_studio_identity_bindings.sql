-- One authenticated subject per account. Existing accounts bind on verified sign-in.
CREATE TABLE IF NOT EXISTS public.studio_identity_bindings (
  user_id uuid PRIMARY KEY REFERENCES public.users(id),
  issuer text NOT NULL CHECK (btrim(issuer) <> ''),
  subject text NOT NULL CHECK (btrim(subject) <> ''),
  bound_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (issuer, subject)
);
CREATE TABLE IF NOT EXISTS public.studio_admin_bootstrap (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  closed_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.studio_identity_bindings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.studio_admin_bootstrap ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.studio_identity_bindings FROM PUBLIC;
REVOKE ALL ON TABLE public.studio_admin_bootstrap FROM PUBLIC;
DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON TABLE public.studio_identity_bindings FROM %I', r);
      EXECUTE format('REVOKE ALL ON TABLE public.studio_admin_bootstrap FROM %I', r);
    END IF;
  END LOOP;
END $$;

-- A demotion or suspension must never reopen the first-administrator path.
CREATE OR REPLACE FUNCTION public.close_studio_admin_bootstrap_v1() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  INSERT INTO public.studio_admin_bootstrap(singleton) VALUES (true) ON CONFLICT DO NOTHING;
  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION public.close_studio_admin_bootstrap_v1() FROM PUBLIC;
CREATE OR REPLACE TRIGGER close_studio_admin_bootstrap
AFTER INSERT OR UPDATE OF primary_role ON public.users
FOR EACH ROW WHEN (NEW.primary_role IN ('noisia_admin','founder','admin','kam'))
EXECUTE FUNCTION public.close_studio_admin_bootstrap_v1();

INSERT INTO public.studio_admin_bootstrap(singleton)
SELECT true WHERE EXISTS (SELECT FROM public.users WHERE primary_role IN ('noisia_admin','founder','admin','kam'))
ON CONFLICT DO NOTHING;
