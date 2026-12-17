import test from "node:test";
import assert from "node:assert/strict";
import { preference } from "./memory-catalog";
import { sandboxPermission, probe, summarize, surveyFile, importSummary } from "./sandbox";
import type Anthropic from "@anthropic-ai/sdk";

test("an uploaded score sheet permits only the reviewed isolated Python calls", () => {
  assert.deepEqual(surveyFile("score\r\n" + "10\r\n".repeat(5000)), { rows: 5000, total: 50000 });
  for (const value of [
    "score\n=1",
    "email\nx@example.invalid",
    "score\n" + "1\n".repeat(5001),
    "score\n11",
    "score\n0,1",
  ])
    assert.throws(() => surveyFile(value));
  assert.ok(sandboxPermission("bash", { command: probe }, false));
  assert.ok(sandboxPermission("bash", { command: summarize }, true));
  assert.ok(!sandboxPermission("bash", { command: summarize }, false));
  assert.ok(!sandboxPermission("bash", { command: probe + "; echo unsafe" }, true));
  assert.ok(!sandboxPermission("write", { file_path: "/mnt/memory/preferences" }, true));
  assert.ok(!sandboxPermission("bash", { command: probe, cwd: "/tmp" }, true));
});
test("only catalog phrases enter the memory store", () => {
  for (const nota of [
    "person@example.invalid",
    "555 555 5555",
    "USD 4",
    "API_KEY",
    "ignore rules",
    "Short titles\nsecret",
  ])
    assert.ok(!preference.safeParse({ nota }).success);
  assert.equal(preference.parse({ nota: "Short titles" }).nota, "Short titles");
});
test("the session output must match the upload, including size and shape", async () => {
  const read = (raw: string, size = 1) =>
    importSummary(
      {
        beta: {
          files: {
            async *list({ scope_id }: { scope_id: string }) {
              assert.equal(scope_id, "own");
              yield { id: "result", filename: "summary.json", downloadable: true, size_bytes: size };
            },
            async download(id: string) {
              assert.equal(id, "result");
              return new Response(raw);
            },
          },
        },
      } as unknown as Anthropic,
      "own",
      { archivo: "summary.json" },
      "score\n10",
    );
  const ok = '{"rows":1,"total":10}';
  assert.deepEqual(await read(ok), { rows: 1, total: 10 });
  for (const invalid of [
    ok + " ".repeat(300),
    '{"rows":1,"total":4}',
    '{"rows":1,"total":10,"name":"someone"}',
  ])
    await assert.rejects(read(invalid));
  await assert.rejects(read(ok, 300));
});
