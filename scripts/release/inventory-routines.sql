-- Inventory before and after 0318. One row per signature, including extensions.
SELECT p.oid::regprocedure AS signature, pg_get_userbyid(p.proowner) AS owner,
       e.extname AS extension, p.prosecdef AS security_definer,
       EXISTS (SELECT FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) g
               WHERE g.grantee=0 AND g.privilege_type='EXECUTE') AS public_execute,
       ARRAY(SELECT r.rolname::text FROM pg_roles r
             WHERE r.rolname IN ('anon','authenticated','service_role','noisia_agent_reader')
             AND has_function_privilege(r.oid,p.oid,'EXECUTE') ORDER BY 1) AS effective_roles
FROM pg_proc p
LEFT JOIN pg_depend d ON d.classid='pg_proc'::regclass AND d.objid=p.oid AND d.deptype='e'
LEFT JOIN pg_extension e ON e.oid=d.refobjid
WHERE p.pronamespace='public'::regnamespace
ORDER BY 1;
