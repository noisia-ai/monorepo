// Read tracked source names and SQL files only. Never load environment files or contact a service.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const tracked = execFileSync("git", ["ls-files", "-z"], { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 }).split("\0");
const services = { studio: "apps/studio/src/", worker: "services/workers/src/", db: "infrastructure/db/", engine: "packages/query-engine/src/" };
const variables = {};
for (const [service, prefix] of Object.entries(services)) {
  const names = new Set(service === "studio" ? ["PORT"] : []);
  // Kinde's SDK and the health check read some settings by a computed name.
  for (const path of tracked) {
    if (!path.startsWith(prefix) || !/\.[cm]?[jt]sx?$/.test(path)
      || /\.(test|spec)\.|\/(tests?|scripts|seeds|fixtures|migrations)\//.test(path)) continue;
    const source = readFileSync(path, "utf8");
    for (const match of source.matchAll(/["']((?:KINDE|NOISIA|SUPABASE|NEXT_PUBLIC)_[A-Z0-9_]+)["']/g)) names.add(match[1]);
    for (const match of source.matchAll(/\benv\s*(?:\??\.\s*|\[\s*["'])([A-Z][A-Z0-9_]{1,})\b/g)) names.add(match[1]);
    for (const match of source.matchAll(/\b(?:requireEnv|optionalEnv|envFlag|readEnv)\(\s*["']([A-Z][A-Z0-9_]+)["']/g)) names.add(match[1]);
  }
  variables[service] = [...names].filter(name => !name.endsWith("_")).sort();
}
const migrations = tracked.filter(path => /^infrastructure\/db\/migrations\/\d{4}_.+\.sql$/.test(path)).sort()
  .map(path => ({ path, sha256: createHash("sha256").update(readFileSync(path)).digest("hex") }));
const digest = createHash("sha256").update(JSON.stringify(migrations)).digest("hex");
console.log(JSON.stringify({ variables, migration_count: migrations.length, digest, migrations }, null, 2));
