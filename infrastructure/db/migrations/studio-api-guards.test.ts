import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { fileURLToPath } from "node:url";

test("Studio API boundaries hold for every exported HTTP method", () => {
  // Use Studio's aliases and dependencies in an isolated process without database credentials.
  const result = spawnSync(process.execPath, ["--test", "--import", "tsx", "src/lib/auth/api-session.test.ts", "src/lib/runtime/health.test.ts"], {
    cwd: fileURLToPath(new URL("../../../apps/studio/", import.meta.url)),
    env: { PATH: process.env.PATH, HOME: process.env.HOME },
    encoding: "utf8",
    timeout: 90_000,
  });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, result.stdout + result.stderr);
});
