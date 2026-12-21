import assert from "node:assert/strict";
import test from "node:test";
import { syntheticDocument as d, syntheticRefs as refs, syntheticResolvedPage } from "../study-spec/fixtures";
import { compose, patch, type Runtime } from "./compose";
import { textGates } from "./gates";
import { answerContent } from "../agent-tools/managed-transport";
import { sequence, nextStage, tableFiles, permits } from "./units";
import { composerEnabled } from "./catalog";
import { allocation, type Unit } from "@noisia/db/study-book/composition-units";
import type { Revision } from "@noisia/db/study-book/composition-revisions";

function setup() {
  const docs: Revision[] = [],
    keys = new Map<string, Revision>();
  const env: Runtime = {
    edition: d.edition,
    sources: async () => ({ refs, theme: syntheticResolvedPage.theme, rules: [] }),
    store: {
      async read(n) {
        return docs[(n ?? docs.length) - 1]!;
      },
      async replay(key) {
        const r = keys.get(key);
        return r && { ...r, request_digest: "same" };
      },
      async save(v) {
        if (docs.length !== v.base) throw Error("revision_cambio");
        const row = { id: v.key, revision: docs.length + 1, document: v.document };
        docs.push(row);
        keys.set(v.key, row);
        return row;
      },
    },
  };
  return { docs, env };
}
test("only valid edits advance the revision, retries retain their number and scenes go stale", async () => {
  process.env.NOISIA_STUDY_AGENT_ENABLED = "true";
  const { docs, env } = setup();
  const { questions, chapters, empty, image_style, literals, logos } = d.plan;
  const plan = structuredClone({ questions, chapters, empty, image_style, literals, logos });
  for (const c of plan.chapters) for (const p of c.proof) p.params.estudio = "actual";
  const ok = await compose(env, "plan.proponer", plan, "a");
  assert.deepEqual(ok.data, { revision: 1, stale: [] });
  assert.deepEqual(await compose(env, "plan.proponer", plan, "a"), ok);
  assert.ok(
    (await compose(env, "hallazgos.guardar", { ...d.findings, three: {}, base_revision: 1 }, "wrong")).error,
  );
  assert.deepEqual((await compose(env, "hallazgos.guardar", { ...d.findings, base_revision: 1 }, "b")).data, {
    revision: 2,
    stale: [],
  });
  const add = {
    base_revision: 2,
    cambios: d.page.slides.map((valor) => ({ op: "agregar", lamina: valor.id, valor })),
  };
  assert.deepEqual((await compose(env, "pagina.guardar", add, "c")).data, { revision: 3, stale: [] });
  assert.ok((await compose(env, "pagina.guardar", add, "d")).error);
  for (const [title, gate] of [
    ["Un total de 120", "cifra_tecleada"],
    ["La entrega: tarda", "dos_puntos_titulo"],
    ["Un prompt", "vocabulario_proceso"],
  ]) {
    const valor = { ...d.page.slides[0]!, title };
    const bad = await compose(
      env,
      "pagina.guardar",
      { base_revision: 3, cambios: [{ op: "reemplazar", lamina: valor.id, valor }] },
      String(gate),
    );
    assert.ok(bad.error);
    assert.match(JSON.stringify(bad.data), new RegExp(gate!));
  }
  assert.equal(docs.length, 3);
  const draft = structuredClone(d),
    lamina = draft.stories!.stories[0]!.scenes[0]!.from_slide;
  patch(draft, [{ op: "mover", posicion: 1, lamina }]);
  assert.equal(draft.page.slides[1]?.id, lamina);
  assert.ok(draft.stale?.[0]?.scenes.length);
  assert.throws(() => patch(draft, [{ op: "quitar", lamina: "s99" }]));
});
test("the plan can be replaced while its stage is open and rejections name the fix", async () => {
  process.env.NOISIA_STUDY_AGENT_ENABLED = "true";
  const { docs, env } = setup();
  const { questions, chapters, empty, image_style, literals, logos } = d.plan;
  const plan = structuredClone({ questions, chapters, empty, image_style, literals, logos });
  for (const c of plan.chapters) for (const p of c.proof) p.params.estudio = "actual";
  const missing = structuredClone(plan);
  missing.chapters[0]!.proof.push({ tool: "busquedas.serie", params: {}, why: "Synthetic" });
  const invalid = await compose(env, "plan.proponer", missing, "missing");
  assert.equal(invalid.error, true);
  assert.equal((invalid.data as { codigo: string }).codigo, "plan_invalido");
  assert.match(JSON.stringify(invalid.data), /busquedas\.serie todavía no está disponible/);
  assert.equal(docs.length, 0);
  const revision = (r: { data: unknown }) => (r.data as { revision?: number }).revision;
  assert.equal(revision(await compose(env, "plan.proponer", plan, "a")), 1);
  const smaller = { ...plan, chapters: plan.chapters.slice(0, 1) };
  assert.equal(revision(await compose(env, "plan.proponer", plan, "b")), 2);
  const pointer = structuredClone(d.findings);
  pointer.claims[0]!.refs = ["q_000000000001.reviews.mentions"];
  const bad = await compose(env, "hallazgos.guardar", { ...pointer, base_revision: 2 }, "pointer");
  assert.equal(bad.error, true);
  assert.match(JSON.stringify(bad.data), /q_<12 hex>\.<columna>\[<dimensión>=<clave>\]/);
  assert.equal(revision(await compose(env, "hallazgos.guardar", { ...d.findings, base_revision: 2 }, "c")), 3);
  const closed = await compose(env, "plan.proponer", smaller, "d");
  assert.equal((closed.data as { codigo: string }).codigo, "plan_con_hallazgos");
  const open = setup();
  open.env.sources = async () => ({ refs, theme: syntheticResolvedPage.theme, rules: [], approvals: { plan: true } });
  await compose(open.env, "plan.proponer", plan, "a");
  const done = await compose(open.env, "plan.proponer", smaller, "b");
  assert.equal((done.data as { codigo: string }).codigo, "plan_cerrado");
});
test("text gates cover bilingual editorial rules", () => {
  const doc = structuredClone(d);
  doc.plan.logos = [{ brand: "Synthetic", source: "texto" }];
  doc.page.slides[0]!.title = doc.page.slides[1]!.title = "Synthetic: PROCESSING — synergy " + "x".repeat(112);
  doc.page.slides[2]!.title = "HEADER\nTítulo";
  const id = new Set(textGates(doc).map((f) => f.id));
  for (const k of [
    "frase_repetida",
    "limite_campo",
    "sujeto_pegado",
    "palabra_vetada",
    "eyebrow",
    "vocabulario_proceso",
    "em_dash",
    "dos_puntos_titulo",
  ] as const)
    assert.ok(id.has(k), k);
});
test("only renderers can attach bounded PNGs", () => {
  const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAOcA/0sAAAAASUVORK5CYII=";
  const send = (images: string[], tool = "pagina__renderizar") => answerContent({ data: {}, images }, tool);
  assert.equal(send([png])[1]?.type, "image");
  assert.throws(() => send([png], "estudio__leer"));
  assert.throws(() => send(Array(5).fill(png)));
  const wide = Buffer.from(png, "base64");
  wide.writeUInt32BE(1281, 16);
  assert.throws(() => send([wide.toString("base64")]));
});
test("a paused reservation remains spent until a separate continuation, no repeat of completed chapters", async () => {
  const limits = { cap: 30000, turn: 20000 },
    rows = [
      { reserved: "20000", actual: "10000", allowance: "30000" },
      { reserved: "20000", actual: null, allowance: "30000" },
    ] as Unit[];
  assert.equal(allocation(rows, limits).amount, 0);
  assert.equal(allocation(rows, limits, true).amount, 20000);
  assert.equal(
    nextStage(
      sequence(d).map((s) => ({ ...s, status: "done" })),
      d,
    ),
    undefined,
  );
  assert.equal(sequence(d).length, d.plan.chapters.length + 8);
  assert.ok(!permits("pagina.guardar", "plan"));
  const file = tableFiles([{ snapshot: refs.q_000000000001 }])[0]!;
  assert.deepEqual(Object.keys(JSON.parse(await file.text())), ["ref", "columns", "rows"]);
  assert.throws(() => tableFiles([{ snapshot: { ...refs.q_000000000001, internal: true } }]));
  delete process.env.NOISIA_STUDY_AGENT_ENABLED;
  assert.equal(composerEnabled(), false);
});

test("managed units reuse one session, attach one image, pause and resume exactly once", async () => {
  const { managedTurn } = await import("../agent-tools/managed-turn");
  const { digest } = await import("../agent-tools/contract");
  let data: unknown,
    revision = 0,
    created = 0,
    sent = 0,
    answers = 0;
  const raised: number[] = [];
  const args: Parameters<typeof managedTurn>[0] = {
    profile: "fixed",
    key: "first",
    text: "plan",
    limitCents: 5,
    unit: { cents: 5 },
    meter: { profile: "estudio", version: 1 },
    async authorize() {},
    storage: {
      async orphan() {
        assert.fail();
      },
      async read() {
        return { data: structuredClone(data), revision: String(revision) };
      },
      async save(v, journal) {
        assert.equal(v, String(revision));
        data = structuredClone(journal);
        return String(++revision);
      },
    },
    api: {
      async create() {
        created++;
        return "single";
      },
      async raise(id, target) {
        assert.equal(id, "single");
        raised.push(target);
      },
      async send() {
        return "turn" + ++sent;
      },
      async cost() {
        return String(sent === 1 ? 5 : 7);
      },
      async answer(id, event, result, tool) {
        assert.equal(tool, "pagina__renderizar");
        assert.equal(result.images?.length, 1);
        answers++;
      },
      async *events() {
        yield { kind: "person", id: "turn" + sent };
        if (sent === 1) yield { kind: "tool", id: "tool", name: "pagina__renderizar", input: {} };
        yield { kind: "idle", id: "idle", reason: sent === 1 ? "budget_reached" : "end_turn", pending: [] };
      },
    },
    async execute() {
      return { data: {}, images: ["synthetic"] };
    },
  };
  assert.equal((await managedTurn(args)).estado, "pausa");
  assert.equal((await managedTurn(args)).estado, "pausa");
  const more = { ...args, key: "second", continueStep: "step-" + digest("first"), unit: { cents: 2 } };
  await managedTurn(more);
  await managedTurn(more);
  assert.deepEqual({ created, sent, answers, raised }, { created: 1, sent: 2, answers: 1, raised: [7] });
  assert.equal((data as { usageReceipt: { actual: number } }).usageReceipt.actual, 2);
});

test("the writing switch bypasses the legacy author for new studies only", async () => {
  const { shouldCompose } = await import("./units");
  let writes = 0;
  async function select(existing: boolean) {
    if (await shouldCompose(async () => existing)) return "queued";
    writes++;
    return "legacy";
  }
  const keys = ["NOISIA_AGENT_ENABLED", "NOISIA_AGENT_STUDIES_ENABLED", "NOISIA_STUDY_AGENT_ENABLED"];
  const saved = keys.map((k) => process.env[k]);
  try {
    keys.forEach((k) => (process.env[k] = "true"));
    assert.equal(await select(false), "queued");
    assert.equal(writes, 0);
    assert.equal(await select(true), "legacy");
    for (const key of keys) {
      delete process.env[key];
      assert.equal(await select(false), "legacy");
      process.env[key] = "true";
    }
  } finally {
    keys.forEach((key, i) => {
      if (saved[i] === undefined) delete process.env[key];
      else process.env[key] = saved[i];
    });
  }
});

test("previews and checks resolve the client edition, so a quote's writer never reaches the renderer", async () => {
  process.env.NOISIA_STUDY_AGENT_ENABLED = "true";
  const { env } = setup();
  const roles: (string | undefined)[] = [];
  const team = env.sources;
  env.sources = async (draft, role) => (roles.push(role), team(draft, role));
  const { questions, chapters, empty, image_style, literals, logos } = d.plan;
  const plan = structuredClone({ questions, chapters, empty, image_style, literals, logos });
  for (const c of plan.chapters) for (const p of c.proof) p.params.estudio = "actual";
  await compose(env, "plan.proponer", plan, "a");
  await compose(env, "hallazgos.guardar", { ...d.findings, base_revision: 1 }, "b");
  const add = { base_revision: 2, cambios: d.page.slides.map((valor) => ({ op: "agregar", lamina: valor.id, valor })) };
  assert.ok(!(await compose(env, "pagina.guardar", add, "c")).error);
  roles.length = 0;
  const checked = await compose(env, "compuertas.correr", { revision: 3, grupo: "cifras" }, "d");
  assert.ok(!checked.error, JSON.stringify(checked.data));
  assert.deepEqual(roles, ["client"]);
});
