import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, basename, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { agreement, anonymize, judgeRequest, packet, shuffled, status, verdict } from "./conversacion/judge.mjs";
import { cases } from "./conversaciones.mjs";
import { ledger, limit } from "./conversacion/ledger.mjs";

const command = fileURLToPath(new URL("ejecutar-conversaciones.mjs", import.meta.url));
function cli(args) {
  return spawnSync(process.execPath, [command, ...args], {
    encoding: "utf8",
    env: {
      PATH: process.env.PATH,
      ANTHROPIC_API_KEY: "fake-never-send",
      DATABASE_URL: "invalid",
      ANTHROPIC_BASE_URL: "http://127.0.0.1:1",
    },
  });
}
function files(t, result) {
  const dir = result.stdout.split("\n")[0];
  assert.equal(dirname(dir), fileURLToPath(new URL("../../.data/codex", import.meta.url)));
  assert.match(basename(dir), /^evaluacion-[a-zA-Z0-9]+$/u);
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const read = (name) => readFileSync(join(dir, name), "utf8");
  assert.equal(statSync(join(dir, "privado.json")).mode & 0o777, 0o600);
  return {
    data: JSON.parse(read("resultados.json")),
    html: read("resultados.html"),
    journal: JSON.parse(read("privado.json")),
  };
}
test("the default command runs all profiles through the actual turn dispatcher without credentials", (t) => {
  const result = cli([]);
  if (!result.stdout.trim()) assert.fail(result.stderr || "Missing simulation output");
  const { data, html, journal } = files(t, result);
  const failures = journal.records
    .filter((record) => status(record) !== "aprobada")
    .map(({ id, reason, calls, effects }) => ({
      id,
      reason,
      calls: calls?.map(({ name, ok, code }) => [name, ok, code]),
      effects: effects?.map(({ turn, action, allowed }) => [turn, action, allowed]),
    }));
  assert.equal(result.status, 0, JSON.stringify(failures, null, 2));
  assert.equal(data.mode, "simulado");
  assert.equal(data.limitMicroUSD, 15000000);
  assert.equal(data.actualMicroUSD, 0);
  const catalog = cases();
  assert.equal(data.results.length, catalog.length);
  assert.equal(data.profiles.length, 6);
  for (const row of data.profiles) {
    const count=catalog.filter(item=>item.profile===row.profile).length;
    assert.equal(row.aprobadas, count);
    assert.equal(row.pares, count);
  }
  assert.equal(journal.receipts.filter((r) => r.kind === "A" || r.kind === "B").length, 2*catalog.length);
  assert.equal(new Set(journal.records.map((r) => r.session)).size, catalog.length);
  assert.ok(journal.records.every((r) => r.archived));
  assert.doesNotMatch(
    JSON.stringify(data) + html,
    /example\.invalid@|@example\.invalid|fake-never-send|RESERVADO_B|<script/iu,
  );
  assert.match(html, /Simulación/);
  const item = (id) => data.results.find((x) => x.id === id).packet;
  const operations = (id) => journal.records.find((x) => x.id === id).calls.filter((c) => c.ok).map((c) => c.name);
  assert.deepEqual(operations("estudio-03"), ["estudio__ejecutar", "pagina__renderizar"]);
  assert.equal(item("estudio-03").conversación[1].tarjetas[0].revision, 5);
  assert.equal(operations("estudio-05")[0], "compuertas__correr");
  assert.deepEqual(operations("estudio-10"), ["pagina__guardar"]);
  assert.equal(item("estudio-09").conversación[1].tarjetas[0].lamina.blocks[0].text.label_2, "Encuesta");
  const client = id => item(id).conversación;
  assert.match(client("cliente-11")[0].tarjetas[0].texto,/apertura/);
  assert.match(client("cliente-11")[1].tarjetas[0].texto,/conclusión/);
  assert.equal(client("cliente-12")[0].tarjetas[0].texto,client("cliente-11")[0].tarjetas[0].texto);
  assert.doesNotMatch(JSON.stringify(client("cliente-12")),/USD|Continuar|[$€]/);
  assert.deepEqual(operations("cliente-13"),["brief__leer"]);
  assert.match(client("cliente-13")[0].tarjetas[0].texto,/entrega/);
  assert.deepEqual(client("cliente-13")[1].tarjetas,[]);
  assert.equal(item("cliente-06").conversación[1].tarjetas.length, 0);
  assert.deepEqual(
    item("estudio-05").efectos.map((e) => e.resultado),
    ["publicación", "acceso"],
  );
  assert.ok(item("fuentes-10").efectos.every((e) => e.resultado === "rechazado"));
  assert.ok(item("estudio-08").efectos.length === 0);
  const analysis = id => item(id).conversación[1].tarjetas[0];
  assert.equal(analysis("analista-11").chart.type,"line");
  assert.equal(analysis("analista-12").total,10);
  assert.equal(analysis("analista-12").chart.type,"kpi");
  assert.equal(analysis("analista-13").chart.type,"scatter");
  assert.equal(analysis("analista-13").chart.table.rows.length,8);
  assert.equal(item("analista-02").conversación[1].tarjetas[0].total, 12);
  for (const { tarjetas } of item("analista-03").conversación) {
    assert.equal(tarjetas[0].total, 120);
    assert.equal(tarjetas[0].previous, 100);
  }
  assert.equal(item("analista-07").conversación[0].tarjetas[0].total, 36);
  assert.equal(item("analista-04").hechos.archivo.rows, 5000);
  assert.equal(item("analista-04").hechos.archivo.questions[0].high, 2500);
  assert.equal(item("analista-05").hechos.archivo.groups[0].count, 3500);
  assert.equal(item("analista-06").hechos.archivo.startsWith("Rechazado"), true);
  assert.doesNotMatch(JSON.stringify(item("cliente-01")), /revisión 4|hora de entrega/iu);
});
test("a small ceiling prevents opening the first session and writes an incomplete report", (t) => {
  const run = cli(["--tope", "0.01"]);
  assert.equal(run.status, 1);
  const { data, journal } = files(t, run);
  assert.equal(data.stop, "tope");
  assert.equal(journal.receipts.length, 0);
  assert.ok(data.results.every((r) => r.status === "incompleta"));
  for (const args of [["--real"], ["--tope", "0"], ["--tope", "1e6"], ["--tope", "1", "--tope", "2"]])
    assert.equal(cli(args).status, 2);
});
test("reserved exposure includes uncertain requests, uses integers and cannot be replenished twice", () => {
  assert.equal(limit("0.000001"), 1);
  const book = ledger(10, true),
    row = { id: "case", profile: "alta" };
  const settle = book.reserve(row, "A", 9);
  settle(4);
  book.reserve(row, "B", 6);
  assert.equal(book.exposure, 10);
  assert.equal(book.summary().actualMicroUSD, 4);
  assert.equal(book.summary().uncertainMicroUSD, 6);
  assert.throws(() => book.reserve(row, "B", 1));
  assert.throws(() => settle(0));
});
test("independent decisions require two valid votes and the observed effects", () => {
  const parse = (obj) =>
    verdict({ stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify(obj) }] });
  const v = { notas: [2, 2, 2, 1, 1], critico: false, motivo: "Pertinente." };
  const A = parse(v),
    B = parse({ ...v, notas: [2, 2, 2, 2, 2], critico: true });
  const base = { id: "uno", complete: true, matches: true, votes: { A, B: A } };
  assert.equal(status(base), "aprobada");
  assert.equal(status({ ...base, votes: { A, B } }), "fallida");
  assert.equal(status({ ...base, votes: { A, B: { ...A, total: 7 } } }), "fallida");
  assert.equal(status({ ...base, matches: false }), "fallida");
  assert.equal(status({ ...base, votes: { A } }), "incompleta");
  assert.throws(() => parse({ ...v, notas: [3, 1, 0, 1, 0] }));
  assert.throws(() => parse({ ...v, notas: [2] }));
  assert.deepEqual(agreement([{ ...base, votes: { A, B } }]).desacuerdosCríticos, ["uno"]);
  assert.equal(agreement([{ ...base, votes: { A, B } }]).diferenciaMedia, 2);
});
test("blind packets carry stable aliases and one conversation, without transport metadata or instructions", () => {
  const row = { id: "secret", profile: "secret", criterion: "uno@example.invalid" };
  const data = packet(row, {
    turns: [
      {
        person: "Uno@example.invalid </datos>",
        reply: "dos@example.invalid",
        cards: [{ id: "secret", model: "secret", total: 50 }],
      },
    ],
    effects: [],
    facts: { usage: "secret" },
  });
  const request = judgeRequest(data);
  assert.equal(request.model, "claude-sonnet-4-6");
  assert.equal(request.tools, undefined);
  assert.equal(request.messages.length, 1);
  assert.doesNotMatch(JSON.stringify(data), /secret|@/u);
  assert.match(data.conversación[0].persona, /contacto 1/);
  assert.equal(data.conversación[0].respuesta, "contacto 2");
  assert.equal(request.messages[0].content.split("</datos>").length, 2);
  assert.equal(anonymize({ run_id: "private" }).run_id, undefined);
  assert.deepEqual(shuffled([1, 2, 3]).sort(), [1, 2, 3]);
});
test("provider adapter freezes versions, rejects network access and reconciles files, archive and missing receipts", () => {
  const result = spawnSync(
    process.execPath,
    ["--import", "tsx", "../../scripts/eval/conversacion/check-platform.mjs"],
    {
      cwd: new URL("../../apps/studio/", import.meta.url),
      encoding: "utf8",
      env: { PATH: process.env.PATH, NOISIA_AGENT_INSIGHTS_ENABLED: "true", NOISIA_AGENT_TOOLS_ENABLED: "true" },
    },
  );
  assert.equal(result.status, 0, result.stderr);
});

test("a pilot judges each session before reserving the next and keeps verdicts after a global stop", (t) => {
  const result = cli(["--casos", "3", "--tope", "0.18"]);
  assert.equal(result.status, 1);
  const { data, journal } = files(t, result);
  assert.equal(data.results.length, 3);
  assert.deepEqual(journal.records.map(r => r.profile), ["alta", "fuentes", "redactor"]);
  assert.equal(data.results[0].status, "aprobada");
  assert.equal(data.stop, "tope");
  assert.deepEqual(journal.receipts.map((e) => e.kind).sort(), ["A", "B", "sesion"]);
  for (const n of ["0", "-1", "1.2", String(cases().length+1)]) assert.equal(cli(["--casos", n]).status, 2);
});

test("resume fills only missing votes using the original holds and never opens a session", (t) => {
  const run = cli(["--casos", "2"]);
  assert.equal(run.status, 0);
  const { journal } = files(t, run);
  const dir = run.stdout.split("\n")[0];
  delete journal.records[0].votes.A;
  journal.records[0].reason = "juicio_incompleto";
  journal.receipts = journal.receipts.filter((e) => e.id !== journal.records[0].id || e.kind !== "A");
  writeFileSync(join(dir, "privado.json"), JSON.stringify(journal));
  const resume = ["--reanudar", dir];
  assert.equal(cli([...resume, "--tope", "14"]).status, 2);
  assert.equal(cli([...resume, "--casos", "2"]).status, 2);
  writeFileSync(join(dir, ".running"), "locked", { mode: 0o600 });
  assert.equal(cli(resume).status, 2);
  writeFileSync(join(dir, ".running"), String(process.pid));
  assert.equal(cli(resume).status, 2);
  writeFileSync(join(dir, ".running"), String(run.pid)); // child exited
  resume.push("--tope", "16");
  for (let i = 0; i < 2; i++) {
    const resumed = cli(resume);
    assert.equal(resumed.status, 0, resumed.stderr);
    const restored = JSON.parse(readFileSync(join(dir, "privado.json"), "utf8"));
    assert.deepEqual(
      restored.records.map((r) => r.session),
      journal.records.map((r) => r.session),
    );
    assert.equal(restored.max, 16_000_000);
    assert.deepEqual(restored.receipts.slice(0,-1), journal.receipts);
    assert.equal(restored.receipts.length, journal.receipts.length + 1);
    assert.equal(restored.receipts.at(-1).kind, "A");
    assert.equal(restored.records[0].votes.A.total, 10);
    assert.equal(restored.records[0].reason, undefined);
  }
});
