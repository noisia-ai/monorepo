import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import test from "node:test";

test("all workspaces resolve the same React and React DOM declarations as Studio", () => {
  const packages = ["@types/react", "@types/react-dom"];
  const graph = JSON.parse(execFileSync("pnpm", [
    "-r", "list", ...packages, "--depth", "Infinity", "--json", "--lockfile-only",
  ], { encoding: "utf8" }));
  const studio = graph.find(p => p.name === "@noisia/studio");
  for (const name of packages) {
    const versions = new Set();
    function walk(node) {
      for (const group of [node.dependencies, node.devDependencies, node.optionalDependencies]) {
        for (const [key, child] of Object.entries(group ?? {})) {
          if (key === name) versions.add(child.version);
          walk(child);
        }
      }
    }
    graph.forEach(walk);
    const expected = studio.devDependencies[name].version;
    assert.ok(expected);
    assert.deepEqual([...versions], [expected], name);
  }
});
