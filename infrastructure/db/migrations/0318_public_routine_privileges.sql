-- No public RPCs. Studio and the worker use a direct PostgreSQL connection.
-- Keep owners and existing explicit backend grants (including service_role).
-- Include overloads, procedures and extensions installed in the exposed schema.
-- No change to routines in provider schemas or to table/RLS policies.
SET lock_timeout = '5s';
DO $acl$
DECLARE
  api_role text;
  open_count integer;
BEGIN
  SELECT count(*) INTO open_count FROM pg_proc p
  WHERE p.pronamespace = 'public'::regnamespace AND EXISTS (
    SELECT FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
    LEFT JOIN pg_roles r ON r.oid=a.grantee
    WHERE a.privilege_type='EXECUTE' AND (a.grantee=0 OR r.rolname IN ('anon','authenticated'))
  );
  RAISE NOTICE 'Public routines with API grants before revocation: %', open_count;

  REVOKE EXECUTE ON ALL ROUTINES IN SCHEMA public FROM PUBLIC;
  -- A schema-local default cannot subtract PostgreSQL's global PUBLIC default.
  -- Both levels are necessary for the role that runs numbered migrations.
  ALTER DEFAULT PRIVILEGES REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
  FOREACH api_role IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS (SELECT FROM pg_roles WHERE rolname=api_role) THEN
      EXECUTE format('REVOKE EXECUTE ON ALL ROUTINES IN SCHEMA public FROM %I', api_role);
      EXECUTE format('ALTER DEFAULT PRIVILEGES REVOKE EXECUTE ON FUNCTIONS FROM %I', api_role);
      EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM %I', api_role);
    END IF;
  END LOOP;
  -- Abort atomically on inherited grants or insufficient ownership.
  IF EXISTS (
    SELECT FROM pg_proc p WHERE p.pronamespace='public'::regnamespace AND (
      EXISTS (SELECT FROM aclexplode(coalesce(p.proacl, acldefault('f',p.proowner))) a
              WHERE a.grantee=0 AND a.privilege_type='EXECUTE')
      OR EXISTS (SELECT FROM pg_roles r WHERE r.rolname IN ('anon','authenticated')
              AND has_function_privilege(r.oid,p.oid,'EXECUTE'))
    )
  ) THEN RAISE EXCEPTION 'public routine privileges remain open'; END IF;
END
$acl$;
RESET lock_timeout;
