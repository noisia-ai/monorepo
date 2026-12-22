-- PostgreSQL 17. Use the same owner and search_path for both exports.
-- Only aggregate hashes leave the catalog. No business rows or sequence state.
WITH ns AS (
  SELECT oid,nspname FROM pg_catalog.pg_namespace WHERE nspname IN ('public','agent_read')
), rel AS (
  SELECT n.nspname,c.* FROM pg_catalog.pg_class c JOIN ns n ON n.oid=c.relnamespace
  WHERE c.relkind IN ('r','p','v','m','f','S')
), definitions(section, entry) AS (
  SELECT 'relations',jsonb_build_array(nspname,relname,relkind,relrowsecurity,relforcerowsecurity,
    relpersistence,reloptions,pg_get_userbyid(relowner),pg_get_expr(relpartbound,oid),
    CASE WHEN relkind='p' THEN pg_get_partkeydef(oid) END,
    CASE WHEN relkind IN ('v','m') THEN pg_get_viewdef(oid,false) END) FROM rel
  UNION ALL
  SELECT 'columns',jsonb_build_array(r.nspname,r.relname,a.attnum,a.attname,
    format_type(a.atttypid,a.atttypmod),a.attnotnull,a.attidentity,a.attgenerated,
    a.attcollation::regcollation::text,pg_get_expr(d.adbin,d.adrelid))
  FROM rel r JOIN pg_attribute a ON a.attrelid=r.oid
    LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum
  WHERE a.attnum>0 AND NOT a.attisdropped
  UNION ALL
  SELECT 'constraints',jsonb_build_array(n.nspname,c.conrelid::regclass::text,c.conname,c.convalidated,
    pg_get_constraintdef(c.oid,false))
  FROM pg_constraint c JOIN ns n ON n.oid=c.connamespace
  UNION ALL
  SELECT 'indexes',jsonb_build_array(r.nspname,r.relname,pg_get_indexdef(i.indexrelid),i.indisvalid,i.indisready)
  FROM pg_index i JOIN rel r ON i.indrelid=r.oid
  UNION ALL
  SELECT 'policies',jsonb_build_array(p.schemaname,p.tablename,p.policyname,p.permissive,p.roles,p.cmd,p.qual,p.with_check)
  FROM pg_policies p JOIN ns n ON n.nspname=p.schemaname
  UNION ALL
  SELECT 'triggers',jsonb_build_array(r.nspname,r.relname,t.tgenabled,pg_get_triggerdef(t.oid,false))
  FROM pg_trigger t JOIN rel r ON r.oid=t.tgrelid WHERE NOT t.tgisinternal
  UNION ALL
  SELECT 'routines',jsonb_build_array(n.nspname,pg_get_functiondef(p.oid),pg_get_userbyid(p.proowner),
    (SELECT array_agg(x::text ORDER BY x::text COLLATE "C") FROM unnest(p.proacl) x))
  FROM pg_proc p JOIN ns n ON p.pronamespace=n.oid WHERE p.prokind IN ('f','p','w')
  UNION ALL
  SELECT 'types',jsonb_build_array(n.nspname,t.typname,t.typtype,format_type(t.typbasetype,t.typtypmod),
    t.typnotnull,t.typdefault,e.enumlabel,e.enumsortorder)
  FROM pg_type t JOIN ns n ON t.typnamespace=n.oid LEFT JOIN pg_enum e ON e.enumtypid=t.oid
  WHERE t.typtype IN ('e','d','r','c')
  UNION ALL
  SELECT 'sequences',jsonb_build_array(r.nspname,r.relname,s.seqtypid::regtype::text,
    s.seqstart,s.seqincrement,s.seqmax,s.seqmin,s.seqcache,s.seqcycle)
  FROM pg_sequence s JOIN rel r ON r.oid=s.seqrelid
  UNION ALL
  SELECT 'grants',jsonb_build_array(r.nspname,r.relname,x::text)
  FROM rel r CROSS JOIN LATERAL unnest(r.relacl) x
  UNION ALL
  SELECT 'column_grants',jsonb_build_array(r.nspname,r.relname,a.attname,x::text)
  FROM rel r JOIN pg_attribute a ON a.attrelid=r.oid
    CROSS JOIN LATERAL unnest(a.attacl) x
  WHERE a.attnum>0 AND NOT a.attisdropped
  UNION ALL
  SELECT 'schemas',jsonb_build_array(n.nspname,pg_get_userbyid(n.nspowner),x::text)
  FROM pg_namespace n LEFT JOIN LATERAL unnest(n.nspacl) x ON true WHERE n.oid IN (SELECT oid FROM ns)
  UNION ALL
  SELECT 'defaults',jsonb_build_array(n.nspname,pg_get_userbyid(d.defaclrole),d.defaclobjtype,x::text)
  FROM pg_default_acl d LEFT JOIN ns n ON n.oid=d.defaclnamespace CROSS JOIN LATERAL unnest(d.defaclacl) x
  WHERE n.oid IS NOT NULL OR d.defaclnamespace=0
  UNION ALL
  SELECT 'extensions',jsonb_build_array(e.extname,e.extversion,n.nspname)
  FROM pg_extension e JOIN pg_namespace n ON n.oid=e.extnamespace
)
SELECT section,count(*) AS objects,
  encode(sha256(convert_to(string_agg(entry::text,E'\n' ORDER BY entry::text COLLATE "C"),'UTF8')),'hex') AS sha256
FROM definitions GROUP BY section ORDER BY section COLLATE "C";
