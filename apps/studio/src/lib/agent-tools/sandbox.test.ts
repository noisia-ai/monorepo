import test from "node:test";
import assert from "node:assert/strict";
import { preference } from "./memory-catalog";
import { sandboxPermission, surveyFile, aggregateText, importSummary } from "./sandbox";
import type Anthropic from "@anthropic-ai/sdk";

test("free analysis runs only in a scoped attachment session", () => {
  assert.deepEqual(surveyFile("score\r\n" + "10\r\n".repeat(5000)), { rows: 5000, total: 50000 });
  for (const value of [
    "score\n=1",
    "email\nx@example.invalid",
    "score\n" + "1\n".repeat(5001),
    "score\n11",
    "score\n0,1",
  ])
    assert.throws(() => surveyFile(value));
  const probe = "python3 -I -c 'import statistics;print(statistics.median([1,3,8]))'";
  const summarize = "python3 -I -c 'import csv,statistics;print(statistics.mean(range(10)))'";
  assert.ok(!sandboxPermission("bash", { command: probe }, false));
  assert.ok(sandboxPermission("bash", { command: summarize }, true));
  assert.ok(!sandboxPermission("bash", { command: summarize }, false));
  assert.ok(sandboxPermission("bash", { command: probe + " && " + summarize }, true));
  for (const command of ["", "x".repeat(32001), "x\0y"])
    assert.ok(!sandboxPermission("bash", { command }, true));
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
            async delete() {},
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

test("anonymous multi-question and grouped files are recomputed, never echoed", async () => {
  const scores = "q1,q2\n" + "1,9\n10,0\n".repeat(2500);
  const table = "group,count\nA,3000\nB,2000\n";
  const survey = {
    rows: 5000,
    questions: [
      { name: "q1", total: 27500, high: 2500 },
      { name: "q2", total: 22500, high: 2500 },
    ],
  };
  const grouped = {
    rows: 5000,
    groups: [
      { group: "A", count: 3000 },
      { group: "B", count: 2000 },
    ],
  };
  assert.deepEqual(surveyFile(scores), survey);
  assert.deepEqual(surveyFile(table), grouped);
  assert.match(aggregateText(survey, true), /q1 5.50/);
  assert.match(aggregateText(grouped, false), /A 3000/);
  for (const invalid of [
    "email,q1\nx@y.invalid,1",
    "q1,q1\n1,2",
    "q1,q2\n1,=3",
    "q1,q2\n2",
    "q1,q2\n1,2,3",
    "group,count\nA,5001",
    "group,count\nA,1\nA,2",
    "group,count\nA,3000\nB,2001",
    "group,count\nname,9",
    "group,count\nA,1234567890",
    "q1,q2\n" + "2,3\n".repeat(5001),
  ])
    assert.throws(() => surveyFile(invalid));
  const read = (csv: string, archivo: string, raw: string, duplicate = false) =>
    importSummary(
      {
        beta: {
          files: {
            async *list({ scope_id }: { scope_id: string }) {
              assert.equal(scope_id, "current");
              for (let i = 0; i < (duplicate ? 2 : 1); i++)
                yield { id: "output", filename: archivo, downloadable: true, size_bytes: 10 };
            },
            async delete() {},
            async download() {
              return new Response(raw);
            },
          },
        },
      } as unknown as Anthropic,
      "current",
      { archivo },
      csv,
    );
  for (const [csv, file, value] of [
    [scores, "survey.json", survey],
    [table, "table.json", grouped],
  ] as const) {
    const raw = JSON.stringify(value);
    assert.deepEqual(await read(csv, file, raw), value);
    for (const fake of [
      raw.replace("5000", "4999"),
      raw.replace("{", '{"rows":"private",'),
      raw.replace("{", '{"email":"private@example.invalid",'),
      raw + " ".repeat(4096),
    ])
      await assert.rejects(read(csv, file, fake));
    await assert.rejects(read(csv, file, raw, true));
    await assert.rejects(read(csv, "../" + file, raw));
    await assert.rejects(read(csv, "summary.json", raw));
  }
});

test("cleanup removes undeclared outputs on success, rejection and session expiry", async()=>{
  const {deleteRemote}=await import("./managed-transport");
  const seen:string[]=[];
  const client={beta:{files:{
    async *list({scope_id}:{scope_id:string}){
      assert.equal(scope_id,"mine");
      for(const id of ["result","copy","input"])
        yield {id,filename:id==="result"?"summary.json":"other",size_bytes:10,downloadable:id!=="input"};
    },
    async download(){return Response.json({rows:1,total:10});},
    async delete(id:string){seen.push(id);}
  },sessions:{async delete(id:string){seen.push(id);}}}} as unknown as Anthropic;
  await importSummary(client,"mine",{archivo:"summary.json"},"score\n10");
  await assert.rejects(importSummary(client,"mine",{archivo:"summary.json"},"score\n7"));
  await deleteRemote(client,"mine");
  assert.deepEqual(seen,["result","copy","result","copy","result","copy","mine"]);
  Object.assign(client.beta.files,{async delete(){throw Error("unavailable");}});
  assert.deepEqual(await importSummary(client,"mine",{archivo:"summary.json"},"score\n10"),{rows:1,total:10});
  await assert.rejects(importSummary(client,"mine",{archivo:"summary.json"},"score\n7"),/unverified_output/);
  await assert.rejects(deleteRemote(client,"mine"),/output_cleanup/);
  assert.equal(seen.filter(id=>id==="mine").length,1);
});
