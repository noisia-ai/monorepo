import { check, cli, run } from "./plan.mjs";

export function site(ref) {
  check(/^[A-Za-z0-9][A-Za-z0-9_./-]*$/.test(ref));
  const sha = run("git", ["rev-parse", "--verify", ref + "^{commit}"]);
  const config = JSON.parse(run("git", ["show", sha + ":apps/website/railway.json"]));
  const root = config.build.buildCommand.includes("@noisia/website-next ") ? "apps/website-next" : "apps/website";
  const files = run("git", ["ls-tree", "-r", "--name-only", sha + ":" + root]).split("\n");
  const routes = files.filter(file => /^(src\/)?app\/(?!api\/).*(page|route)\.[jt]sx?$/.test(file))
    .map(file => file.replace(/^(src\/)?app/, "").replace(/\/\([^)]+\)/g, "").replace(/\/(page|route)\.[jt]sx?$/, "") || "/").sort();
  check(routes.length);
  // Routing, redirects, translations, the dependency lock and public assets may change even if paths stay identical.
  const tree = run("git", ["ls-tree", sha, root, "apps/website/railway.json", "packages", "pnpm-lock.yaml",
    "package.json", "pnpm-workspace.yaml", "tsconfig.base.json"]);
  return { root, routes, tree };
}
export function compare(before, after) {
  const removed = before.routes.filter(route => !after.routes.includes(route)).length;
  const added = after.routes.filter(route => !before.routes.includes(route)).length;
  return { before: before.routes.length, after: after.routes.length, removed, added,
    preserved: !removed && !added && before.root === after.root && before.tree === after.tree };
}
cli(import.meta.url, () => {
  const result = compare(...process.argv.slice(2).map(site));
  console.log(JSON.stringify(result));
  check(result.preserved);
});
