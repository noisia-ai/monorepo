-- Read-only. A clean review returns zero rows. Run as the schema owner.
WITH relations AS (
  SELECT c.oid, c.relname, c.relkind, c.relrowsecurity, c.relacl, c.relowner
  FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
  WHERE n.nspname='public' AND c.relkind IN ('r','p','v','m','f','S')
), api AS (
  SELECT wanted.name, r.oid
  FROM (VALUES ('anon'),('authenticated')) AS wanted(name)
  LEFT JOIN pg_catalog.pg_roles r ON r.rolname=wanted.name
), reader AS (
  SELECT * FROM pg_catalog.pg_roles WHERE rolname='noisia_agent_reader'
), expected AS (
  SELECT name, to_regclass('agent_read.' || name) AS oid
  FROM (VALUES ('agent_monitoring_days'),('agent_monitoring_calendar')) AS v(name)
), routines AS (
  SELECT p.oid, n.oid AS schema_id, n.nspname,
    format('%I.%I(%s)', n.nspname, p.proname, oidvectortypes(p.proargtypes)) AS identity,
    coalesce(p.proacl, acldefault('f',p.proowner)) AS acl
  FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
  WHERE n.nspname IN ('public','agent_read')
), problems AS (
  SELECT 'missing_role' AS reason, name AS principal, NULL::text AS object_name
  FROM api WHERE oid IS NULL
  UNION ALL
  SELECT 'empty_schema', NULL, NULL WHERE NOT EXISTS (SELECT FROM relations WHERE relkind IN ('r','p'))
  UNION ALL
  SELECT 'rls_disabled', NULL, relname FROM relations WHERE relkind IN ('r','p') AND NOT relrowsecurity
  UNION ALL
  SELECT 'effective_access', a.name, c.relname FROM relations c CROSS JOIN api a
  WHERE a.oid IS NOT NULL AND CASE WHEN c.relkind='S'
    THEN has_sequence_privilege(a.oid,c.oid,'USAGE,SELECT,UPDATE')
    ELSE has_table_privilege(a.oid,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
      OR has_any_column_privilege(a.oid,c.oid,'SELECT,INSERT,UPDATE,REFERENCES')
      OR CASE WHEN current_setting('server_version_num')::int >= 170000
         THEN has_table_privilege(a.oid,c.oid,'MAINTAIN') ELSE false END END
  UNION ALL
  SELECT 'public_grant', 'PUBLIC', c.relname FROM relations c
  WHERE EXISTS (SELECT FROM aclexplode(c.relacl) g WHERE g.grantee=0)
     OR EXISTS (SELECT FROM pg_catalog.pg_attribute a CROSS JOIN LATERAL aclexplode(a.attacl) g
                WHERE a.attrelid=c.oid AND NOT a.attisdropped AND a.attnum>0 AND g.grantee=0)
  UNION ALL
  SELECT DISTINCT 'default_grant', CASE WHEN g.grantee=0 THEN 'PUBLIC' ELSE a.name END,
    CASE WHEN d.defaclobjtype='S' THEN 'sequences' ELSE 'tables' END
  FROM pg_catalog.pg_default_acl d CROSS JOIN LATERAL aclexplode(d.defaclacl) g
  LEFT JOIN api a ON a.oid=g.grantee
  WHERE d.defaclnamespace IN (0, 'public'::regnamespace) AND d.defaclobjtype IN ('r','S')
    AND (g.grantee=0 OR a.oid IS NOT NULL)
  UNION ALL
  SELECT 'function_execute', 'PUBLIC', f.identity FROM routines f
  WHERE EXISTS (SELECT FROM aclexplode(f.acl) g WHERE g.grantee=0 AND g.privilege_type='EXECUTE')
  UNION ALL
  SELECT 'function_execute', a.name, f.identity FROM routines f CROSS JOIN api a
  WHERE a.oid IS NOT NULL AND has_function_privilege(a.oid,f.oid,'EXECUTE')
  UNION ALL
  SELECT 'reader_missing', 'noisia_agent_reader', 'agent_read' WHERE NOT EXISTS (SELECT FROM reader)
  UNION ALL
  SELECT 'reader_attributes', r.rolname, NULL FROM reader r
  WHERE r.rolcanlogin OR r.rolsuper OR r.rolinherit OR r.rolcreaterole OR r.rolcreatedb
     OR r.rolbypassrls OR r.rolreplication OR EXISTS (SELECT FROM pg_auth_members m WHERE m.member=r.oid)
  UNION ALL
  SELECT 'reader_schema', r.rolname, 'public' FROM reader r
  WHERE has_schema_privilege(r.oid,'public','USAGE,CREATE')
  UNION ALL
  SELECT 'reader_schema', r.rolname, 'agent_read' FROM reader r
  WHERE NOT coalesce(has_schema_privilege(r.oid,to_regnamespace('agent_read'),'USAGE'),false)
    OR has_schema_privilege(r.oid,to_regnamespace('agent_read'),'CREATE')
  UNION ALL
  SELECT 'reader_view_missing', r.rolname, v.name FROM reader r CROSS JOIN expected v
  WHERE v.oid IS NULL OR NOT has_table_privilege(r.oid,v.oid,'SELECT')
     OR NOT EXISTS (SELECT FROM pg_class c WHERE c.oid=v.oid AND c.relkind='v')
  UNION ALL
  SELECT 'reader_execute', r.rolname, f.identity FROM reader r CROSS JOIN routines f
  WHERE has_schema_privilege(r.oid,f.schema_id,'USAGE') AND has_function_privilege(r.oid,f.oid,'EXECUTE')
  UNION ALL
  SELECT 'reader_relation', r.rolname, format('%I.%I',n.nspname,c.relname)
  FROM reader r CROSS JOIN pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
  WHERE n.nspname IN ('public','agent_read') AND c.relkind IN ('r','p','v','m','f','S')
  AND CASE WHEN c.relkind='S' THEN has_sequence_privilege(r.oid,c.oid,'USAGE,SELECT,UPDATE')
    ELSE has_table_privilege(r.oid,c.oid,'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,SELECT WITH GRANT OPTION')
      OR has_any_column_privilege(r.oid,c.oid,'INSERT,UPDATE,REFERENCES,SELECT WITH GRANT OPTION')
      OR (NOT EXISTS (SELECT FROM expected v WHERE v.oid=c.oid) AND has_any_column_privilege(r.oid,c.oid,'SELECT'))
      OR CASE WHEN current_setting('server_version_num')::int >= 170000
         THEN has_table_privilege(r.oid,c.oid,'MAINTAIN') ELSE false END END
)
SELECT reason,principal,object_name FROM problems ORDER BY 1,2,3;
