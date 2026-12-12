import { check, cli, run } from "./plan.mjs";

export function rehearse(env, command = run) {
  check(env.GITHUB_ACTIONS === "true" && env.NOISIA_MFP_PG_CI === "true" &&
    env.GITHUB_REPOSITORY === "noisia-ai/monorepo" && !env.DOCKER_HOST && !env.DOCKER_CONTEXT);
  const url = new URL(env.DATABASE_URL);
  check(url.hostname === "127.0.0.1" && url.port === "5432" && url.pathname === "/noisia_mfp_ci");
  const source = "noisia_mfp_ci", destination = "noisia_restore_ci";
  const id = command("docker", ["ps", "--filter", "publish=5432", "--filter", "ancestor=pgvector/pgvector:pg17", "--format", "{{.ID}}"]);
  check(/^[0-9a-f]{12}$/.test(id));
  const exec = (...args) => {
    try { return command("docker", ["exec", id, ...args]); }
    catch (error) {
      // Emit only a fixed operation and error class, never SQL, stderr or a connection string.
      const message = String(error.stderr ?? "");
      const category = ["already exists", "does not exist", "permission denied", "could not connect", "violates", "not found",
        "syntax error", "unrecognized configuration", "is not a member"].find(reason => message.includes(reason));
      console.error("CI restore", args[0], category ?? error.code ?? "command failed");
      throw error;
    }
  };
  const sql = (db, statement) => exec("psql", "-XAt", "-v", "ON_ERROR_STOP=1", "-U", "postgres", "-d", db, "-c", statement);
  check(sql(source, "select current_database()") === source);
  // Never overwrite a database. All files disappear with the CI service container.
  exec("createdb", "-U", "postgres", "-T", "template0", destination);
  const count = "select count(*) from pg_tables where schemaname='public'";
  check(sql(destination, count) === "0" && Number(sql(source, count)) > 0);
  console.log("CI restore destination is empty");
  const file = "/tmp/noisia-ci.dump";
  exec("pg_dump", "-U", "postgres", "-Fc", "-f", file, source);
  exec("pg_restore", "-U", "postgres", "--exit-on-error", "--single-transaction", "-d", destination, file);
  console.log("CI restore archive applied");
  sql(destination, "ALTER DATABASE noisia_restore_ci SET search_path = public, extensions, pg_temp");
  // Compare visible columns in order. PostgreSQL compacts the attnum holes left by
  // dropped columns on restore. A null ACL also means the owner's default grants.
  const catalog = db => sql(db, `WITH objects AS (
    SELECT 'relation' kind, c.relname::text name,
      concat_ws('|',c.relkind,c.relrowsecurity,c.relforcerowsecurity,pg_get_userbyid(c.relowner)) definition
      FROM pg_class c WHERE c.relnamespace='public'::regnamespace
    UNION ALL SELECT 'grant', c.relname::text,
      concat_ws('|',g.grantor,g.grantee,g.privilege_type,g.is_grantable)
      FROM pg_class c CROSS JOIN LATERAL aclexplode(coalesce(c.relacl,
        acldefault((CASE WHEN c.relkind='S' THEN 's' ELSE 'r' END)::"char",c.relowner))) g
      WHERE c.relnamespace='public'::regnamespace AND c.relkind IN ('r','p','v','m','S','f')
    UNION ALL SELECT 'view', relname, pg_get_viewdef(oid) FROM pg_class
      WHERE relnamespace='public'::regnamespace AND relkind IN ('v','m')
    UNION ALL SELECT 'column', c.relname||'.'||a.attname,
      concat_ws('|',row_number() OVER (PARTITION BY c.oid ORDER BY a.attnum),
        format_type(a.atttypid,a.atttypmod),a.attnotnull,a.attidentity,a.attgenerated)
      FROM pg_class c JOIN pg_attribute a ON a.attrelid=c.oid
      WHERE c.relnamespace='public'::regnamespace AND c.relkind IN ('r','p','v','m','f')
        AND a.attnum>0 AND NOT a.attisdropped
    UNION ALL SELECT 'default', d.adrelid::regclass::text||'.'||a.attname, pg_get_expr(d.adbin,d.adrelid)
      FROM pg_attrdef d JOIN pg_attribute a ON a.attrelid=d.adrelid AND a.attnum=d.adnum
      JOIN pg_class c ON c.oid=d.adrelid WHERE c.relnamespace='public'::regnamespace
    UNION ALL SELECT 'index',indexname,indexdef FROM pg_indexes WHERE schemaname='public'
    UNION ALL SELECT 'constraint', conrelid::regclass::text||'.'||conname,
      concat_ws('|',contype,convalidated,condeferrable,condeferred,confupdtype,confdeltype,confmatchtype,
        NULLIF(confrelid,0)::regclass,
        (SELECT string_agg(a.attname::text,',' ORDER BY k.pos) FROM unnest(conkey) WITH ORDINALITY k(num,pos)
         JOIN pg_attribute a ON a.attrelid=conrelid AND a.attnum=k.num),
        (SELECT string_agg(a.attname::text,',' ORDER BY k.pos) FROM unnest(confkey) WITH ORDINALITY k(num,pos)
         JOIN pg_attribute a ON a.attrelid=confrelid AND a.attnum=k.num))
      FROM pg_constraint WHERE connamespace='public'::regnamespace
    UNION ALL SELECT 'routine',oid::regprocedure::text,pg_get_functiondef(oid)
      FROM pg_proc WHERE pronamespace='public'::regnamespace AND prokind IN ('f','p')
    UNION ALL SELECT 'trigger',tgrelid::regclass::text||'.'||tgname,pg_get_triggerdef(oid)
      FROM pg_trigger WHERE NOT tgisinternal AND tgrelid IN
        (SELECT oid FROM pg_class WHERE relnamespace='public'::regnamespace)
    UNION ALL SELECT 'extension',extname,extversion FROM pg_extension
    UNION ALL SELECT 'policy',tablename||'.'||policyname,concat_ws('|',permissive,roles,cmd,qual,with_check)
      FROM pg_policies WHERE schemaname='public'
  ) SELECT kind,count(*),md5(string_agg(json_build_array(name,definition)::text,E'\n' ORDER BY name,definition))
    FROM objects GROUP BY kind ORDER BY kind`);
  const expected = catalog(source), actual = catalog(destination);
  check(expected.length > 0);
  if (expected !== actual) {
    const missing = expected.split("\n").filter(line => !actual.split("\n").includes(line));
    console.error("CI restore catalog mismatch", missing.map(line => line.split("|").slice(0, 2).join(":")).join(","));
    check(false);
  }
  // A dump reparses CHECK expressions. If their printed forms differ, compare
  // against an independent schema-only restore with the same parser and path.
  const checks = db => sql(db, `SELECT md5(string_agg(json_build_array(
    conrelid::regclass::text,conname,pg_get_expr(conbin,conrelid))::text,
    E'\n' ORDER BY conrelid::regclass::text,conname))
    FROM pg_constraint WHERE connamespace='public'::regnamespace AND contype='c'`);
  const before = checks(source), after = checks(destination);
  check(before.length > 0 && after.length > 0);
  if (before !== after) {
    const reference = "noisia_reference_ci", schema = "/tmp/noisia-ci-schema.dump";
    exec("createdb", "-U", "postgres", "-T", "template0", reference);
    exec("pg_dump", "-U", "postgres", "--schema-only", "-Fc", "-f", schema, source);
    exec("pg_restore", "-U", "postgres", "--exit-on-error", "--single-transaction", "-d", reference, schema);
    sql(reference, "ALTER DATABASE noisia_reference_ci SET search_path = public, extensions, pg_temp");
    check(checks(reference) === after);
    console.log("CI restore CHECK expressions matched independent schema dump");
  }
  console.log("CI restore schema matched");
  const counts = db => sql(db, `select schemaname,tablename,
    (xpath('/row/n/text()',query_to_xml(format('SELECT count(*) n FROM %I.%I',schemaname,tablename),
      false,true,'')))[1]::text from pg_tables where schemaname='public' order by 1,2`);
  const original = counts(source);
  check(original.length > 0 && counts(destination) === original);
  return original.split("\n").length;
}
cli(import.meta.url, () => console.log("Restored public tables:", rehearse(process.env)));
