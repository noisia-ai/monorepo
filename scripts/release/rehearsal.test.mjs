import assert from "node:assert/strict";
import test from "node:test";
import { execFileSync } from "node:child_process";
import { release, resolvePlan, target } from "./plan.mjs";
import { compare, references } from "./variables.mjs";

test("a dry rehearsal reads the requested tree and follows the last numbered file", async () => {
  const commit = "a".repeat(40);
  const git = (args) => {
    if (args[0] === "rev-parse") {
      assert.equal(args[1], "origin/develop");
      return commit;
    }
    assert.deepEqual(args, ["ls-tree", "--name-only", commit + ":infrastructure/db/migrations"]);
    return "0344_change.sql\nreadme.md\n0343_initial.sql\n9999_not.sql.bak";
  };
  const config = { through: "latest", develop: true };
  const plan = resolvePlan(config, git);
  assert.equal(plan.simulated, true);
  assert.equal(plan.through, "0344");
  assert.equal(plan.latestFile, "0344_change.sql");
  assert.deepEqual(plan.services, ["workers-uat", "studio-uat"]);
  assert.deepEqual(plan.migrationsByAuditor, []);
  assert.equal(await release(plan, config, {}, assert.fail), plan);
  for (const flags of [{ develop: true }, { through: "latest" }]) {
    assert.throws(() => resolvePlan({ ...flags, execute: true }, assert.fail), /Release condition/);
  }
  await assert.rejects(release(plan, { execute: true, target }, {}, assert.fail));
  assert.throws(() => resolvePlan(config, () => "invalid"));
});

test("configuration diff lists only names and excludes CLI and test fixtures", () => {
  const inventory = compare(
    [
      ["apps/studio/src/app/page.tsx", 'env["ACTIVE_FLAG"] ?? process.env.NEW_NAME ?? "private_canary"'],
      ["services/workers/src/index.ts", "getEnv('OTHER_NAME')"],
      ["services/workers/src/workers/mock.test.ts", "process.env.ANOTHER_NAME"],
      ["infrastructure/db/scripts/load.ts", "env.CLI_NAME"],
      ["packages/query-engine/src/read.py", 'os.getenv("ENGINE_SETTING")'],
    ],
    "| studio, worker | `ACTIVE_FLAG` | Optional |\n| studio | `OLD_NAME` | Verify |",
  );
  assert.deepEqual(inventory, {
    studio: { missing: ["NEW_NAME"], unobserved: ["OLD_NAME"] },
    worker: { missing: ["OTHER_NAME"], unobserved: ["ACTIVE_FLAG"] },
    db: { missing: [], unobserved: [] },
    engine: { missing: ["ENGINE_SETTING"], unobserved: [] },
  });
  assert.deepEqual(
    [
      ...references(
        'export const profiles = ["uno"] as const; const prefix = "NOISIA_AGENT_" + profile.toUpperCase()',
      ),
    ],
    ["NOISIA_AGENT_UNO_ID", "NOISIA_AGENT_UNO_VERSION"],
  );
});

test("rehearse develop and the local commit with no deploy or network credentials", () => {
  const run = (...args) =>
    execFileSync(process.execPath, args, {
      encoding: "utf8",
      env: { PATH: process.env.PATH },
      timeout: 15000,
    });
  const refs = ["verify", "tests"].includes(process.env.GITHUB_JOB) ? [["--develop"], []] : [[]];
  for (const args of refs) {
    const result = JSON.parse(run("scripts/release/plan.mjs", ...args, "--through", "latest"));
    const ref = args.length ? "origin/develop" : "HEAD";
    assert.equal(result.commit, execFileSync("git", ["rev-parse", ref], { encoding: "utf8" }).trim());
    assert.equal(result.simulated, true);
    assert.deepEqual(result.migrationsByAuditor, []);
    assert.ok(result.through >= "0343");
    console.log("RELEASE_PLAN", ref, result.commit, result.latestFile, result.services.join(" → "));
  }
  const smoke = run("scripts/release/smoke.mjs");
  assert.match(smoke, /^Plan: .*completed study/);
  console.log(smoke.trim());
});
