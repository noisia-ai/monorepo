import { readdirSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const studio = fileURLToPath(new URL("../", import.meta.url));

// Keep the focused Studio command intact. CI runs the complement from
// the repo root even on a Turbo cache hit. Unknown patterns never exempt a file.
export function studioTests() {
  const files = readdirSync(new URL("../src/", import.meta.url), { recursive: true })
    .filter(name => /\.test\.tsx?$/.test(name)).sort().map(name => "src/" + name);
  const postgres = files.filter(file => /\.postgres\.test\.tsx?$/.test(file));
  const command = JSON.parse(readFileSync(new URL("../package.json", import.meta.url))).scripts.test;
  const prefix = "node --test --import tsx ";
  const listed = command.startsWith(prefix) ? command.slice(prefix.length).split(/\s+/) : [];
  const unit = files.filter(file => !postgres.includes(file) && !listed.some(pattern =>
    pattern === file || (pattern.endsWith("/*.test.ts") && file.endsWith(".test.ts") &&
      pattern.slice(0, -"*.test.ts".length) === file.slice(0, file.lastIndexOf("/") + 1))));

  if (!files.length || !postgres.length) throw new Error("Missing Studio suite");
  // These tests need Chromium and PostgreSQL together. The journey runs
  // them on its own loopback-only PostgreSQL service before migrating Studio.
  const browserPostgres = postgres.filter(file => file === "src/lib/study-style/harvest.postgres.test.ts");
  if (!browserPostgres.length) throw new Error("Missing browser PostgreSQL suite");
  return {unit, postgres, browserPostgres};
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const { unit } = studioTests();
  console.log("Additional Studio unit test files:", unit.length);
  if (!unit.length) process.exit(0);
  const result = spawnSync(process.execPath, ["--test", "--import", "tsx", ...unit], {
    cwd: studio, stdio: "inherit",
  });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
}
