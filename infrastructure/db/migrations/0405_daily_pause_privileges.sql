SET lock_timeout = '5s';

REVOKE EXECUTE ON FUNCTION public.signal_close_daily_pause(),
  public.signal_close_superseded_daily_pause() FROM PUBLIC;
DO $$
DECLARE principal text;
BEGIN
  FOR principal IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated') LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION public.signal_close_daily_pause(),
      public.signal_close_superseded_daily_pause() FROM %I',principal);
  END LOOP;
END $$;
RESET lock_timeout;
