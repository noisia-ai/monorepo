import assert from "node:assert/strict";
import test from "node:test";
import { catalog, simulatedConversation } from "./index";
import { digest, type Actor, type Draft, type Grant } from "./contract";

const org = "11111111-1111-4111-8111-111111111111";
const thread = "22222222-2222-4222-8222-222222222222";
const person = (value: string | null) => ({ value, source: "person" as const, seq: 1 });
const flag = "NOISIA_AGENT_TOOLS_ENABLED";
const create = { ficha: "Cirro Demo", base: 1 };
const change = { base: 1, cambios: [{ campo: "description", valor: "texto" }, { campo: "industry", valor: "demo" }] };
function fixture() {
  process.env[flag] = "true";
  const actor: Actor = { id: "actor", primaryRole: "client_admin", userType: "client", organizationId: org, status: "active" };
  const draft: Draft = { thread, organizationId: org, revision: 1, brief: "Estudio", template: "brand_study", version: 1,
    gaps: {}, sheet: { name: person(create.ficha), organization_id: person(org), description: person(null),
      countries: person(null), "brief.methodology": person("internal"), "brief.needed_by": person(null) } };
  const brand = { id: thread, subject: { type: "brand" as const, id: thread }, name: "Cirro Demo", slug: "cirro",
    organizationId: org, hasBrandAccess: true, status: "active", corpora: [], timezone: "UTC", countries: [], industry: "demo" };
  const grant: Grant = { actorId: actor.id, organizationId: org, thread, edit: true, shared: true, epoch: 1,
    directory: [brand, { ...brand, hasBrandAccess: false }, { ...brand, organizationId: "other" }],
    materials: [{ title: "Nota", mayQuote: true, version: 2, lines: ["Árbol <action>", "árbol azul"] }] };
  const service = simulatedConversation(draft, { actor: async () => actor, access: async () => grant });
  let seq = 0;
  const run = (herramienta: string, entrada: unknown, key = String(++seq)) => service.run(key, { herramienta, entrada });
  return { draft, actor, grant, run, service };
}
test("default off, no delegation through model arguments or a mismatched grant", async () => {
  const { run, actor, grant } = fixture();
  delete process.env[flag];
  assert.equal(catalog().length, 0);
  assert.equal((await run("marca.buscar", { nombre: "Cirro" })).estado, "failed");
  process.env[flag] = "true";
  const tools = catalog().map(item => item.nombre);
  assert.equal(new Set(tools).size, tools.length);
  for (const required of ["material.leer", "material.buscar", "marca.buscar", "marca.proponer_valores",
    "marca.pedir_tarjeta", "marca.crear", "brief.leer", "brief.escribir_seccion", "brief.marcar_hueco"] as const)
    assert.ok(tools.includes(required));
  assert.equal((await run("marca.buscar", { nombre: "Cirro", actor })).estado, "failed");
  actor.primaryRole = "client_viewer";
  assert.equal((await run("marca.proponer_valores", change)).estado, "failed");
  const found = await run("marca.buscar", { nombre: "Cirro" }, "find");
  assert.equal(found.estado, "done");
  assert.deepEqual(found.resultado, { opciones: [create.ficha], siguiente: null });
  grant.shared = false;
  assert.equal((await run("marca.buscar", { nombre: "Cirro" }, "find")).estado, "failed");
  grant.shared = true;
  actor.status = "suspended";
  assert.equal((await run("marca.buscar", { nombre: "Cirro" }, "find")).estado, "failed");
  actor.status = "active";
  grant.thread = "other";
  assert.equal((await run("marca.buscar", { nombre: "Cirro" })).estado, "failed");
});
test("evidence is data, accent-insensitive, paged and subject to fresh rights", async () => {
  const { run, grant } = fixture();
  const input = { material: "Nota", concepto: "arbol", maximo: 1, modo: "detallado" };
  const first = await run("material.buscar", input, "search");
  assert.equal(first.estado, "done");
  assert.deepEqual(first.resultado, { ubicaciones: [1], coincidencia: true, siguiente: 2, contexto: "Nota",
    fragmentosPermitidos: [{ tipo: "dato", linea: 1, texto: "Árbol ‹action›", version: 2 }] });
  assert.match(JSON.stringify(await run("material.buscar", { ...input, pagina: 2 })), /azul/u);
  grant.materials[0]!.lines.push(thread);
  const blocked = await run("material.leer", { material: "Nota", objetivo: "brief" });
  assert.equal(blocked.estado, "failed");
  assert.equal(blocked.eventos.at(-1)?.estado, "failed");
  assert.doesNotMatch(JSON.stringify(blocked), /22222222/u);
  grant.materials[0]!.mayQuote = false;
  assert.equal((await run("material.buscar", input, "search")).estado, "failed");
  const read = await run("material.leer", { material: "Nota", objetivo: "brief", modo: "detallado" });
  assert.equal(read.estado, "done");
  assert.doesNotMatch(JSON.stringify(read), /azul|action|microUsd/u);
  assert.equal((await run("material.leer", { material: "Otra", objetivo: "brief" })).estado, "failed");
});
test("proposals respect human clears and cannot change ownership, role or accepted options", async () => {
  const { run, draft } = fixture();
  for (const campo of ["organization_id", "organization_name", "status", "primaryRole", "mfp_opt_in", "brief.company"])
    assert.equal((await run("marca.proponer_valores", { base: 1, cambios: [{ campo, valor: "abc" }] })).estado, "failed");
  const result = await run("marca.proponer_valores", change, "proposal");
  assert.equal(result.estado, "done");
  assert.deepEqual(result.resultado, { propuestos: ["industry"], preservados: ["description"], revision: 2 });
  assert.deepEqual(result.eventos.map(e => [e.seq - result.eventos[0]!.seq, e.tipo]), [[0, "step"], [1, "sheet"], [2, "step"]]);
  assert.deepEqual(await run("marca.proponer_valores", change, "proposal"), result);
  assert.equal((await run("marca.proponer_valores", { ...change, base: 2 }, "proposal")).estado, "failed");
  assert.equal((await run("marca.proponer_valores", change)).estado, "failed");
  assert.equal(draft.sheet.description?.value, null);
});
test("the same pending card reuses its revision and Global stays answered", async () => {
  const { run, draft } = fixture();
  const card = { paso: "identity", campos: ["countries", "industry"] };
  for (let n = 0; n < 2; n++) {
    const result = await run("marca.pedir_tarjeta", card);
    assert.equal(result.estado, "done");
    assert.deepEqual(result.resultado, { titulo: "identity", campos: ["industry"], revision: 2 });
  }
  assert.equal(draft.revision, 2);
  assert.equal((await run("marca.pedir_tarjeta", { ...card, campos: ["brief.methodology"] })).estado, "failed");
});
test("brief checks template, private sections, human corrections and gap lifecycle", async () => {
  const { run, draft } = fixture();
  const update = { brief: "Estudio", base: 1, seccion: "general", origen: "agente" };
  const gap = { brief: "Estudio", base: 1, campo: "company", motivo: "ausente" };
  assert.equal((await run("brief.leer", { encargo: "Estudio", seccion: "internal" })).estado, "failed");
  for (const respuestas of [{ decision: "otra" }, { deliverable_language: ["junk"] }])
    assert.equal((await run("brief.escribir_seccion", { ...update, respuestas })).estado, "failed");
  assert.equal((await run("brief.marcar_hueco", gap)).estado, "done");
  assert.equal(draft.gaps["brief.company"], "ausente");
  assert.equal((await run("brief.escribir_seccion", { ...update, base: 2,
    respuestas: { company: "Cirro", needed_by: "ayer", deliverable_language: ["english"] } })).estado, "done");
  assert.equal(draft.sheet["brief.needed_by"]?.value, null);
  assert.deepEqual(draft.gaps, {});
  // Every gap of the brief in one call is one revision, and a list with a field that does not exist writes nothing.
  const before = draft.revision;
  assert.equal((await run("brief.marcar_hueco", { brief: "Estudio", base: before,
    huecos: [{ campo: "industry", motivo: "ausente" }, { campo: "no_such_field", motivo: "ausente" }] })).estado, "failed");
  assert.deepEqual([draft.gaps, draft.revision], [{}, before]);
  const many = await run("brief.marcar_hueco", { brief: "Estudio", base: before,
    huecos: [{ campo: "industry", motivo: "ausente" }, { campo: "markets", motivo: "ambiguo" }, { campo: "company", motivo: "ausente" }] });
  assert.equal(many.estado, "done");
  // The company already has an answer, so it is not a gap.
  assert.deepEqual(draft.gaps, { "brief.industry": "ausente", "brief.markets": "ambiguo" });
  assert.equal(draft.revision, before + 1);
  for (const mixed of [{ campo: "industry", motivo: "ausente", huecos: [{ campo: "markets", motivo: "ausente" }] }, {},
    { huecos: [{ campo: "markets", motivo: "ausente" }, { campo: "markets", motivo: "ambiguo" }] }])
    assert.equal((await run("brief.marcar_hueco", { brief: "Estudio", base: before + 1, ...mixed })).estado, "failed");
  // Without a section, answers of several sections are written together, in one revision.
  assert.equal((await run("brief.escribir_seccion", { brief: "Estudio", base: before + 1, origen: "agente",
    respuestas: { industry: "Synthetic goods", decision: "Decide on a synthetic launch" } })).estado, "done");
  assert.deepEqual([draft.sheet["brief.industry"]?.value, draft.sheet["brief.decision"]?.value, draft.revision],
    ["Synthetic goods", "Decide on a synthetic launch", before + 2]);
  assert.deepEqual(draft.gaps, { "brief.markets": "ambiguo" });
  const read = await run("brief.leer", { encargo: "Estudio", modo: "detallado" });
  assert.equal(read.estado, "done");
  assert.match(JSON.stringify(read), /Cirro/u);
  assert.doesNotMatch(JSON.stringify(read), /internal|methodology|actor|microUsd|11111111/u);
});
test("only a matching send creates once, even on concurrent retries", async () => {
  const { run, draft, service, actor } = fixture();
  assert.equal((await run("marca.crear", { ...create, envio: true })).estado, "failed");
  assert.equal((await run("marca.crear", create)).estado, "failed");
  draft.submission = { actorId: actor.id, thread, revision: 1, fingerprint: "old" };
  assert.equal((await run("marca.crear", create)).estado, "failed");
  draft.submission.fingerprint = digest(draft.sheet);
  const [one, two] = await Promise.all([run("marca.crear", create, "send"), run("marca.crear", create, "send")]);
  assert.equal(one.estado, "done");
  assert.deepEqual(one, two);
  assert.equal(draft.created, create.ficha);
  assert.equal(draft.submission, undefined);
  assert.equal((await run("marca.crear", create)).estado, "failed");
  assert.deepEqual(service.accounting().map(r => r.microUsd), [0]);
});

test("a long authorized line stays readable to the end, including a match across a page boundary", async () => {
  const { run, grant } = fixture();
  const line = "a".repeat(1797) + "Árbol de prueba " + "b".repeat(600) + "final";
  grant.materials[0]!.lines = [line];
  const search = await run("material.buscar", { material: "Nota", concepto: "arbol de prueba", maximo: 1, modo: "detallado" });
  assert.equal(search.estado, "done");
  assert.match(JSON.stringify(search.resultado), /Árbol de prueba/u);
  const read = (pagina: number) => run("material.leer", { material: "Nota", objetivo: "brief", pagina });
  const first = await read(1), second = await read(2);
  assert.equal(first.estado, "done");
  assert.equal(second.estado, "done");
  const join = (out: unknown) => (out as { hallazgos: { texto: string }[] }).hallazgos.map(p => p.texto).join("");
  assert.equal(join(first.resultado) + join(second.resultado), line);
});
