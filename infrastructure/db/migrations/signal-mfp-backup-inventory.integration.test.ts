import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import test from "node:test";
import { fileURLToPath } from "node:url";

test("exercise the promotion inventory against the disposable database", {
  skip: process.env.NOISIA_MFP_PG_CI !== "true"
}, () => {
  const file = fileURLToPath(new URL("../../../scripts/release/backup.test.mjs", import.meta.url));
  const tap = execFileSync(process.execPath, ["--test", "--test-reporter=tap", file], {
    encoding: "utf8",
    env: {
      PATH: process.env.PATH,
      DATABASE_URL: process.env.DATABASE_URL,
      GITHUB_ACTIONS: process.env.GITHUB_ACTIONS,
      NOISIA_MFP_PG_CI: "true"
    }
  });
  assert.match(tap, /^ok \d+ - real counts and migration marker/m);
  assert.match(tap, /^# skipped 0$/m);
});
