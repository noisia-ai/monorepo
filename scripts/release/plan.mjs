import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { setTimeout as delay } from "node:timers/promises";
import { randomUUID } from "node:crypto";

const services = ["workers-uat", "studio-uat"];
export const target = "promote-uat";
export function check(ok) {
  if (!ok) throw new Error("Release condition not met");
}
export const uuid = value => /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
export function run(file, args, options = {}) {
  return execFileSync(file, args, { stdio: ["ignore", "pipe", "pipe"], encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024, timeout: 120000, ...options }).trim();
}
export function cli(url, callback) {
  if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === url) {
    Promise.resolve().then(callback).catch(() => {
      console.error("Operation stopped. Check target, prerequisites and service status.");
      process.exitCode = 1;
    });
  }
}
export function options(extra = {}) {
  return parseArgs({ options: { execute: { type: "boolean" }, target: { type: "string" }, ...extra } }).values;
}
export function plan(commit, files, through = "0310") {
  check(/^[a-f0-9]{40}$/.test(commit) && /^\d{4}$/.test(through));
  const numbered = files.filter(name => /^\d{4}_[a-z0-9_-]+\.sql$/i.test(name)).sort();
  check(numbered.some(name => name.startsWith(through + "_")));
  const pending = numbered.filter(name => name.slice(0, 4) > through);
  check(new Set(pending.map(name => name.slice(0, 4))).size === pending.length);
  return { target, commit, through, migrationsByAuditor: pending, services: [...services] };
}
export async function release(input, config, env, deploy) {
  check(config.target === undefined || config.target === target);
  if (!config.execute) return input;
  check(!input.simulated);
  check(config.target === target && env.RELEASE_TARGET === target && input.target === target);
  check(input.commit === env.RELEASE_SHA && input.commit === env.develop &&
    input.through === env.RELEASE_APPLIED_THROUGH && !input.migrationsByAuditor.length);
  check(uuid(env.RELEASE_PROJECT_ID) && uuid(env.RELEASE_ENVIRONMENT_ID) && env.RAILWAY_TOKEN);
  for (const service of services) await deploy(service, input.commit);
  return input;
}

async function upload(service, commit) {
  const temp = mkdtempSync(join(tmpdir(), "studio-release-"));
  const archive = join(temp, "source.tar");
  const env = { PATH: process.env.PATH, HOME: temp, RAILWAY_TOKEN: process.env.RAILWAY_TOKEN };
  const selector = ["--service", service, "--environment", process.env.RELEASE_ENVIRONMENT_ID];
  const message = commit + "-" + randomUUID();
  try {
    run("git", ["archive", "-o", archive, commit]);
    run("tar", ["-xf", archive, "-C", temp]);
    rmSync(archive);
    run("railway", ["up", "--detach", "--project", process.env.RELEASE_PROJECT_ID,
      ...selector, "--message", message], { cwd: temp, env });
    for (let attempt = 0; attempt < 120; attempt++) {
      await delay(10000);
      const [latest] = JSON.parse(run("railway", ["deployment", "list", ...selector, "--limit", "1", "--json"], { env }));
      if (latest?.meta?.message !== message) continue;
      if (latest.status === "SUCCESS") return;
      check(!["FAILED", "CRASHED", "SKIPPED", "REMOVED"].includes(latest.status));
    }
    throw new Error("Deployment not verified");
  } finally { rmSync(temp, { recursive: true, force: true }); }
}
export function resolvePlan(config, git = args => run("git", args)) {
  // A simulated ledger cannot authorize an upload.
  check(!config.execute || (!config.develop && config.through !== "latest"));
  const commit = git(["rev-parse", config.develop ? "origin/develop" : "HEAD"]);
  const files = git(["ls-tree", "--name-only", commit + ":infrastructure/db/migrations"]).split("\n");
  if (config.through !== "latest") return plan(commit, files, config.through);
  const last = files.filter(name => /^\d{4}_[a-z0-9_-]+\.sql$/i.test(name)).sort().at(-1);
  check(last && files.filter(name => name.startsWith(last.slice(0, 5)) && name.endsWith(".sql")).length === 1);
  return { ...plan(commit, files, last.slice(0, 4)), simulated: true, latestFile: last };
}

cli(import.meta.url, async () => {
  const config = options({ through: { type: "string" }, develop: { type: "boolean" } });
  const input = resolvePlan(config);
  console.log(JSON.stringify(input, null, 2));
  if (config.execute) {
    await release(input, config, { ...process.env, develop: run("git", ["rev-parse", "origin/develop"]) }, upload);
  } else await release(input, config);
});
