import { check, cli, run } from "./plan.mjs";

export function rehearse(env, command = run) {
  check(env.GITHUB_ACTIONS === "true" && env.NOISIA_MFP_PG_CI === "true" &&
    env.GITHUB_REPOSITORY === "noisia-ai/monorepo" && !env.DOCKER_HOST && !env.DOCKER_CONTEXT);
  const url = new URL(env.DATABASE_URL);
  check(url.hostname === "127.0.0.1" && url.port === "5432" && url.pathname === "/noisia_mfp_ci");
  const source = "noisia_mfp_ci", destination = "noisia_restore_ci";
  const id = command("docker", ["ps", "--filter", "publish=5432", "--filter", "ancestor=pgvector/pgvector:pg17", "--format", "{{.ID}}"]);
  check(/^[0-9a-f]{12}$/.test(id));
  const exec = (...args) => command("docker", ["exec", id, ...args]);
  const sql = (db, statement) => exec("psql", "-XAt", "-v", "ON_ERROR_STOP=1", "-U", "postgres", "-d", db, "-c", statement);
  check(sql(source, "select current_database()") === source);
  // Never overwrite a database. All files disappear with the CI service container.
  exec("createdb", "-U", "postgres", "-T", "template0", destination);
  const count = "select count(*) from pg_tables where schemaname='public'";
  check(sql(destination, count) === "0" && Number(sql(source, count)) > 0);
  const file = "/tmp/noisia-ci.dump";
  exec("pg_dump", "-U", "postgres", "-Fc", "-f", file, source);
  exec("pg_restore", "-U", "postgres", "--exit-on-error", "--single-transaction", "-d", destination, file);
  const schema = db => exec("pg_dump", "-U", "postgres", "--schema-only", db)
    .replace(/^\\(?:un)?restrict .*$/gm, "");
  check(schema(source) === schema(destination));
  const counts = db => sql(db, `select schemaname,tablename,
    (xpath('/row/n/text()',query_to_xml(format('SELECT count(*) n FROM %I.%I',schemaname,tablename),
      false,true,'')))[1]::text from pg_tables where schemaname='public' order by 1,2`);
  const original = counts(source);
  check(original.length > 0 && counts(destination) === original);
  return original.split("\n").length;
}
cli(import.meta.url, () => console.log("Restored public tables:", rehearse(process.env)));
