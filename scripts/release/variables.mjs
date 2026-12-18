import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";

const roots = {
  studio: "apps/studio/src/",
  worker: "services/workers/src/",
  db: "infrastructure/db/",
  engine: "packages/query-engine/src/",
};
export function references(source) {
  const names = new Set();
  const add = (regex) => {
    for (const match of source.matchAll(regex)) names.add(match[1]);
  };
  add(/\b(?:process\.env|env|os\.environ)(?:\?\.|\.|\[["'])([A-Z][A-Z0-9_]{2,})\b/g);
  add(/\b(?:requireEnv|readEnv|getEnv|os\.getenv|os\.environ\.get)\(\s*["']([A-Z][A-Z0-9_]{2,})["']/g);
  add(
    /["']((?:NOISIA|ANTHROPIC|KINDE|SUPABASE|POSTHOG|NEXT_PUBLIC|REDIS|VOYAGE|RESEND|TYPESAFE|RAPIDAPI|RAILWAY|DATABASE|SENTIONE)_[A-Z][A-Z0-9_]+)["']/g,
  );
  // Managed profiles construct both setting names from the closed catalog.
  if (source.includes('"NOISIA_AGENT_" + profile.toUpperCase()')) {
    for (const name of (source.match(/export const profiles = \[([^\]]+)\]/)?.[1] ?? "").matchAll(/"([a-z]+)"/g)) {
      for (const suffix of ["_ID", "_VERSION"]) names.add("NOISIA_AGENT_" + name[1].toUpperCase() + suffix);
    }
  }
  return new Set([...names].filter((n) => !n.endsWith("_")));
}

export function compare(files, runbook) {
  const result = {};
  for (const [service, root] of Object.entries(roots)) {
    const found = new Set();
    const documented = new Set();
    for (const [, list, name] of runbook.matchAll(/^\| ([a-z, ]+) \| `([A-Z][A-Z0-9_]+)` \|/gm)) {
      if (list.split(", ").includes(service)) documented.add(name);
    }
    for (const [path, source] of files) {
      if (
        !path.startsWith(root) ||
        /(?:^|\/)(?:migrations|seeds|scripts|tests?|fixtures|__tests__)\/|\.(?:fixture|test|test-data|spec|test-support|d)\./.test(
          path,
        )
      )
        continue;
      for (const name of references(source)) found.add(name);
    }
    result[service] = {
      missing: [...found].filter((n) => !documented.has(n)).sort(),
      unobserved: [...documented].filter((n) => !found.has(n)).sort(),
    };
  }
  return result;
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const paths = execFileSync("git", ["ls-files", "-z", "--", ...Object.values(roots)], { encoding: "utf8" }).split(
    "\0",
  );
  const files = paths.filter((p) => /\.(?:[cm]?[jt]sx?|py)$/.test(p)).map((p) => [p, readFileSync(p, "utf8")]);
  console.log(
    JSON.stringify(compare(files, readFileSync("docs/product/80_PRODUCTION_RESET_RUNBOOK.md", "utf8")), null, 2),
  );
}
