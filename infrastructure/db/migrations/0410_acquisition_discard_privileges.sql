SET lock_timeout = '5s';

ALTER FUNCTION public.guard_signal_acquisition_discard_v1() SET search_path = public, pg_temp;
REVOKE ALL ON FUNCTION public.guard_signal_acquisition_discard_v1() FROM PUBLIC;
-- Local Postgres installations need not include the Supabase API roles.
DO $$
DECLARE principal text;
BEGIN
  FOR principal IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated') LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.guard_signal_acquisition_discard_v1() FROM %I',principal);
  END LOOP;
END $$;

RESET lock_timeout;
