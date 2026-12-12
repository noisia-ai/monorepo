WITH tables AS (
  SELECT c.oid, c.relname, c.relrowsecurity, c.relforcerowsecurity,
         EXISTS (SELECT FROM aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
                 WHERE a.grantee = 0) AS public_grant
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relkind IN ('r','p')
), checks AS (
  SELECT t.*, r.rolname,
         has_table_privilege(r.oid, t.oid, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')
         OR has_any_column_privilege(r.oid, t.oid, 'SELECT, INSERT, UPDATE, REFERENCES') AS has_access
  FROM tables t LEFT JOIN pg_roles r ON r.rolname IN ('anon','authenticated')
)
SELECT relname, relrowsecurity, relforcerowsecurity, public_grant, rolname, has_access
FROM checks WHERE NOT relrowsecurity OR public_grant OR has_access OR rolname IS NULL
ORDER BY relname, rolname;

SELECT count(*) AS grants_outside_organization
FROM public.user_brand_access a JOIN public.users u ON u.id=a.user_id
JOIN public.brands b ON b.id=a.brand_id
WHERE a.revoked_at IS NULL AND u.user_type='client'
  AND (u.organization_id IS NULL OR u.organization_id IS DISTINCT FROM b.organization_id);

SELECT count(*) AS delegated_admin_grants
FROM public.user_brand_access a JOIN public.users u ON u.id=a.user_id
WHERE a.revoked_at IS NULL AND u.status='active' AND u.primary_role='client_admin'
  AND a.access_level='admin';
