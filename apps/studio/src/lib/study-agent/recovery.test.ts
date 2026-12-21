import assert from "node:assert/strict";
import test from "node:test";
import { digest } from "../agent-tools/contract";
import {
  managedTurn,
  type RemoteEvent,
  type Result,
  TOOL_CALLS,
  REFUSED_CALLS,
} from "../agent-tools/managed-turn";
import { compose, type Runtime } from "./compose";
import { example, fixture } from "./eval";
import type { Revision } from "@noisia/db/study-book/composition-revisions";
import { allocation, type Unit } from "@noisia/db/study-book/composition-units";
import * as stages from "./units";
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
    assert.equal(!!t.answers[0]?.error, name === "imagen__generar");
    assert.equal(t.calls(), name === "imagen__generar" ? 1 : 2);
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
    assert.equal(result?.status, "done");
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
