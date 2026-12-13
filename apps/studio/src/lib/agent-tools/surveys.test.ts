import assert from "node:assert/strict";
import test from "node:test";
import { unzipSync, zipSync } from "fflate";
import * as xlsx from "xlsx";
import type { SurveyBatch, SurveyStore } from "@noisia/db/agent-survey-batches";
import type { Actor, Draft, Grant } from "./contract";
import { catalog, simulatedConversation } from "./index";
import { surveyFile } from "./survey-file";
import { simulateSurveyClassification, surveyIntent } from "./surveys";

const lote = "Encuesta general", archivo = "respuestas.csv";
const mapeo = { texto: "Respuesta", puntuacion: "NPS" };

function setup(count = 2) {
  process.env.NOISIA_AGENT_TOOLS_ENABLED = "true";
  const rows = new Map<string, SurveyBatch>();
  const store: SurveyStore = { async transact(scope, op, run) {
    const key = [scope.organization, scope.brand, scope.workspace, scope.batch].join("/");
    const { save, result } = run(structuredClone(rows.get(key)));
    if (save) { assert.equal(op, "write"); rows.set(key, structuredClone(save)); }
    return result;
  } };
  const actor: Actor = { id: "actor", primaryRole: "client_admin", userType: "client", organizationId: "org", status: "active" };
  const draft: Draft = { thread: "thread", organizationId: "org", revision: 1, brief: "Encuesta", template: "brand_study",
    version: 1, gaps: {}, sheet: {} };
  const bytes = Buffer.from("Respuesta,NPS,Correo\r\n" + Array.from({ length: count },
    (_, i) => `"Respuesta, ${i}",${i % 11},interno@example.invalid`).join("\r\n"));
  const grant: Grant = { thread: draft.thread, actorId: actor.id, organizationId: "org", epoch: 1, shared: true, edit: true,
    directory: [{ id: "ws", subject: { type: "brand", id: "brand" }, name: "Ejemplo", slug: "demo",
      organizationId: "org", hasBrandAccess: true, status: "active", corpora: [], timezone: "UTC", countries: [], industry: "demo" }],
    materials: [], survey: { workspace: "ws", brand: "brand", canImport: true, store,
      upload: { actor: actor.id, workspace: "ws", filename: archivo, bytes } } };
  const connect = () => {
    const service = simulatedConversation(draft, { actor: async () => actor, access: async () => grant });
    return (herramienta: string, entrada: object = {}, key = herramienta) =>
      service.run(key, { herramienta: "datos." + herramienta, entrada: { lote, modo: "detallado", ...entrada } });
  };
  const current = () => [...rows.values()][0]!;
  const approve = (decision: typeof mapeo | "retirar") => {
    const row = current();
    assert.ok(row.state !== "withdrawn");
    grant.survey!.humanIntent = surveyIntent(actor, grant, lote, row.fingerprint, decision);
  };
  return { actor, grant, draft, current, approve, connect, run: connect() };
}

test("CSV accepts escaped separators, rejects malformed input, formulas, duplicates and invalid UTF-8", async () => {
  setup();
  const parsed = await surveyFile(archivo, Buffer.from('Texto,NPS\n"a, ""b""\nc",2\n'));
  assert.deepEqual(parsed.pending, [['a, "b"\nc', "2"]]);
  for (const text of ['A,B\n"ab,c', 'A,A\nx,y', 'A, a \nx,y', 'A,B\nc', 'A\n =1+1', 'A\nx"y', 'A\n', 'A\na\0b'])
    await assert.rejects(surveyFile(archivo, Buffer.from(text)));
  await assert.rejects(surveyFile(archivo, Buffer.from([255])));
  await assert.rejects(surveyFile("a.xlsx", Buffer.from("not a workbook")));
  await assert.rejects(surveyFile(archivo, Buffer.alloc(5 * 1024 * 1024 + 1)));
});

test("XLSX is isolated, has one sheet, and cannot supply a formula or duplicate columns", async () => {
  setup();
  const book = xlsx.utils.book_new();
  const sheet = xlsx.utils.aoa_to_sheet([["Texto", "NPS"], ["Sí", 9]]);
  xlsx.utils.book_append_sheet(book, sheet, "Entrada");
  const parse = () => surveyFile("ejemplo.xlsx", xlsx.write(book, { type: "buffer", bookType: "xlsx" }));
  assert.deepEqual((await parse()).pending, [["Sí", "9"]]);
  sheet.B2.f = "1+8";
  await assert.rejects(parse());
  delete sheet.B2.f;
  sheet.B1.v = "texto";
  await assert.rejects(parse());
  sheet.B1.v = "NPS";
  xlsx.utils.book_append_sheet(book, sheet, "Otra");
  await assert.rejects(parse());
});

test("5,000 rows survive an interruption and a different dispatcher without duplicates or contact fields", async () => {
  const { run, connect, approve, actor, grant, current } = setup(5000);
  assert.equal(catalog().filter(item => item.nombre.startsWith("datos.")).length, 5);
  const upload = await run("subir", { archivo });
  assert.equal(upload.estado, "done");
  const proposal = await run("proponer_mapeo");
  assert.equal(proposal.estado, "done");
  assert.deepEqual(proposal.resultado, { ...mapeo, columnas: ["Respuesta", "NPS", "Correo"] });
  assert.equal((await run("confirmar_mapeo", { mapeo })).estado, "failed");
  approve(mapeo);
  grant.survey!.afterPart = async n => { if (n === 3) throw Error("private details"); };
  const failed = await run("confirmar_mapeo", { mapeo });
  assert.equal(failed.estado, "failed");
  assert.doesNotMatch(JSON.stringify(failed), /private details|example.invalid/u);
  const status = await run("estado");
  assert.equal(status.estado, "done");
  assert.deepEqual(status.resultado, { estado: "importing", puedeReanudar: true });
  delete grant.survey!.afterPart;
  const resumed = connect();
  for (let i = 0; i < 2; i++) assert.equal((await resumed("confirmar_mapeo", { mapeo })).estado, "done");
  const row = current();
  assert.ok(row.state === "ready");
  assert.equal(new Set(row.parts.map(p => p.receipt)).size, 10);
  const answers = row.parts.flatMap(p => p.answers);
  assert.equal(answers.length, 5000);
  assert.equal(new Set(answers.map(a => a.text)).size, 5000);
  assert.doesNotMatch(JSON.stringify(row), /example.invalid/u);
  assert.doesNotMatch(JSON.stringify(await run("estado")), /5000|receipt|fingerprint|example.invalid|Respuesta/u);
  grant.survey!.canProcess = true;
  await assert.rejects(simulateSurveyClassification(actor, grant, lote));
  const plan = await simulateSurveyClassification({ ...actor, id: "staff", userType: "noisia_internal", primaryRole: "noisia_admin" },
    { ...grant, actorId: "staff" }, lote);
  assert.equal(plan.flatMap(p => p.labels).length, 5000);
  assert.equal(plan[0]?.stages.at(-1), "jev_per_answer");
});

test("fresh brand and import access, explicit confirmation and withdrawal apply to old receipts too", async () => {
  const { actor, grant, run, approve, current, draft } = setup();
  assert.equal((await run("subir", { archivo })).estado, "done");
  assert.equal((await run("proponer_mapeo")).estado, "done");
  assert.equal((await run("retirar")).estado, "failed");
  grant.survey!.canImport = false;
  assert.equal((await run("proponer_mapeo")).estado, "failed");
  grant.survey!.canImport = true;
  grant.survey!.brand = "other";
  assert.equal((await run("estado")).estado, "failed");
  grant.survey!.brand = "brand";
  actor.organizationId = "other";
  assert.equal((await run("estado")).estado, "failed");
  actor.organizationId = "org";
  actor.primaryRole = "client_viewer";
  assert.equal((await run("estado")).estado, "failed");
  actor.primaryRole = "client_admin";
  assert.equal((await run("confirmar_mapeo", { mapeo, humanIntent: true })).estado, "failed");
  approve(mapeo);
  assert.equal((await run("confirmar_mapeo", { mapeo })).estado, "done");
  approve("retirar");
  assert.equal((await run("retirar")).estado, "done");
  assert.deepEqual(current(), { state: "withdrawn" });
  assert.equal((await run("proponer_mapeo")).estado, "failed");
  assert.equal((await run("subir", { archivo })).estado, "failed");
  assert.deepEqual(draft.sheet, {});
});

test("workbook limits cover actual bytes across entries and reject inconsistent sizes", async () => {
  setup();
  const book = xlsx.utils.book_new();
  xlsx.utils.book_append_sheet(book, xlsx.utils.aoa_to_sheet([["Texto"], ["Ejemplo"]]), "Encuesta");
  const parts = unzipSync(xlsx.write(book, { type: "buffer", bookType: "xlsx" }));
  const archive = (n: number) => Buffer.from(zipSync({ ...parts, "folder/one": new Uint8Array(n),
    "folder/two": new Uint8Array(n) }, { level: 1 }));
  const read = (bytes: Buffer) => surveyFile("ejemplo.xlsx", bytes);
  assert.deepEqual((await read(archive(100))).pending, [["Ejemplo"]]);
  const large = archive(8 * 1024 * 1024);
  await assert.rejects(read(large));
  const inconsistent = archive(100);
  const directory = inconsistent.readUInt32LE(inconsistent.length - 6);
  inconsistent.writeUInt32LE(1, directory + 24);
  await assert.rejects(read(inconsistent));
});

test("open answers with contact details cannot reach a confirmed block", async () => {
  for (const text of ["Correo test@example.invalid", "Llamar al +52 (55) 0000-0000", "tel 555.010.1234", "5550000000"]) {
    const { grant, run, approve, current } = setup();
    grant.survey!.upload!.bytes = Buffer.from("Respuesta,NPS\n" + text + ",3");
    assert.equal((await run("subir", { archivo })).estado, "done");
    approve(mapeo);
    const result = await run("confirmar_mapeo", { mapeo });
    assert.equal(result.estado, "failed");
    assert.ok(!JSON.stringify(result).includes(text));
    assert.equal(current().state, "staged");
  }
});
