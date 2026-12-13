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
)
SELECT reason,principal,object_name FROM problems ORDER BY 1,2,3;
