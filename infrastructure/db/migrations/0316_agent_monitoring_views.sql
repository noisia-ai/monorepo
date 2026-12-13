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
-- PostgreSQL privileges are additive. A direct REVOKE cannot override PUBLIC.
-- Existing explicit grants are preserved. Before application, inventory service
-- logins relying only on the implicit public schema grant (see release notes).
GRANT USAGE ON SCHEMA public TO CURRENT_USER;
-- Auditor, 13-dic: every existing role except the reader keeps the access it has
-- today. The implicit PUBLIC grant becomes an explicit grant before it is withdrawn,
-- so platform logins (authenticator, pgbouncer, storage, auth, realtime) are unchanged.
DO $preserve$
DECLARE r record;
BEGIN
  FOR r IN SELECT rolname FROM pg_roles
    WHERE rolname <> 'noisia_agent_reader' AND rolname NOT LIKE 'pg\_%' AND NOT rolsuper
      AND has_schema_privilege(oid, 'public', 'USAGE')
  LOOP
    EXECUTE format('GRANT USAGE ON SCHEMA public TO %I', r.rolname);
  END LOOP;
END
$preserve$;
REVOKE USAGE ON SCHEMA public FROM PUBLIC;
REVOKE ALL ON SCHEMA public FROM noisia_agent_reader;
CREATE SCHEMA IF NOT EXISTS agent_read;
REVOKE ALL ON SCHEMA agent_read FROM PUBLIC, noisia_agent_reader;
GRANT USAGE ON SCHEMA agent_read TO noisia_agent_reader;
DO $scope$
BEGIN
  IF has_schema_privilege('noisia_agent_reader','public','USAGE')
    OR has_schema_privilege('noisia_agent_reader','public','CREATE')
    OR has_schema_privilege('noisia_agent_reader','agent_read','CREATE') THEN
    RAISE EXCEPTION 'unexpected agent schema privileges';
  END IF;
END
$scope$;

CREATE OR REPLACE VIEW agent_read.agent_monitoring_days WITH (security_barrier=true, security_invoker=true) AS
SELECT d.day, d.mentions, d.comments, d.roots
FROM jsonb_to_recordset(NULLIF(current_setting('noisia.monitoring_cut',true),'')::jsonb -> 'days')
  AS d(day date, mentions bigint, comments bigint, roots bigint)
WHERE NULLIF(current_setting('noisia.monitoring_scope',true),'') =
      (NULLIF(current_setting('noisia.monitoring_cut',true),'')::jsonb ->> 'scope');

CREATE OR REPLACE VIEW agent_read.agent_monitoring_calendar WITH (security_barrier=true, security_invoker=true) AS
SELECT day, to_char(day,'YYYY-MM') AS month_key, extract(isodow FROM day)::integer AS weekday,
       mentions, comments, roots
FROM agent_read.agent_monitoring_days;

REVOKE ALL ON TABLE agent_read.agent_monitoring_days, agent_read.agent_monitoring_calendar FROM PUBLIC;
DO $acl$
DECLARE api_role text;
BEGIN
  FOREACH api_role IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS (SELECT FROM pg_roles WHERE rolname=api_role) THEN
      EXECUTE format('REVOKE ALL ON SCHEMA agent_read FROM %I',api_role);
      EXECUTE format('REVOKE ALL ON TABLE agent_read.agent_monitoring_days, agent_read.agent_monitoring_calendar FROM %I',api_role);
    END IF;
  END LOOP;
END
$acl$;
GRANT SELECT ON agent_read.agent_monitoring_days, agent_read.agent_monitoring_calendar TO noisia_agent_reader;
-- The trusted runtime needs SET permission only, granted by its operator if it is not the owner.
GRANT noisia_agent_reader TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;
RESET lock_timeout;
