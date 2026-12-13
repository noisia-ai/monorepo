-- No corpus grants. These views can only see the numeric series already authorized
-- by Monitoring for the current transaction. Neither reads a stored relation.
SET lock_timeout = '5s';
DO $reader$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='noisia_agent_reader') THEN
    CREATE ROLE noisia_agent_reader NOLOGIN NOINHERIT NOCREATEDB NOCREATEROLE NOSUPERUSER NOBYPASSRLS;
  END IF;
  IF EXISTS (SELECT FROM pg_roles WHERE rolname='noisia_agent_reader'
    AND (rolcanlogin OR rolinherit OR rolcreatedb OR rolcreaterole OR rolsuper OR rolbypassrls OR rolreplication))
    OR EXISTS (SELECT FROM pg_auth_members WHERE member='noisia_agent_reader'::regrole) THEN
    RAISE EXCEPTION 'unexpected agent reader privileges';
  END IF;
END
$reader$;
ALTER ROLE noisia_agent_reader SET default_transaction_read_only = on;
GRANT USAGE ON SCHEMA public TO noisia_agent_reader;

CREATE OR REPLACE VIEW public.agent_monitoring_days WITH (security_barrier=true, security_invoker=true) AS
SELECT d.day, d.mentions, d.comments, d.roots
FROM jsonb_to_recordset(NULLIF(current_setting('noisia.monitoring_cut',true),'')::jsonb -> 'days')
  AS d(day date, mentions bigint, comments bigint, roots bigint)
WHERE NULLIF(current_setting('noisia.monitoring_scope',true),'') =
      (NULLIF(current_setting('noisia.monitoring_cut',true),'')::jsonb ->> 'scope');

CREATE OR REPLACE VIEW public.agent_monitoring_calendar WITH (security_barrier=true, security_invoker=true) AS
SELECT day, to_char(day,'YYYY-MM') AS month_key, extract(isodow FROM day)::integer AS weekday,
       mentions, comments, roots
FROM public.agent_monitoring_days;

REVOKE ALL ON TABLE public.agent_monitoring_days, public.agent_monitoring_calendar FROM PUBLIC;
DO $acl$
DECLARE api_role text;
BEGIN
  FOREACH api_role IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS (SELECT FROM pg_roles WHERE rolname=api_role) THEN
      EXECUTE format('REVOKE ALL ON TABLE public.agent_monitoring_days, public.agent_monitoring_calendar FROM %I',api_role);
    END IF;
  END LOOP;
END
$acl$;
GRANT SELECT ON public.agent_monitoring_days, public.agent_monitoring_calendar TO noisia_agent_reader;
-- The trusted runtime needs SET permission only, granted by its operator if it is not the owner.
GRANT noisia_agent_reader TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;
RESET lock_timeout;
