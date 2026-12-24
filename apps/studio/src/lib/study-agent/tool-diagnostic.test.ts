import assert from "node:assert/strict";
import test from "node:test";
import { toolFailure } from "./compose";
import { withRenderRetry } from "./provider";

test("tool diagnostics preserve allowed causes and only classify actual render failures as rendering", async t => {
  const logs: unknown[][] = [];
  t.mock.method(console, "error", (...args: unknown[]) => logs.push(args));
  t.mock.method(console, "warn", () => {});
  const timeout = () => Object.assign(Error("private"), { name: "TimeoutError" });
  for (const error of [Error("ref_resuelve"), Object.assign(Error("private"), { code: "23505" }),
    timeout(), Object.assign(Error("private"), { code: "other_private" })]) {
    assert.deepEqual(toolFailure(error), { error: true, data: { estado: "infraestructura", codigo: "infraestructura", reintentar: true } });
  }
  for (const error of [timeout(), Error("private")]) {
    await withRenderRetry("slides", async () => { throw error; }, async () => {}).catch(toolFailure);
  }
  assert.deepEqual(logs, ["ref_resuelve", "23505", "TimeoutError", "tool_failed", "study_render_timeout", "render_failed"]
    .map(code => ["study_tool_failure", code]));
});
