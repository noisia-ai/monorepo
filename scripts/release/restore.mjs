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
  // Compare catalog definitions by identity. Dump headers, ordering and random psql
  // restriction tokens are not database objects and can differ after a round trip.
  const catalog = db => sql(db, `WITH objects AS (
    SELECT 'relation' kind, c.relname::text name,
      concat_ws('|',c.relkind,c.relrowsecurity,c.relforcerowsecurity,pg_get_userbyid(c.relowner),
        (SELECT string_agg(acl::text,',' ORDER BY acl::text) FROM unnest(c.relacl) acl),
        CASE WHEN c.relkind IN ('v','m') THEN pg_get_viewdef(c.oid) END) definition
      FROM pg_class c WHERE c.relnamespace='public'::regnamespace
    UNION ALL SELECT 'column', table_name||'.'||column_name,
      concat_ws('|',ordinal_position,udt_name,column_default,is_nullable,is_identity,is_generated,generation_expression)
      FROM information_schema.columns WHERE table_schema='public'
    UNION ALL SELECT 'index',indexname,indexdef FROM pg_indexes WHERE schemaname='public'
    UNION ALL SELECT 'constraint',conrelid::regclass::text||'.'||conname,pg_get_constraintdef(oid)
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
  if (expected !== actual) {
    const missing = expected.split("\n").filter(line => !actual.split("\n").includes(line));
    console.error("CI restore catalog mismatch", missing.map(line => line.split("|")[0]).join(","));
    check(false);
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
