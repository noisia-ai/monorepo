import { randomUUID } from "node:crypto";
import { check, cli, options, target, uuid } from "./plan.mjs";

// A fresh brand cannot have a completed study without a synthetic fixture or a paid run.
// On the promoted stack only inspect an existing fixture. Creation is local-only.
export async function smoke(origin, cookie, fixture, transport = fetch) {
  const url = new URL(origin);
  check(url.origin === origin && cookie && !/[\r\n]/.test(cookie));
  const local = url.hostname === "127.0.0.1" && url.protocol === "http:";
  check(local || url.protocol === "https:");
  const request = async (path, init = {}) => {
    const response = await transport(origin + "/api/" + path, { method: "GET", ...init, redirect: "error",
      headers: { cookie, ...init.headers }, signal: AbortSignal.timeout(30000) });
    check(response.ok);
    const value = await response.json();
    check(value && !value.error);
    return value;
  };
  let { brand, workspace } = fixture;
  if (fixture.create) {
    check(local && !brand && !workspace && uuid(fixture.organization));
    const key = randomUUID();
    const created = await request("brands", { method: "POST", headers: { "Content-Type": "application/json", "Idempotency-Key": key },
      body: JSON.stringify({ name: "Synthetic Bicycle Lab", slug: "synthetic-" + key, organization_id: fixture.organization,
        industry: "Technology", industry_sub: "Bicycles", countries: ["MX"], timezone: "America/Mexico_City",
        description: "Invented bicycle repair brand", preparation: { idempotency_key: key } }) });
    brand = created.data.id;
    workspace = created.signal_workspace.id;
  }
  check(uuid(brand) && uuid(workspace));
  const base = "data-os/signal/" + workspace;
  const home = (await request(base)).workspace;
  check(home.workspace_id === workspace && home.subject.type === "brand" && home.subject.id === brand && home.status === "active");
  const sources = await request(base + "/sources");
  check(sources.workspace_id === workspace && sources.sources?.length > 0);
  check((await request(base + "/listening")).configuration?.questions?.length > 0);
  const topics = await request(base + "/topics-narratives/page?view=all_conversations");
  const monitoring = await request(base + "/topics-narratives/monitoring?view=all_conversations");
  for (const overview of [topics.overview, monitoring]) check(overview?.workspace_id === workspace);
  const list = await request(base + "/studies");
  const study = list.studies.find(item => item.status === "completed");
  check(uuid(study?.id));
  const [detail] = (await request(base + "/studies/" + study.id)).studies;
  check(detail?.id === study.id && detail.status === "completed" && Array.isArray(detail.output?.motives));
  return ["brand", "sources", "listening", "topics", "monitoring", "completed-study"];
}
cli(import.meta.url, async () => {
  const args = options({ create: { type: "boolean" } });
  if (!args.execute) return console.log("Plan: check synthetic brand, sources, listening, topics, monitoring and completed study.");
  const env = process.env;
  check(args.target === target && env.RELEASE_TARGET === target && env.SMOKE_ORIGIN === env.KINDE_SITE_URL);
  console.log((await smoke(env.SMOKE_ORIGIN, env.SMOKE_COOKIE, {
    brand: env.SMOKE_BRAND_ID, workspace: env.SMOKE_WORKSPACE_ID, organization: env.SMOKE_ORGANIZATION_ID, create: args.create
  })).join(" → "));
});
