import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { catalog, simulatedConversation, sharedBriefResponse } from "./index";
import { reviewIntent, shareIntent } from "./reviews";
import type { Actor, Grant, Draft } from "./contract";

function fixture() {
  process.env.NOISIA_AGENT_TOOLS_ENABLED = "true";
  const team: Actor = { id: "staff", primaryRole: "analyst", userType: "noisia_internal", status: "active", organizationId: null };
  const client: Actor = { id: "reader", primaryRole: "client_admin", userType: "client", organizationId: "org", status: "active" };
  const draft: Draft = { thread: "thread", organizationId: "org", revision: 1, brief: "Encuesta", template: "brand_study",
    version: 1, gaps: {}, sheet: {
      "brief.company": { value: "Visible", source: "person", seq: 1 },
      "brief.needed_by": { value: "TRANSCRIPT", source: "call", seq: 1 },
      "brief.methodology": { value: "PRIVATE_NOTE", source: "person", seq: 1 }
    } };
  const grant: Grant = { thread: draft.thread, actorId: team.id, organizationId: "org", epoch: 1, shared: true, edit: true,
    directory: [{ id: "workspace", subject: { type: "brand", id: "brand" }, name: "Ejemplo", slug: "demo",
      organizationId: "org", hasBrandAccess: true, status: "active", corpora: [], timezone: "UTC", countries: [], industry: "demo" }],
    materials: [{ title: "PRIVATE_NOTE", lines: ["TRANSCRIPT"], mayQuote: true, version: 1 }],
    review: { brand: "brand", mayShare: true, participants: [{ label: "Participante", actor: client, brand: "brand", canEdit: true }] } };
  const server = (person: Actor) => ({ actor: async () => person, access: async () => ({ ...grant, actorId: person.id }) });
  let seq = 0;
  const connect = (actor: Actor) => {
    const service = simulatedConversation(draft, server(actor));
    return (herramienta: string, entrada: unknown, key = String(++seq)) => service.run(key, { herramienta, entrada });
  };
  const run = connect(team);
  const propose = (valor: string, base = 1) => ({ brief: draft.brief, campo: "company", base, valor, origen: "agente" });
  const resolve = async (decision: string, propuesta: string, valor?: string) => {
    const input = { brief: draft.brief, base: draft.revision, propuesta, decision, ...(valor ? { valor } : {}) };
    grant.review!.humanIntent = reviewIntent(team, draft, "brand", "brief.resolver_revision", input);
    return run("brief.resolver_revision", input);
  };
  const share = async (revision = 1) => {
    const args = { brief: draft.brief, revision, destinatario: "Participante", acceso: "editar" as const };
    grant.review!.humanIntent = shareIntent(team, draft, "brand", client.id, args);
    const result = await run("brief.compartir_revision", { ...args, modo: "detallado" }, "publish");
    assert.equal(result.estado, "done");
    assert.doesNotMatch(JSON.stringify(result.eventos), /#brief/);
    return (result.resultado as { enlace: string }).enlace;
  };
  return { team, client, draft, grant, server, connect, run, propose, resolve, share };
}

test("proposals leave the source unchanged, stale accepts fail, and a person's edit wins", async () => {
  const { draft, run, propose, resolve } = fixture();
  for (const key of ["brief.proponer_cambio", "brief.resolver_revision", "brief.compartir_revision", "brief.revocar"])
    assert.ok(catalog().some(tool => tool.nombre === key));
  const list = await Promise.all(["A", "B"].map(text => run("brief.proponer_cambio", propose(text))));
  assert.ok(list.every(r => r.estado === "done"));
  assert.equal(draft.sheet["brief.company"]!.value, "Visible");
  assert.equal((await resolve("editar", "Cambio 1", "Corrección")).estado, "done");
  assert.equal((await resolve("aceptar", "Cambio 2")).estado, "failed");
  assert.equal((await resolve("rechazar", "Cambio 2")).estado, "done");
  assert.equal(draft.sheet["brief.company"]!.value, "Corrección");
  assert.equal(draft.revision, 2);
  const material = await run("brief.proponer_cambio", { ...propose("C", 2), origen: "material" });
  assert.equal(material.estado, "done");
  assert.equal((await resolve("aceptar", (material.resultado as { propuesta: string }).propuesta)).estado, "done");
  assert.equal(draft.sheet["brief.company"]!.value, "C");
});

test("optimistic version covers two dispatchers writing proposals to one server draft", async () => {
  const { draft, team, connect, propose } = fixture();
  const results = await Promise.all(["A", "B"].map(v => connect(team)("brief.proponer_cambio", propose(v))));
  assert.ok(results.some(r => r.estado === "done"));
  assert.equal(results.filter(r => r.estado === "done").length, Object.keys(draft.reviews!.proposals).length);
  assert.equal(draft.revision, 1);
});

test("the chosen historical copy alone reaches JSON, rendered markup and hydration, including after revocation", async () => {
  const { draft, run, propose, resolve, share, server, client, grant, connect } = fixture();
  await run("brief.proponer_cambio", propose("NEW_PRIVATE"));
  await resolve("aceptar", "Cambio 1");
  const enlace = await share();
  const read = async (status: number) => {
    const response = await sharedBriefResponse(draft, server(client), enlace);
    assert.equal(response.status, status);
    assert.match(response.headers.get("Cache-Control")!, /no-store/u);
    const data = await response.json();
    const payload = JSON.stringify(data);
    const html = renderToStaticMarkup(createElement("article", null, data.respuestas?.company ?? data.error));
    const hydration = renderToStaticMarkup(createElement("main", { "data-model": payload }));
    for (const text of [payload, html, hydration]) {
      assert.doesNotMatch(text, /TRANSCRIPT|PRIVATE_NOTE|NEW_PRIVATE|#brief|methodology|thread|materials/u);
      if (status === 200) assert.match(text, /Visible/u);
      else assert.doesNotMatch(text, /Visible|Encuesta/u);
    }
  };
  await read(200);
  grant.review!.link = enlace;
  const asClient = connect(client);
  const args = { encargo: draft.brief, modo: "detallado" };
  assert.equal((await asClient("brief.leer", args, "cached")).estado, "done");
  assert.equal((await asClient("brief.proponer_cambio", propose("Sugerencia"))).estado, "failed");
  assert.equal((await run("brief.revocar", { brief: draft.brief, enlace })).estado, "done");
  await read(404);
  const replay = { brief: draft.brief, revision: 1, destinatario: "Participante", acceso: "editar", modo: "detallado" };
  for (const key of ["publish", "other"]) {
    assert.equal((await run("brief.compartir_revision", replay, key)).estado, "failed");
  }
  assert.equal((await asClient("brief.leer", args, "cached")).estado, "failed");
  assert.equal(Object.keys(draft.reviews!.proposals).length, 0);
});

test("a link cannot impersonate its recipient, revive a suspended user or grant team access", async () => {
  const { run, client, grant, server, draft, share, connect, propose } = fixture();
  const action = { brief: draft.brief, revision: 1, destinatario: "Participante", acceso: "editar" };
  assert.equal((await run("brief.compartir_revision", action)).estado, "failed");
  const link = await share();
  for (const change of [{ id: "other" }, { organizationId: "elsewhere" }, { status: "suspended" }])
    assert.equal((await sharedBriefResponse(draft, server({ ...client, ...change }), link)).status, 404);
  grant.review!.link = link;
  const asClient = connect(client);
  for (const [tool, input] of [
    ["brief.compartir_revision", action], ["brief.revocar", { brief: draft.brief, enlace: link }],
    ["brief.proponer_cambio", { ...propose("Text"), origen: "persona" }],
    ["brief.proponer_cambio", { ...propose("Text"), campo: "methodology" }],
    ["brief.proponer_cambio", { ...propose("Text"), primaryRole: "analyst" }],
    ["material.leer", { material: "PRIVATE_NOTE", objetivo: "brief" }],
    ["brief.resolver_revision", { brief: draft.brief, base: 1, propuesta: "Cambio 1", decision: "aceptar" }]
  ] as const) {
    const denied = await asClient(tool, input);
    assert.equal(denied.estado, "failed");
    assert.doesNotMatch(JSON.stringify(denied), /PRIVATE_NOTE|TRANSCRIPT|#brief/u);
  }
  client.primaryRole = "client_viewer";
  assert.equal((await asClient("brief.proponer_cambio", propose("Text"))).estado, "failed");
  grant.directory[0]!.hasBrandAccess = false;
  assert.equal((await sharedBriefResponse(draft, server(client), link)).status, 404);
});

test("a shared revision remains available to another recipient after an editorial change", async () => {
  const { draft, team, client, grant, run, share, server } = fixture();
  const first = await share();
  const gap = await run("brief.marcar_hueco", { brief: draft.brief, base: 1, campo: "needed_by", motivo: "ambiguo" });
  assert.equal(gap.estado, "done");
  assert.equal(draft.revision, 2);
  const other = { ...client, id: "second" };
  grant.review!.participants!.push({ actor: other, label: "Segunda", brand: "brand", canEdit: false });
  const input = { brief: draft.brief, revision: 1, destinatario: "Segunda", acceso: "leer" as const };
  grant.review!.humanIntent = shareIntent(team, draft, "brand", other.id, input);
  const next = await run("brief.compartir_revision", { ...input, modo: "detallado" });
  assert.equal(next.estado, "done");
  const link = (next.resultado as { enlace: string }).enlace;
  assert.notEqual(first, link);
  const data = await (await sharedBriefResponse(draft, server(other), link)).json();
  assert.equal(data.revision, 1);
  assert.equal(data.respuestas.company, "Visible");
});

test("expiry invalidates reads and receipts, a fresh send renews access and remains revocable", async t => {
  const clock = t.mock.method(Date, "now", () => 1800000000000);
  const { draft, client, grant, server, share, run, connect, team } = fixture();
  const old = await share();
  const read = (fragment: string) => sharedBriefResponse(draft, server(client), fragment);
  grant.review!.link = old;
  const cached = connect(client);
  const open = () => cached("brief.leer", { encargo: draft.brief }, "open");
  assert.equal((await open()).estado, "done");
  const deadline = Date.now() + 30 * 86400000;
  clock.mock.mockImplementation(() => deadline - 1);
  assert.equal((await read(old)).status, 200);
  clock.mock.mockImplementation(() => deadline);
  const expired = await read(old);
  assert.equal(expired.status, 410);
  const body = await expired.text();
  assert.match(body, /caducó/u);
  assert.doesNotMatch(body, /TRANSCRIPT|PRIVATE_NOTE|Visible|#brief/u);
  assert.equal((await open()).estado, "failed");
  assert.equal((await sharedBriefResponse(draft, server({ ...client, id: "other" }), old)).status, 404);
  delete grant.review!.link;
  const args = { brief: draft.brief, revision: 1, destinatario: "Participante", acceso: "editar" as const };
  assert.equal((await run("brief.compartir_revision", { ...args, modo: "detallado" }, "publish")).estado, "failed");
  grant.review!.humanIntent = shareIntent(team, draft, "brand", client.id, args);
  const next = await run("brief.compartir_revision", { ...args, modo: "detallado" }, "renew");
  assert.equal(next.estado, "done");
  const enlace = (next.resultado as { enlace: string }).enlace;
  assert.notEqual(enlace, old);
  assert.equal((await read(enlace)).status, 200);
  assert.equal((await read(old)).status, 410);
  assert.equal((await run("brief.revocar", { brief: draft.brief, enlace })).estado, "done");
  assert.equal((await read(enlace)).status, 404);
});

test("skills share explicit facts and only the selected revision while rights remain current", async t => {
  const old = process.env.NOISIA_AGENT_ENABLED;
  t.after(() => {
    if (old === undefined) delete process.env.NOISIA_AGENT_ENABLED;
    else process.env.NOISIA_AGENT_ENABLED = old;
  });
  const {readSkillMemory,skillContext} = await import("./skill-memory");
  const {draft, team, client, grant, share, run} = fixture();
  grant.review!.link = await share();
  const scope = { organization:"org", brand:"brand", workspace:"workspace", thread:draft.thread };
  draft.sheet.name = {source:"person", seq:4, value:"Ejemplo"};
  draft.sheet.industry = {source:"agent", seq:5, value:"PRIVATE_GUESS"};
  draft.sheet["brief.company"] = {source:"person", seq:6, value:"UNSHARED"};
  const vocabulary = [
    {key:"term",term:"Validado",source:"person" as const,author:"editor",revision:1},
    {key:"term",term:"SUGGESTION",source:"approved" as const,author:"reviewer",revision:2},
  ];
  const memory = (actor: Actor, request = scope) => readSkillMemory(request, {
    actor:async()=>actor,
    read:async()=>({grant:{...grant,actorId:actor.id}, draft, scope, authors:{name:"editor"}, vocabulary})
  });
  process.env.NOISIA_AGENT_ENABLED = "false";
  await assert.rejects(memory(team));
  process.env.NOISIA_AGENT_ENABLED = "true";
  const facts = await memory(team);
  assert.deepEqual(facts.map(f=>[f.origin,f.author,f.revision,f.value]),[
    ["shared_brief","staff",1,"Visible"],["sheet","editor",4,"Ejemplo"],["vocabulary","editor",1,"Validado"]
  ]);
  assert.doesNotMatch(JSON.stringify(skillContext(facts)),/PRIVATE|UNSHARED|SUGGESTION|TRANSCRIPT|editor|staff|#brief/u);
  assert.deepEqual(await memory(client), [facts[0]]);
  for (const key of Object.keys(scope)) await assert.rejects(memory(team,{...scope,[key]:"another"}));
  await assert.rejects(memory({...client,status:"suspended"}));
  grant.directory[0]!.hasBrandAccess = false;
  await assert.rejects(memory(team));
  grant.directory[0]!.hasBrandAccess = true;
  vocabulary.push({...vocabulary[0]!,revision:3, ...{withdrawn:true}});
  assert.ok(!(await memory(team)).some(f=>f.origin==="vocabulary"));
  assert.equal((await run("brief.revocar", {brief:draft.brief,enlace:grant.review!.link})).estado,"done");
  await assert.rejects(memory(client));
  await assert.rejects(memory(team));
});
