import { createRequire } from "node:module";
import { check, cli, options, target } from "./plan.mjs";

export async function bootstrap(client, env) {
  const { INITIAL_ADMIN_EMAIL: email, INITIAL_ADMIN_SUBJECT: subject, KINDE_ISSUER_URL: issuer } = env;
  check(email?.trim() && subject?.trim() && new URL(issuer).protocol === "https:");
  await client.query("BEGIN");
  try {
    await client.query("SET LOCAL lock_timeout = '5s'");
    await client.query("LOCK TABLE public.users, public.studio_admin_bootstrap, public.user_brand_access, public.studio_identity_bindings IN SHARE ROW EXCLUSIVE MODE");
    const result = await client.query(`UPDATE public.users u SET primary_role='noisia_admin', user_type='noisia_internal'
      FROM public.studio_identity_bindings b
      WHERE u.id=b.user_id AND b.issuer=$1 AND b.subject=$2 AND lower(u.email)=$3
      AND u.user_type='client' AND u.primary_role='client_viewer' AND u.status='active' AND u.organization_id IS NULL
      AND NOT EXISTS (SELECT FROM public.user_brand_access g WHERE g.user_id=u.id)
      AND NOT EXISTS (SELECT FROM public.users WHERE primary_role IN ('noisia_admin','founder','admin','kam'))
      AND NOT EXISTS (SELECT FROM public.studio_admin_bootstrap)`,
      [issuer.replace(/\/$/, ""), subject, email.trim().toLowerCase()]);
    check(result.rowCount === 1);
    check((await client.query("SELECT FROM public.studio_admin_bootstrap WHERE singleton")).rowCount === 1);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
}
cli(import.meta.url, async () => {
  const args = options();
  if (!args.execute) return console.log("Plan: promote one verified, unassigned account and verify permanent closure.");
  const env = process.env;
  check(args.target === target && env.RELEASE_TARGET === target);
  const url = new URL(env.DATABASE_URL);
  check(url.protocol === "postgresql:" && url.hostname === env.RELEASE_DB_HOST &&
    url.pathname === "/" + env.RELEASE_DB_NAME && url.port === (env.RELEASE_DB_PORT || "5432") &&
    decodeURIComponent(url.username) === env.RELEASE_DB_USER && !url.search && !url.hash);
  const { Client } = createRequire(new URL("../../infrastructure/db/package.json", import.meta.url))("pg");
  const client = new Client({ connectionString: url.href, ssl: { rejectUnauthorized: true }, connectionTimeoutMillis: 10000 });
  await client.connect();
  try { await bootstrap(client, env); } finally { await client.end(); }
  console.log("Bootstrap closed.");
});
