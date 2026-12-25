import { chatEdit } from "../agent-tools/composition-chat";
import assert from "node:assert/strict";
import test from "node:test";
import { digest } from "../agent-tools/contract";
import {
  managedTurn,
  type RemoteEvent,
  type Result,
  TOOL_CALLS,
  REFUSED_CALLS,
  FINAL_SAVES,
} from "../agent-tools/managed-turn";
import { compose, explore, type Runtime } from "./compose";
import { example, fixture } from "./eval";
import type { Revision } from "@noisia/db/study-book/composition-revisions";
import { allocation, type Unit } from "@noisia/db/study-book/composition-units";
import * as stages from "./units";
import { recoveryStart } from "./recovery";
import * as render from "./render";

const first: RemoteEvent = { kind: "person", id: "start" };
const idle: RemoteEvent = { kind: "idle", reason: "end_turn", id: "end", pending: [] };
const tool = (name: string, id = "event"): RemoteEvent => ({ kind: "tool", id, name, input: {} });
function transport(events: RemoteEvent[]) {
  let data: unknown,
    revision = 0,
    calls = 0,
    sends = 0;
  const snapshots: string[] = [],
    answers: Result[] = [],
    raises: number[] = [];
  const args: Parameters<typeof managedTurn>[0] = {
    profile: "fixed",
    key: "one",
    text: "plan",
    limitCents: 10,
    unit: { cents: 10 },
    meter: { profile: "estudio", version: 1 },
    async authorize() {},
    storage: {
      async read() {
        return { revision: String(revision), data: structuredClone(data) };
      },
      async save(r, v) {
        assert.equal(r, String(revision));
        snapshots.push(JSON.stringify(v));
        data = structuredClone(v);
        return String(++revision);
      },
      async orphan() {
        assert.fail();
      },
    },
    api: {
      async create() {
        return "single";
      },
      async raise(_, n) {
        raises.push(n);
      },
      async send() {
        sends++;
        return "start";
      },
      async *events() {
        yield* events;
      },
      async answer(_, __, r) {
        answers.push(r);
      },
      async cost() {
        return String(sends * 3);
      },
    },
    async execute() {
      calls++;
      return { data: { ok: true } };
    },
  };
  const journal = () =>
    data as {
      active?: string;
      lastCents?: string | null;
      receipts: Record<string, string | null>;
      usageReceipt: { actual: number | null };
      events: Record<string, { result?: Result; sent?: boolean }>;
    };
  return { args, snapshots, answers, raises, journal, calls: () => calls, sends: () => sends };
}
test("8 and 11: exhausting calls answers the last tool and records failure cost before moving on", async () => {
  const t = transport([
    first,
    ...Array.from({ length: TOOL_CALLS + REFUSED_CALLS + 1 }, (_, i) => tool("pagina__leer", String(i))),
    idle,
  ]);
  await assert.rejects(managedTurn(t.args), /tool_limit/);
  assert.equal(t.journal().active, undefined);
  assert.equal(t.journal().usageReceipt.actual, 3);
  assert.equal(t.calls(), TOOL_CALLS);
  assert.equal(t.answers.length, TOOL_CALLS + REFUSED_CALLS + 1);
  assert.equal(t.answers.at(-1)?.error, true);
});
for (const name of [
  "pagina__guardar",
  "corpus__total",
  "pagina__renderizar",
  "compuertas__correr",
  "imagen__generar",
  "citas__captura",
]) {
  test("9: replay an interrupted " + name + " or explicitly refuse a non-repeatable effect", async () => {
    const t = transport([first, tool(name), idle]);
    const original = t.args.storage.save;
    let offline = false;
    t.args.storage.save = async (...args) => {
      if (offline) throw Error("worker_dead");
      return original(...args);
    };
    const effect = t.args.execute;
    t.args.execute = async (...args) => {
      offline = true;
      return effect(...args);
    };
    await assert.rejects(managedTurn(t.args), /worker_dead/);
    offline = false;
    t.args.execute = effect;
    await managedTurn(t.args);
    assert.equal(t.sends(), 1);
    assert.equal(t.answers.length, 1);
    const terminal = name === "imagen__generar" || name === "citas__captura";
    assert.equal(!!t.answers[0]?.error, terminal);
    if (terminal) assert.deepEqual(t.answers[0]?.data, { codigo: "interrumpida" });
    assert.equal(t.calls(), terminal ? 1 : 2);
  });
}
test("10: a temporary metering failure never destroys a good cumulative baseline", async () => {
  const t = transport([first, idle]);
  await managedTurn(t.args);
  let fail = true;
  t.args.api.cost = async () => {
    if (fail) {
      fail = false;
      throw Error("temporary");
    }
    return String(t.sends() * 3);
  };
  await managedTurn({ ...t.args, key: "second" });
  assert.equal(t.journal().lastCents, "6");
  assert.equal(t.journal().usageReceipt.actual, 3);
  t.args.api.cost = async () => null;
  await managedTurn({ ...t.args, key: "third" });
  assert.equal(t.journal().lastCents, "6");
  t.args.api.cost = async () => String(t.sends() * 3);
  await managedTurn({ ...t.args, key: "fourth" });
  assert.equal(t.journal().lastCents, "12");
  assert.equal(t.journal().usageReceipt.actual, 3);
});
test("11: a failed idle settles once, a competing turn cannot settle the active turn", async () => {
  const t = transport([first, { ...idle, reason: "invalid" }]);
  await assert.rejects(managedTurn(t.args), /agent_unavailable/);
  assert.equal(t.journal().active, undefined);
  assert.equal(t.journal().receipts[digest("one")], "3");
  assert.equal(t.journal().usageReceipt.actual, 3);
});
test("11: busy turn waits without sending, charging or failing the new unit", async () => {
  const t = transport([first, idle]);
  t.args.api.send = async () => {
    await assert.rejects(managedTurn({ ...t.args, key: "other" }), /turn_in_progress/);
    assert.equal(t.journal().active, digest("one"));
    return "start";
  };
  await managedTurn(t.args);
  assert.equal(Object.keys(t.journal().receipts).length, 1);
  assert.equal(stages.unitFailure(Error("turn_in_progress")), "wait");
});
test("12: repeated infrastructure failures stop before spending the tool allowance", async () => {
  const t = transport([first, ...Array.from({ length: 7 }, (_, i) => tool("pagina__leer", String(i))), idle]);
  t.args.execute = async () => ({ error: true, data: { codigo: "infraestructura", reintentar: true } });
  await assert.rejects(managedTurn(t.args), /infraestructura/);
  assert.equal(t.answers.length, 7);
  assert.equal(t.journal().usageReceipt.actual, 3);
});
test("14: pinned session tolerates a version and turn limit change", async () => {
  const t = transport([first, idle]);
  await managedTurn(t.args);
  await managedTurn({
    ...t.args,
    key: "more",
    meter: { profile: "estudio", version: 2 },
    limitCents: 12,
    unit: { cents: 12 },
  });
  assert.deepEqual(t.raises, [15]);
  await assert.rejects(managedTurn({ ...t.args, key: "cross", profile: "another" }), /profile_changed/);
});
test("15: every saved snapshot keeps only image hashes and the transport gets the bytes", async () => {
  const t = transport([first, tool("pagina__renderizar"), idle]);
  t.args.execute = async () => ({ data: {}, images: ["synthetic-PNG-data"] });
  await managedTurn(t.args);
  assert.equal(t.answers[0]?.images?.length, 1);
  assert.ok(!t.snapshots.some((s) => s.includes("synthetic-PNG-data")));
  assert.match(JSON.stringify(t.journal().events), /imageHashes/);
});
test("15: accumulated prompt context consumes reserved budget without exceeding the ceiling", () => {
  const history = [{ actual: "10000", reserved: "20000", allowance: "500000", context_bytes: 16000 }] as Unit[];
  assert.ok(allocation(history, { turn: 20000, cap: 500000 }).amount > 20000);
  assert.ok(allocation(history, { turn: 20000, cap: 500000 }).amount <= 490000);
});
function editing() {
  const d = fixture();
  let row: Revision = { id: "initial", revision: 1, document: d };
  const env: Runtime = {
    edition: d.edition,
    sources: async () => example,
    store: {
      async read() {
        return row;
      },
      async replay() {
        return undefined;
      },
      async save(v) {
        row = { ...v, id: v.key, revision: row.revision + 1 };
        return row;
      },
    },
  };
  function slide(title: string, idx = 0) {
    const valor = { ...d.page.slides[idx]!, title };
    return { base_revision: row.revision, cambios: [{ op: "reemplazar", lamina: valor.id, valor }] };
  }
  return { env, d, slide, get: () => row };
}
function chat(env: Runtime): Parameters<typeof chatEdit>[0] {
  return {
    study: "selected", selected: "selected", resume: false,
    review: async () => ({ action: "corregir", revision: 0, section: -1, recipient: "none" }),
    units: async () => [{ name: "listo", status: "done" }],
    read: env.store.read, authorize: async () => {},
  };
}
test("chat records exploracion.agregar when it adds a chart through the page writer", async () => {
  const { env, get, d } = editing();
  const block = d.page.slides.flatMap(s => s.blocks).find(b => b.component === "chart");
  assert.ok(block && block.component === "chart");
  const spec = { ...block.chart, title: { ...block.chart.title, text: "La rapidez distingue el servicio" } };
  const unexpected = async () => assert.fail("unexpected library write");
  const result = await explore(env, { save: unexpected, note: unexpected }, "exploracion.agregar",
    { spec, destino: "s98" }, "add-chart", await chatEdit(chat(env)));
  assert.ok(!result.error, JSON.stringify(result.data));
  assert.equal(get().revision, 2);
  assert.equal(get().origin, "persona");
  assert.equal(get().reason, "chat:exploracion.agregar");
});
test("chat edits a composed selection on the first turn with unit gates and personal authorship", async () => {
  const { env, get, slide } = editing();
  const req = chat(env);
  const edit = await chatEdit(req);
  const write = (title: string) => compose({ ...env, ...edit }, "pagina.guardar", slide(title), title);
  assert.match(JSON.stringify((await write("Otro: pendiente")).data), /dos_puntos_titulo/);
  assert.equal(get().revision, 1);
  assert.ok(!(await write("El tiempo decide")).error);
  assert.equal(get().revision, 2);
  assert.equal(get().origin, "persona");
  assert.equal(get().reason, "chat:pagina.guardar");
  assert.ok(Object.values(get().authorship!).includes("persona"));
  assert.ok((await write("Otra edición sobre una base vieja")).error);
  await assert.rejects(chatEdit({ ...req, seen: "initial" }), /revision_cambio/);
  await assert.rejects(chatEdit({ ...req, resume: true }), /no_disponible/);
  const pinned = { ...req, review: async () => ({ ...(await req.review())!, revision: 1 }) };
  await assert.rejects(chatEdit(pinned), /revision_cambio/);
  assert.equal((await chatEdit({ ...pinned, chain: { base: 1, head: get().id } })).chatBase, 2);
  await assert.rejects(chatEdit({ ...pinned, chain: { base: 1, head: "someone-else" } }), /revision_cambio/);
  await assert.rejects(chatEdit({ ...req, review: async () => ({ ...(await req.review())!, action: "none" }) }), /no_disponible/);
  await assert.rejects(chatEdit({ ...req, selected: "other", previous: req.study }), /no_disponible/);
  await assert.rejects(chatEdit({ ...req, review: async () => undefined }), /no_disponible/);
});
test("chat names the running unit conflict before writing", async () => {
  const { env } = editing();
  await assert.rejects(chatEdit({ ...chat(env), units: async () => [{ name: "lista", status: "running" }] }),
    /composicion_en_curso/);
});
test("chat finishes missing stories in successive revisions and rejects a divergent scene", async () => {
  const { env, d, get } = editing();
  const { story_list, stories } = d;
  delete d.stories;
  delete d.story_list;
  const send = async (name: string, body: object, key: string) =>
    compose({ ...env, ...await chatEdit({ ...chat(env), seen: get().id }) }, name,
      { base_revision: get().revision, ...body }, key);
  env.sources = async () => ({ ...example, rules: [{
    id: "aprobacion", layer: "noisia", status: "aprobada", text: "Revisar la lista",
    check: { kind: "prompt", params: { historias: "una_vez" } },
  }] });
  assert.ok(!(await send("historias.lista", { items: story_list!.items }, "list")).error);
  assert.equal(get().revision, 2);
  assert.match(JSON.stringify((await send("historias.guardar", { cambios: stories }, "early")).data), /lista_sin_aprobar/);
  assert.equal(get().revision, 2);
  const pending = env.sources;
  env.sources = async draft => ({ ...await pending(draft), approvals: { historias: true, plan: true, tres_frases: true } });
  const wrong = structuredClone(stories!);
  wrong.stories[0]!.scenes[0]!.from_slide = "s99";
  assert.match(JSON.stringify((await send("historias.guardar", { cambios: wrong }, "bad")).data), /historias_no_coinciden/);
  assert.equal(get().revision, 2);
  assert.ok(!(await send("historias.guardar", { cambios: stories }, "stories")).error);
  assert.equal(get().revision, 3);
  assert.equal(get().origin, "persona");
  assert.deepEqual((get().document as typeof d).stories, stories);
});

test("8: only introduced findings reject an edit and repeated rejection saves a degraded revision", async () => {
  const { env, slide, d, get } = editing();
  d.page.slides[0]!.title = "Algo: pendiente";
  assert.ok(!(await compose(env, "pagina.guardar", slide("Decisión informada", 1), "a")).error);
  const bad = slide("Otro: pendiente", 2);
  assert.ok((await compose(env, "pagina.guardar", bad, "b")).error);
  assert.ok((await compose(env, "pagina.guardar", bad, "c")).error);
  const accepted = await compose({ ...env, rejections: 2 }, "pagina.guardar", bad, "d");
  assert.ok(!accepted.error);
  assert.ok(get().degraded);
});
test("12: a disconnected repository cannot be presented as a stale revision", async () => {
  const { env } = editing();
  env.store.read = async () => {
    throw Error("ECONNRESET");
  };
  const r = await compose(env, "pagina.leer", {}, "x");
  assert.equal((r.data as { codigo: string }).codigo, "infraestructura");
});
test("13: team edits survive attempts to replace slides, findings, three phrases and stories", async () => {
  const { env, slide, get, d } = editing();
  const human = { ...env, origin: "persona" as const };
  const save = async (name: string, body: object, key: string, who: Runtime) =>
    compose(who, name, { ...body, base_revision: get().revision }, key);
  assert.ok(!(await save("pagina.guardar", slide("Lectura de la persona"), "a", human)).error);
  const findings = structuredClone(d.findings);
  findings.three.repeat = "Lectura de la persona";
  findings.claims[0]!.text = "La decisión depende de la entrega";
  assert.ok(!(await save("hallazgos.guardar", findings, "b", human)).error);
  assert.ok(!(await save("historias.lista", { items: d.story_list!.items }, "c", human)).error);
  const stories = structuredClone(d.stories!);
  stories.stories[0]!.title = "Una decisión de la persona";
  assert.ok(!(await save("historias.guardar", { cambios: stories }, "d", human)).error);
  const before = structuredClone(get().document);
  for (const [name, body] of [
    ["pagina.guardar", slide("Lectura automática")],
    ["hallazgos.guardar", d.findings],
    ["historias.lista", { items: d.story_list!.items }],
    ["historias.guardar", { cambios: d.stories }],
  ] as const) {
    const r = await save(name, body, name, env);
    assert.match(JSON.stringify(r.data), /sugerencia/);
    assert.deepEqual(get().document, before);
  }
});
test("15: validate and shrink image output before sending it to the transport", async () => {
  const { default: sharp } = await import("sharp");
  const { randomBytes } = await import("node:crypto");
  const png = await sharp(randomBytes(2100 * 1024 * 3), { raw: { width: 2100, height: 1024, channels: 3 } })
    .png()
    .toBuffer();
  assert.ok(png.length > 5_000_000);
  const safe = await render.boundedPng(png);
  assert.ok(safe && safe.length < 5_000_000 && safe.readUInt32BE(16) < 1280);
  assert.equal(await render.boundedPng(Buffer.from("broken")), undefined);
});
for (const failure of [
  "unidad_incompleta",
  "revision_incompleta",
  "visual",
  "tool_limit",
  "infraestructura",
  "turn_in_progress",
]) {
  test("8–11: persist the actual outcome before moving on · " + failure, async () => {
    const t = transport([
      first,
      ...Array.from({ length: failure === "tool_limit" ? TOOL_CALLS + 1 : 2 }, (_, i) =>
        tool("pagina__leer", String(i)),
      ),
      idle,
    ]);
    if (failure === "infraestructura") t.args.execute = async () => ({ error: true, data: { codigo: failure } });
    if (failure === "turn_in_progress")
      t.args.authorize = async () => {
        throw Error(failure);
      };
    const result = await stages.runStage({ name: "listo", revision: 1, key: "one" } as Unit, [], {
      async turn() {
        return { paused: (await managedTurn(t.args)).estado === "pausa" };
      },
      async usage() {
        return stages.readUsage(t.journal(), "one");
      },
      async read() {
        return failure === "unidad_incompleta" ? undefined : { id: "a", revision: 2, document: fixture() };
      },
      async review() {
        return [];
      },
      async validate() {
        if (failure === "visual") throw Error("unavailable");
        return ["revision_incompleta"];
      },
    });
    if (failure === "turn_in_progress") {
      assert.equal(result, undefined);
      assert.equal(t.sends(), 0);
      return;
    }
    assert.equal(result?.status, failure === "visual" ? "done" : "failed");
    assert.ok(result?.pending.some((p) => p.includes(failure)));
    assert.equal(result?.actual, 30000);
    assert.equal(t.journal().active, undefined);
    assert.equal(t.journal().usageReceipt.actual, 3);
  });
}

test("11: interrupted send clears a stranded active key without sending it twice", async () => {
  const t = transport([first, idle]);
  const send = t.args.api.send,
    save = t.args.storage.save;
  let offline = false;
  t.args.api.send = async (...args) => {
    offline = true;
    return send(...args);
  };
  t.args.storage.save = async (...args) => {
    if (offline) throw Error("worker_dead");
    return save(...args);
  };
  await assert.rejects(managedTurn(t.args), /worker_dead/);
  offline = false;
  await assert.rejects(managedTurn(t.args), /delivery_unknown/);
  assert.equal(t.journal().active, undefined);
  assert.equal(t.journal().usageReceipt.actual, 3);
  assert.equal(t.sends(), 1);
});

test("12: a bad patch is validation, while a stale revision is a conflict", async () => {
  const { env, slide } = editing();
  const input = slide("Cambio");
  const stale = await compose(env, "pagina.guardar", { ...input, base_revision: 0 }, "stale");
  assert.equal((stale.data as { estado: string }).estado, "revision_cambio");
  input.cambios[0]!.lamina = "s99";
  const invalid = await compose(env, "pagina.guardar", input, "wrong");
  assert.equal((invalid.data as { estado: string }).estado, "validacion");
});
test("9: pending action without a replayed payload gets one refusal before a fresh instruction", async () => {
  const events = [first, tool("pagina__leer"), idle];
  const t = transport(events);
  const save = t.args.storage.save;
  let offline = false;
  t.args.storage.save = async (...args) => {
    if (offline) throw Error("worker_dead");
    return save(...args);
  };
  t.args.execute = async () => {
    offline = true;
    throw Error("worker_dead");
  };
  await assert.rejects(managedTurn(t.args), /worker_dead/);
  offline = false;
  events[1] = { kind: "idle", id: "waiting", reason: "requires_action", pending: ["event"] };
  await managedTurn(t.args);
  assert.equal(t.answers[0]?.error, true);
  assert.equal(t.answers.length, 1);
});

test("10–11: replace only the prior hold backed by a recovered cumulative receipt", async () => {
  const t = transport([first, idle]);
  await managedTurn(t.args);
  t.args.api.cost = async () => null;
  await managedTurn({ ...t.args, key: "missing" });
  assert.equal(stages.readUsage(t.journal(), "missing").actual, null);
  t.args.api.cost = async () => String(t.sends() * 3);
  await managedTurn({ ...t.args, key: "next" });
  const restored = stages.recoveredUsage(t.journal());
  assert.equal(restored("missing"), 30000);
  assert.equal(restored("unrelated"), null);
  assert.equal(stages.readUsage(t.journal(), "next").actual, 30000);
});

test("P3.2.1: a chat edit with a new finding persists on the first submission", async () => {
  const { env, get, slide } = editing();
  const result = await compose(
    { ...env, origin: "persona" },
    "pagina.guardar",
    slide("Otro: pendiente"),
    "person",
  );
  assert.ok(!result.error);
  assert.equal(get().revision, 2);
  assert.equal(get().origin, "persona");
  assert.ok(get().degraded && get().pending?.length);
  assert.equal(get().authorship?.["slide:s01"], "persona");
});

test("P3.2.2: opening, polling and live leases never dispatch a paid turn", async () => {
  const sent: stages.Start[] = [];
  const send = async (s: stages.Start) => {
    sent.push(s);
  };
  for (const row of [
    { name: "plan", status: "running", stale: true },
    { name: "plan", status: "done" },
    { name: "plan", status: "paused" },
  ]) {
    const prior = { ...row, key: "same" } as Unit;
    await stages.dispatchUnit({ op: "select" }, prior, send);
    await stages.dispatchUnit({ op: "select" }, prior, send);
    assert.equal(sent.length, 0);
    assert.equal(stages.unitState(prior), row.status === "paused" ? "paused" : "running");
    await stages.dispatchUnit({ op: "unit", request: "continue" }, prior, send);
    if (row.status === "paused") {
      assert.deepEqual(sent.pop(), { request: "continue", expected: "same" });
      assert.equal(recoveryStart(prior), undefined);
    } else {
      assert.equal(sent.length, 0);
      assert.equal(recoveryStart(prior)?.request, "wake");
    }
  }
  const live = { name: "plan", status: "running", stale: false, key: "same" } as Unit;
  assert.equal(stages.unitState(live), "running");
  await stages.dispatchUnit({ op: "unit", request: "continue" }, live, send);
  assert.equal(sent.length, 0);
});

function stageIO(turn: () => Promise<{ paused: boolean }>, document: unknown = fixture()) {
  const waits: number[] = [];
  return {
    waits,
    turn,
    openingRefs: async () => example.refs,
    async sleep(ms: number) {
      waits.push(ms);
    },
    async read() {
      return { revision: 1, document };
    },
    async usage() {
      return { actual: 30000, bytes: 100 };
    },
    async review() {
      return [];
    },
    async validate() {
      return [];
    },
  };
}
const unit = (name: string) => ({ key: "one", name, revision: 0, thread: "fixed", reserved: "100000" }) as Unit;
for (const code of [
  "agent_unavailable",
  "agent_disconnected",
  "delivery_unknown",
  "unknown_tool",
  "turn_superseded",
  "profile_changed",
  "previous_turn_pending",
  "budget_invalid",
]) {
  test("P3.2.3: preserve delivery and budget guards without granting more · " + code, async () => {
    let attempts = 0;
    const io = stageIO(async () => {
      attempts++;
      throw Error(code);
    });
    const result = await stages.runStage(unit("apertura"), [], io);
    const immediate:Record<string,string>={
      budget_invalid:"presupuesto_invalido", delivery_unknown:"entrega_incierta",
      unknown_tool:"herramienta_incompatible",profile_changed:"perfil_incompatible", previous_turn_pending:"turno_pendiente",
    };
    assert.equal(result?.status, immediate[code] ? "paused" : "done");
    assert.equal(attempts, immediate[code] ? 1 : 3);
    assert.deepEqual(io.waits, immediate[code] ? [] : [5000, 30000]);
    assert.ok(
      result?.pending.includes(immediate[code] ?? "proveedor_no_disponible"),
    );
    assert.equal(result?.pause, undefined);
  });
}
test("P3.2.3: transient failure resumes the same remote turn within the original budget", async () => {
  const events = [first, { ...idle, reason: "invalid" }];
  const t = transport(events);
  const io = stageIO(async () => ({ paused: (await managedTurn(t.args)).estado === "pausa" }));
  io.sleep = async (ms) => {
    io.waits.push(ms);
    events[1] = idle;
  };
  const result = await stages.runStage(unit("apertura"), [], io);
  assert.equal(result?.status, "done");
  assert.deepEqual(io.waits, [5000]);
  assert.equal(t.sends(), 1);
  assert.equal(t.raises.length, 0);
  assert.equal(stages.readUsage(t.journal(), "one").actual, 30000);
});
for (const name of ["plan", "hallazgos"]) {
  test("P3.2.4: automatic recovery of " + name + " also covers legacy degraded rows", async () => {
    const draft = fixture();
    const partial = name === "plan" ? undefined : { ...draft, findings: undefined };
    const rows = [
      { name: "plan", status: "done" as const, degraded: name === "plan" },
      ...(name === "hallazgos" ? [{ name, status: "done" as const, degraded: true }] : []),
    ];
    for (const failure of [undefined, "tool_limit", "infraestructura"]) {
      const io = {
        ...stageIO(async () => {
          if (failure) throw Error(failure);
          return { paused: false };
        }),
        read: async () => ({ revision: 1, document: partial }),
      };
      const outcome = await stages.runStage(unit(name), [], io);
      assert.equal(outcome?.status, "done");
      assert.ok(outcome?.pending.includes("falta_" + name));
    }
    assert.equal(stages.nextStage(rows, partial)?.name, name);
    assert.notEqual(stages.nextStage(rows, draft)?.name, name);
  });
}
test("P3.2.7: saved profile and mount mode changes warn without changing the session", async () => {
  const saved = { ...unit("apertura"), profile_version: 4, sandbox_mode: "mount" as const };
  const io = { ...stageIO(async () => ({ paused: false })), profile: { version: 5, mode: "tools" as const } };
  const result = await stages.runStage(saved, [], io);
  assert.equal(result?.status, "done");
  assert.ok(result?.pending.includes("perfil_cambio"));
  assert.ok(result?.pending.includes("sandbox_cambio"));
  assert.equal(saved.thread, "fixed");
  const same = await stages.runStage(saved, [], { ...io, profile: { version: 4, mode: "mount" } });
  assert.deepEqual(same?.pending, []);
});
test("P3.2.7: old wire schemas are not editorial rejections", async () => {
  const { env } = editing();
  const t = transport([
    first,
    tool("pagina__guardar", "bad"),
    tool("pagina__guardar", "bad2"),
    tool("pagina__guardar", "good"),
    idle,
  ]);
  const seen: number[] = [];
  t.args.execute = async (event, _memory, _remote, authority) => {
    seen.push(authority.rejections ?? 0);
    return compose({ ...env, rejections: authority.rejections }, "pagina.guardar", { old: "shape" }, event.id);
  };
  await managedTurn(t.args);
  assert.deepEqual(seen, [0, 0, 0]);
});
test("P3.2.9: final checks and independent review run even when the last tool was refused", async () => {
  const calls: string[] = [];
  const result = await stages.runStage(unit("listo"), [], {
    ...stageIO(async () => {
      throw Error("tool_limit");
    }),
    async validate() {
      calls.push("validate");
      return ["visual"];
    },
    async review() {
      calls.push("review");
      return [];
    },
  });
  assert.equal(result?.status, "done");
  assert.deepEqual(calls, ["validate", "review"]);
  assert.deepEqual(result.pending, ["tool_limit", "visual"]);
});
test("P3.2.9: latest notices omit old revisions and cap at 50 entries of 200 characters", async () => {
  const { currentPending } = await import("./notices");
  const row = { ...unit("listo"), revision: 1, status: "done" as const, pending: ["obsolete"] };
  const head = {
    id: "head",
    revision: 2,
    document: {},
    pending: Array.from({ length: 71 }, (_, i) => String(i) + "x".repeat(240)),
  };
  const notes = currentPending(row, head);
  assert.equal(notes.length, 50);
  assert.ok(notes.every((s) => s.length <= 200 && !s.includes("obsolete")));
  assert.deepEqual(currentPending({ ...row, revision: 2 }, { ...head, pending: [] }), ["obsolete"]);
});
test("P3.2.9: accepting or dismissing a suggestion consumes just that suggestion", async () => {
  const { editorialChoice } = await import("./compose");
  for (const action of ["accept", "discard"] as const) {
    const { env, get, slide } = editing();
    const change = async (title: string, origin: "turno" | "persona") =>
      compose({ ...env, origin }, "pagina.guardar", slide(title), title);
    await change("Original", "persona");
    await change("Alternativa", "turno");
    await change("Segunda", "turno");
    const head = get();
    assert.equal(head.suggestions?.length, 2);
    await editorialChoice(env, head, action, "choice", 0);
    assert.equal(get().suggestions?.length, 1);
    assert.equal(
      (get().document as typeof env.edition & ReturnType<typeof fixture>).page.slides[0]?.title,
      action === "accept" ? "Alternativa" : "Original",
    );
    await assert.rejects(editorialChoice(env, head, action, "other", 1), /revision_cambio/);
  }
});
test("P3.2.9: a person can explicitly retain their stale stories without rewriting them", async () => {
  const { editorialChoice } = await import("./compose");
  const { env, get, d } = editing();
  get().authorship = { stories: "persona" };
  d.stale = [{ slide: "s01", scenes: ["a/1"] }];
  const before = structuredClone(d.stories);
  await editorialChoice(env, get(), "keepStories", "keep");
  const result = get().document as typeof d;
  assert.deepEqual(result.stories, before);
  assert.equal(result.stale, undefined);
  assert.equal(get().origin, "persona");
});
test("P3.2.9: invalid operation reports the unmet precondition", async () => {
  const { env, slide } = editing();
  const input = slide("Corrección");
  input.cambios[0]!.lamina = "s99";
  const result = await compose(env, "pagina.guardar", input, "bad-slide");
  assert.equal((result.data as { codigo: string }).codigo, "elemento_ausente");
});

test("P3.2.3: a missing study ceiling cannot schedule paid work even before the first turn", () => {
  const before = process.env.NOISIA_STUDY_AGENT_CAP_MICRO_USD;
  try {
    delete process.env.NOISIA_STUDY_AGENT_CAP_MICRO_USD;
    assert.equal(stages.limits(), null);
  } finally {
    if (before !== undefined) process.env.NOISIA_STUDY_AGENT_CAP_MICRO_USD = before;
  }
});

test("P5: a disconnect requires proof of completion before another instruction or budget increase",async()=>{
  const events:RemoteEvent[]=[first];
  const t=transport(events);
  await assert.rejects(managedTurn(t.args),/agent_disconnected/);
  assert.equal(stages.readUsage(t.journal(),"one").actual,null);
  const next={...t.args,key:"new",text:"chapter"};
  await assert.rejects(managedTurn(next),/previous_turn_pending/);
  assert.equal(t.sends(),1);
  assert.deepEqual(t.raises,[]);
  let finished=false;
  t.args.api.ended=async(id,start)=>{
    assert.equal(id,"single");
    assert.equal(start,"start");
    return finished;
  };
  await assert.rejects(managedTurn(next),/previous_turn_pending/);
  assert.equal(t.sends(),1);
  finished=true;
  t.args.api.cost=async()=>String(3*t.sends()+1);
  events.push(idle);
  await managedTurn(next);
  assert.equal(stages.recoveredUsage(t.journal())("one"),40000);
  assert.equal(stages.readUsage(t.journal(),"new").actual,30000);
  assert.equal(t.sends(),2);
});
test("P5: losing the send acknowledgement cannot bypass the previous turn check",async()=>{
  const t=transport([first,idle]);
  const send=t.args.api.send;
  t.args.api.send=async(...args)=>{await send(...args);throw Error("lost");};
  await assert.rejects(managedTurn(t.args),/delivery_unknown/);
  await assert.rejects(managedTurn({...t.args,key:"next"}),/previous_turn_pending/);
  assert.equal(t.sends(),1);
});

for (const scenario of [
  "absent",
  "legacy",
  "delivered",
  "unrelated",
  "running",
  "second failure",
  "not end_turn",
  "cost changed",
  "text changed",
]) {
  test("P5.2: lost send acknowledgement · " + scenario, async () => {
    const { managedTransport } = await import("../agent-tools/managed-transport");
    const events: RemoteEvent[] = [first, idle];
    const t = transport(events);
    await managedTurn(t.args);
    const keys: string[] = [];
    const delivered = scenario === "delivered";
    const absent = scenario === "absent" || scenario === "legacy";
    const sessions = {
      retrieve: async () => ({ status: scenario === "running" ? "running" : "idle" }),
      events: {
        async *list() {
          yield {
            type: "session.status_idle",
            stop_reason: { type: scenario === "not end_turn" ? "requires_action" : "end_turn" },
          };
          yield {
            type: "user.message",
            id: delivered ? "received" : scenario === "unrelated" ? "foreign" : "start",
            content: [{ type: "text", text: delivered ? "chapter" : "plan" }],
          };
        },
        async send(_id: string, _body: unknown, options?: { headers?: Record<string, string> }) {
          keys.push(options?.headers?.["Idempotency-Key"] ?? "");
          if (keys.length === 1 || scenario === "second failure") throw Error("network");
          return { data: [{ type: "user.message", id: "received" }] };
        },
      },
    };
    const api = managedTransport(
      { beta: { sessions } } as unknown as Parameters<typeof managedTransport>[0],
      {} as Parameters<typeof managedTransport>[1],
    );
    Object.assign(t.args.api, {
      send: api.send,
      delivery: api.delivery,
      ended: api.ended,
      cost: async () =>
        delivered || scenario === "cost changed" || (keys.length === 2 && absent) ? "5" : "3",
    });
    events.push({ kind: "person", id: "received" }, { ...idle, id: "second" });
    const unit = { ...t.args, key: "two", text: "chapter", personMessage: "chapter" };
    await assert.rejects(managedTurn(unit), /delivery_unknown/);
    assert.equal(stages.readUsage(t.journal(), "two").actual, null);
    if (scenario === "legacy") {
      const { revision, data } = await unit.storage.read();
      delete (data as { lastMessage?: string }).lastMessage;
      await unit.storage.save(revision, data, "single");
    }
    if (scenario === "text changed") unit.text = "changed review";
    if (delivered || absent) {
      assert.equal((await managedTurn(unit)).estado, delivered ? "entregado" : "siguiente");
      assert.equal((await managedTurn(unit)).estado, delivered ? "entregado" : "siguiente");
      assert.equal(stages.readUsage(t.journal(), "two").actual, 20000);
    } else {
      // A failed resend is ambiguous until we have checked the history again.
      const failed = /delivery_failed/;
      const wait = /previous_turn_pending/;
      await assert.rejects(managedTurn(unit), scenario === "text changed" ? failed : wait);
      await assert.rejects(managedTurn(unit), ["second failure","text changed"].includes(scenario) ? failed : wait);
    }
    assert.deepEqual(keys, Array(absent || scenario === "second failure" ? 2 : 1).fill(digest("two")));
    assert.deepEqual(t.raises, [13]);
  });
}

test("P5.2: only confirmed non-delivery accepts a restart, never an ordinary continue", async () => {
  const requests: stages.Start[] = [];
  const send = async (start: stages.Start) => {
    requests.push(start);
  };
  const paused = { ...unit("plan"), status: "paused", pending: ["entrega_fallida"] } as Unit;
  await stages.dispatchUnit({ op: "unit", request: "continue" }, paused, send);
  await stages.dispatchUnit({ op: "unit", request: "restart" }, { ...paused, pending: ["falta_plan"] }, send);
  await stages.dispatchUnit({ op: "unit", request: "restart" }, paused, send);
  assert.deepEqual(requests, [{ request: "restart", expected: "one" }]);
});

async function lostChapter() {
  const { managedTransport } = await import("../agent-tools/managed-transport");
  const t = transport([first, idle]);
  await managedTurn(t.args);
  const remote = {
    state: "idle",
    received: false,
    sends: 0,
    scans: 0,
    failCost: false,
    beforeCost: () => {},
  };
  const sessions = {
    retrieve: async () => ({ status: remote.state === "running" ? "running" : "idle" }),
    events: {
      async *list() {
        remote.scans++;
        if (remote.state === "unavailable") throw Error("timeout");
        yield {
          type: "session.status_idle",
          stop_reason: { type: remote.state === "action" ? "requires_action" : "end_turn" },
        };
        if (remote.received)
          yield { type: "user.message", id: "chapter", content: [{ type: "text", text: "chapter" }] };
        yield { type: "user.message", id: "start", content: [{ type: "text", text: "plan" }] };
      },
      async send() {
        remote.sends++;
        throw Error("timeout");
      },
    },
  };
  const api = managedTransport(
    { beta: { sessions } } as unknown as Parameters<typeof managedTransport>[0],
    {} as Parameters<typeof managedTransport>[1],
  );
  Object.assign(t.args.api, {
    send: api.send,
    delivery: api.delivery,
    cost: async () => {
      remote.beforeCost();
      return remote.failCost ? null : "3";
    },
  });
  const args = { ...t.args, key: "chapter", text: "chapter" };
  await assert.rejects(managedTurn(args), /delivery_unknown/);
  const stage = (doc: unknown = fixture()) =>
    stages.runStage(
      { ...unit("apertura"), key: args.key },
      [],
      stageIO(async () => ({ paused: (await managedTurn(args)).estado === "pausa" }), doc),
    );
  return { remote, stage, t };
}

for (const reason of ["running", "action", "unavailable", "meter"]) {
  test("813.1 wait in the same session after " + reason, async () => {
    const { remote, stage, t } = await lostChapter();
    remote.state = reason;
    remote.failCost = reason === "meter";
    const waiting = await stage();
    assert.equal(waiting?.status, "paused");
    assert.deepEqual(waiting.pending, ["turno_pendiente"]);
    const sent: stages.Start[] = [];
    const paused = { ...unit("apertura"), key: "chapter", status: waiting.status, pending: waiting.pending };
    for (const request of ["restart", "continue"] as const)
      await stages.dispatchUnit({ op: "unit", request }, paused, async (start) => {
        sent.push(start);
      });
    assert.deepEqual(sent, []);
    assert.equal(recoveryStart(paused)?.expected, "chapter");
    assert.equal(stages.readUsage(t.journal(), "chapter").actual, null);
    remote.state = "idle";
    remote.received = true;
    remote.failCost = false;
    assert.equal((await stage())?.status, "done");
    assert.equal(remote.sends, 1);
    assert.deepEqual(t.raises, [13]);
  });
}

test("813.2 Automatic recovery checks the unfinished previous turn before allowing the next instruction", async () => {
  const events: RemoteEvent[] = [first];
  const t = transport(events);
  await assert.rejects(managedTurn(t.args), /agent_disconnected/);
  let checked = 0;
  t.args.api.ended = async () => ++checked === 2;
  const next = { ...t.args, key: "next", text: "chapter" };
  const io = stageIO(async () => ({ paused: (await managedTurn(next)).estado === "pausa" }));
  const u = { ...unit("apertura"), key: next.key };
  const waiting = await stages.runStage(u, [], io);
  assert.equal(waiting?.status, "paused");
  assert.equal(t.sends(), 1);
  events.push(idle);
  const start = recoveryStart({ ...u, status: waiting.status, pending: waiting.pending });
  assert.equal(start?.request, "continue");
  assert.equal(start?.expected, next.key);
  const finished = (await stages.runStage(u, [], io))?.status === "done";
  assert.equal(checked, 2);
  assert.equal(finished, true);
  assert.equal(t.sends(), 2);
});

test("813.3 delivered without the expected document remains incomplete and never replays tools", async () => {
  const { remote, stage, t } = await lostChapter();
  remote.received = true;
  const doc = fixture();
  doc.page.slides = [];
  const missing = await stage(doc);
  assert.equal(missing?.status, "done");
  assert.ok(missing.pending.includes("unidad_incompleta"));
  assert.equal(remote.sends, 1);
  assert.equal(t.calls(), 0);
  assert.equal(stages.readUsage(t.journal(), "chapter").actual, 0);
});

for (const change of ["running", "arrived"]) {
  test("813.4 recheck delivery immediately before resend when the session changed to " + change, async () => {
    const { remote, stage } = await lostChapter();
    remote.beforeCost = () => {
      if (change === "running") remote.state = "running";
      else remote.received = true;
    };
    const result = await stage();
    assert.equal(remote.sends, 1);
    assert.equal(result?.status, change === "running" ? "paused" : "done");
    if (change === "arrived") assert.ok(remote.scans >= 2);
  });
}

test("813.1 a failed resend only permits restart after fresh proof of idle non-delivery", async () => {
  const { remote, stage } = await lostChapter();
  const attempt = await stage();
  assert.equal(remote.sends, 2);
  assert.deepEqual(attempt?.pending, ["turno_pendiente"]);
  for (const state of ["running", "unavailable", "action"]) {
    remote.state = state;
    assert.deepEqual((await stage())?.pending, ["turno_pendiente"]);
  }
  remote.state = "idle";
  const failed = await stage();
  assert.equal(failed?.status, "paused");
  assert.deepEqual(failed.pending, ["entrega_fallida"]);
  assert.equal(remote.sends, 2);
});

test("input and filter refusals leave all 32 useful calls available", async () => {
  const t = transport([
    first,
    ...Array.from({ length: 6 }, (_, i) => tool("estudio__motivos", "reject" + i)),
    ...Array.from({ length: TOOL_CALLS }, (_, i) => tool("corpus__total", "read" + i)),
    idle,
  ]);
  const execute = t.args.execute;
  t.args.execute = async (event, ...rest) => event.id.startsWith("reject")
    ? { error: true, data: { codigo: Number(event.id.at(-1)) % 2 ? "entrada_invalida" : "filtro_no_disponible" } }
    : execute(event, ...rest);
  await managedTurn(t.args);
  assert.equal(t.calls(), TOOL_CALLS);
});
test("the unit can still save once at the call or refusal limit without reopening reads", async () => {
  for (const refuse of [true, false]) {
    const t = transport([
      first,
      ...Array.from({ length: refuse ? REFUSED_CALLS : TOOL_CALLS }, (_, i) => tool("menciones__buscar", String(i))),
      tool("pagina__leer", "blocked"),
      tool("pagina__guardar", "wrong"),
      tool("hallazgos__guardar", "save"),
      tool("hallazgos__guardar", "save"),
      tool("corpus__total", "late"),
      tool("hallazgos__guardar", "again"),
      idle,
    ]);
    t.args.unit = { cents: 10, saveTool: "hallazgos__guardar" };
    const ran: string[] = [];
    t.args.execute = async (event) => {
      ran.push(event.id);
      if (refuse && event.name === "menciones__buscar") return { error: true, data: { codigo: "entrada_invalida" } };
      return { data: { estado: "guardada" } };
    };
    await managedTurn(t.args);
    assert.deepEqual(ran.filter((id) => !/^\d+$/.test(id)), ["save"]);
    assert.equal(t.answers.at(-1)?.error, true);
  }
});
test("a rejected final save at the limit can be corrected, a bounded number of times", async () => {
  for (const refuse of [true, false]) {
    const t = transport([
      first,
      ...Array.from({ length: refuse ? REFUSED_CALLS : TOOL_CALLS }, (_, i) => tool("menciones__buscar", String(i))),
      ...Array.from({ length: FINAL_SAVES + 1 }, (_, i) => tool("hallazgos__guardar", "save" + i)),
      tool("corpus__total", "late"),
      idle,
    ]);
    t.args.unit = { cents: 10, saveTool: "hallazgos__guardar" };
    const ran: string[] = [];
    t.args.execute = async (event) => {
      ran.push(event.id);
      if (refuse && event.name === "menciones__buscar") return { error: true, data: { codigo: "entrada_invalida" } };
      if (event.name === "hallazgos__guardar")
        return { error: true, data: { estado: "rechazada", codigo: "rechazada" } };
      return { data: { estado: "guardada" } };
    };
    await managedTurn(t.args).catch(() => undefined);
    assert.deepEqual(
      ran.filter((id) => !/^\d+$/.test(id)),
      Array.from({ length: FINAL_SAVES }, (_, i) => "save" + i),
    );
  }
  const t = transport([
    first,
    ...Array.from({ length: TOOL_CALLS }, (_, i) => tool("menciones__buscar", String(i))),
    tool("hallazgos__guardar", "wrong"),
    tool("hallazgos__guardar", "fixed"),
    tool("hallazgos__guardar", "extra"),
    idle,
  ]);
  t.args.unit = { cents: 10, saveTool: "hallazgos__guardar" };
  const ran: string[] = [];
  t.args.execute = async (event) => {
    ran.push(event.id);
    return event.id === "wrong"
      ? { error: true, data: { estado: "rechazada", codigo: "rechazada" } }
      : { data: { estado: "guardada" } };
  };
  await managedTurn(t.args);
  assert.deepEqual(ran.filter((id) => !/^\d+$/.test(id)), ["wrong", "fixed"]);
});
test("hallazgos asks for a first save as soon as evidence is ready, then another save to refine", () => {
  const prompt = stages.sequence().find((s) => s.name === "hallazgos")!.prompt;
  assert.match(prompt, /en cuanto.*motivos.*direcciones.*citas/i);
  assert.match(prompt, /hallazgos\.guardar.*afin.*hallazgos\.guardar/i);
  assert.doesNotMatch(prompt, /\d+ (?:lecturas|llamadas)/);
});

test("each stage reserves exactly its permitted write, never a read or publication", () => {
  for (const [stage, write] of Object.entries({
    plan: "plan.proponer", hallazgos: "hallazgos.guardar", apertura: "pagina.guardar",
    "capitulo-a": "pagina.guardar", cierre: "pagina.guardar", revision: "pagina.guardar",
    lista: "historias.lista", historias: "historias.guardar",
  })) {
    assert.equal(stages.unitWrite(stage), write);
    assert.ok(stages.permits(write, stage));
  }
  assert.equal(stages.unitWrite("listo"), undefined);
});

test("the story stage can redo its own list and adjust slides, and a closed tool says what is open", () => {
  assert.ok(stages.permits("historias.lista", "historias"));
  assert.ok(stages.permits("pagina.guardar", "historias"));
  assert.ok(stages.permits("pagina.guardar", "lista"));
  assert.ok(!stages.permits("historias.lista", "revision"));
  assert.ok(!stages.permits("historias.guardar", "lista"));
  assert.match(stages.closedToolMessage("historias"), /historias\.guardar o historias\.lista o pagina\.guardar/);
  assert.match(stages.closedToolMessage("capitulo-c2"), /pagina\.guardar/);
  assert.doesNotMatch(stages.closedToolMessage("listo"), /guardar/);
});

test("a final save cannot bypass an infrastructure stop", async () => {
  const t = transport([first, tool("corpus__total", "a"), tool("corpus__total", "b"), tool("hallazgos__guardar"), idle]);
  t.args.unit = { cents: 10, saveTool: "hallazgos__guardar" };
  t.args.execute = async (event) => {
    assert.equal(event.name, "corpus__total");
    return { error: true, data: { codigo: "infraestructura" } };
  };
  await assert.rejects(managedTurn(t.args), /infraestructura/);
  assert.equal(t.answers.at(-1)?.error, true);
});

test("A2 · stream failure preserves the request id, cost and the acknowledged write",async t=>{
  const state=transport([first,tool("pagina__guardar"),idle]);
  const events=state.args.api.events;
  let connections=0;
  state.args.api.events=async function*(...args) {
    if (++connections>1) { yield* events(...args); return; }
    yield first;
    yield tool("pagina__guardar");
    throw Object.assign(Error("private"),{request_id:"req_stream",status:503});
  };
  const logs:unknown[]=[];
  t.mock.method(console,"warn",(...args:unknown[])=>logs.push(args));
  const result=await stages.runStage(unit("apertura"),[],stageIO(async()=>({paused:(await managedTurn(state.args)).estado==="pausa"})));
  assert.equal(result?.status,"done");
  assert.equal(state.calls(),1);
  assert.equal(state.sends(),1);
  assert.equal(stages.readUsage(state.journal(),"one").actual,30000);
  assert.match(JSON.stringify(logs),/503.*req_stream/);
  assert.doesNotMatch(JSON.stringify(logs),/private/);
});

test("one automatic correction saves both findings and rechecks only saved slides", async () => {
  const {env,get,slide}=editing();
  const ids=["s01","s02"];
  const issues=ids.map(lamina=>({lamina,severidad:"medio" as const,regla:"texto",detalle:"Ajusta el título",arreglo:"Precisa el sujeto"}));
  const reviews:(string[]|undefined)[]=[], checks:(string[]|undefined)[]=[];
  const notes:string[][]=[];
  const result=await stages.runStage(unit("revision"),[],{
    read:env.store.read,
    usage:async()=>({actual:200,bytes:200}),
    async review(changed){ reviews.push(changed); return reviews.length===1?issues:[]; },
    async validate(_,__,changed){checks.push(changed);return checks.length===1?["Lámina 1 · Revisa el título."]:[]},
    async turn(list,local){
      notes.push(local ?? []);
      for(const issue of list ?? []){
        const input=slide(issue.lamina==="s01"?"La confianza impulsa la elección":"El precio frena la compra",ids.indexOf(issue.lamina));
        const saved=await compose(env,"pagina.guardar",input,issue.lamina);
        assert.ok(!saved.error);
      }
      return {paused:false};
    },
  });
  assert.equal(get().revision,3);
  assert.deepEqual(notes,[["Lámina 1 · Revisa el título."]]);
  assert.deepEqual(reviews,[undefined,ids]);
  assert.deepEqual(checks,reviews);
  assert.equal(result?.status,"done");
  assert.deepEqual(result.pending,[]);
});

test("a disconnected chapter reconnects to its journal once without another instruction", async () => {
  const events: RemoteEvent[] = [first];
  const t = transport(events);
  const io = stageIO(async () => ({ paused: (await managedTurn(t.args)).estado === "pausa" }));
  io.sleep = async ms => {
    io.waits.push(ms);
    events.push(idle);
  };
  const result = await stages.runStage(unit("capitulo-c1"), [], io);
  assert.deepEqual(io.waits, [5000]);
  assert.equal(result?.status, "done");
  assert.equal(t.sends(), 1);
  assert.deepEqual(t.raises, []);
});

test("a chapter still at work outlives its stream windows without spending an attempt", async t => {
  const steps = ["a", "b", "c", "d", "e"].map(id => tool("corpus__total", id));
  const said: RemoteEvent = { kind: "message", id: "said", text: "Reviso" };
  const state = transport([first, said, ...steps, idle]);
  const events = state.args.api.events;
  let connections = 0;
  state.args.api.events = async function* (...args) {
    // Each window ends on its own timer, with no error and one new call.
    const window = ++connections;
    if (window > steps.length) { yield* events(...args); return; }
    yield* [first, said, ...steps.slice(0, window)];
  };
  const logs: unknown[] = [];
  t.mock.method(console, "warn", (...args: unknown[]) => logs.push(args));
  const io = stageIO(async () => ({ paused: (await managedTurn(state.args)).estado === "pausa" }));
  const result = await stages.runStage(unit("capitulo-c1"), [], io);
  assert.equal(result?.status, "done");
  assert.deepEqual(result?.pending, []);
  assert.deepEqual(io.waits, []);
  assert.deepEqual(logs, []);
  assert.equal(state.sends(), 1);
  assert.equal(state.calls(), steps.length);
  assert.equal(connections, steps.length + 1);
  // Replayed messages count once, as they would on a single stream.
  const single = transport([first, said, ...steps, idle]);
  await managedTurn(single.args);
  assert.deepEqual(stages.readUsage(state.journal(), "one"), stages.readUsage(single.journal(), "one"));
});

test("a silent stream is still a disconnect", async () => {
  const state = transport([first, tool("corpus__total", "a")]);
  const events = state.args.api.events;
  let connections = 0;
  state.args.api.events = (...args) => { connections++; return events(...args); };
  await assert.rejects(managedTurn(state.args), /agent_disconnected/);
  assert.equal(connections, 2);
  assert.equal(state.calls(), 1);
});

test("a lost callback logs only an allowed diagnostic", async t => {
  const logs: unknown[][] = [];
  t.mock.method(console, "warn", (...args: unknown[]) => logs.push(args));
  for (const error of [Object.assign(Error("private"), {code:"57014"}), Error("lease_changed"), Error("private")])
    await stages.afterUnit(async () => { throw error; });
  assert.deepEqual(logs, ["57014", "lease_changed", "unknown"].map(code => ["study_unit_recovery_pending", { code }]));
});

test("only an automatic spending pause can accept Continue", async () => {
  const sent: stages.Start[] = [];
  for (const row of [
    {status: "done", pending: ["unidad_incompleta"]},
    {status: "running", stale: true},
    {status: "failed"},
    {status: "paused", pending: ["entrega_incierta"]},
    {status: "paused", pending: ["turno_pendiente"]},
  ]) {
    const prior = { ...unit("capitulo-c2"), ...row } as Unit;
    assert.equal(stages.unitState(prior), "running");
    await stages.dispatchUnit({op:"unit", request:"continue"}, prior, async start => { sent.push(start); });
  }
  assert.equal(sent.length, 0);
  const prior = { ...unit("capitulo-c2"), status: "paused", pause_key: "limit" } as Unit;
  await stages.dispatchUnit({op:"unit", request:"continue"}, prior, async start => { sent.push(start); });
  assert.deepEqual(sent, [{request:"continue",expected:"one"}]);
});

for (const code of ["acceso_denegado","mapa_reemplazado"])
test(code+" ends the unit, preserves its receipt and stops the sweep", async t => {
  const logs:unknown[][]=[];
  t.mock.method(console,"warn",(...args:unknown[])=>logs.push(args));
  const state=transport([first,tool("estudio__motivos"),idle]);
  state.args.execute=async()=>({error:true,data:{estado:"validacion",codigo:code}});
  const u=unit("hallazgos");
  const result=await stages.runStage(u,[],stageIO(async()=>({paused:(await managedTurn(state.args)).estado==="pausa"})));
  assert.equal(result?.status,"failed");
  assert.deepEqual(result.pending,[code]);
  assert.equal(result.actual,30000);
  assert.equal(recoveryStart({...u,...result,actual:"30000"}),undefined);
  assert.equal(stages.unitState({...u,...result,actual:"30000"}),"failed");
  assert.equal(state.sends(),1);
  assert.equal(state.journal().active,undefined);
});

test("B.6b · operator logs contain only allowed tool and recovery codes",async t=>{
  const logs:unknown[][]=[];
  t.mock.method(console,"warn",(...args:unknown[])=>logs.push(args));
  const {toolFailure}=await import("./compose");
  toolFailure(Object.assign(Error("private"),{code:"acceso_denegado"}));
  await stages.afterUnit(async()=>{throw Error("unidad_incompleta")});
  assert.deepEqual(logs,[["study_tool_failure",{code:"acceso_denegado"}],
    ["study_unit_recovery_pending",{code:"unidad_incompleta"}]]);
});

test("B.6b · a missing chapter fails finalization even with a previous listo",async()=>{
  const d=fixture();
  d.page.slides=d.page.slides.filter(s=>s.chapter!==d.plan.chapters[0]!.id);
  const u=unit("listo");
  const result=await stages.runStage(u,[],stageIO(async()=>({paused:false}),d));
  assert.equal(result?.status,"failed");
  assert.ok(result.pending.includes("revision_incompleta"));
  assert.equal(recoveryStart({...u,...result,actual:"30000"}),undefined);
});
