// Run from Studio with an empty environment. Real composer, photo pipeline and offline Chromium.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import test from "node:test";

const local = createRequire(resolve("package.json"));
process.env.NOISIA_STUDY_AGENT_ENABLED = "true";
process.env.NOISIA_AGENT_ENABLED = "true";
process.env.NOISIA_AGENT_STUDIES_ENABLED = "true";
globalThis.fetch = async () => {
  throw Error("offline");
};
const { fixture, example } = local("./src/lib/study-agent/eval.ts");
const { inspect } = local("./src/lib/study-agent/gates.ts");
const { composerTools } = local("./src/lib/study-agent/catalog.ts");
const { compose } = local("./src/lib/study-agent/compose.ts");
const { createStyleTools } = local("./src/lib/study-style/tools.ts");
const sharp = local("sharp");
const scope = {
  studyId: "study",
  brandId: "brand",
  organizationId: "org",
  workspaceId: "workspace",
  actorId: "actor",
};
const scenes = [
  ["portada", "Una mujer compara las opciones del menú", "interés", "perfil", "mediodía"],
  ["espera", "Dos personas recogen su pedido", "alivio", "plano general", "atardecer"],
  ["mesa", "Tres personas comparten la cena", "alegría", "picado", "luz cálida"],
].map(([key, brief, emotion, camera, light], i) => ({
  key,
  brief,
  emotion,
  camera,
  light,
  shape: i ? "divider" : "cover",
  finding: "La facilidad orienta la elección",
  people: i + 1,
  face: "visible",
  setting: i === 1 ? "outside" : "inside",
  place: i === 1 ? "Terraza" : "Restaurante",
  boxes: [[40, 10, 300, 90]],
}));

function setup(layers = [], approved = true) {
  const d = fixture();
  const { status, ...plan } = d.plan;
  plan.image_style = { count: 3, scenes: structuredClone(scenes) };
  const docs = [],
    assets = new Map(),
    calls = [],
    takes = new Map();
  const env = {
    edition: d.edition,
    sources: async () => ({
      ...example,
      refs: {
        ...example.refs,
        ...Object.fromEntries(
          [...assets].map(([k, a]) => [k, `data:${a.mime};base64,${a.file.toString("base64")}`]),
        ),
      },
      approvals: { plan: approved, tres_frases: true, historias: true },
    }),
    store: {
      async replay() {},
      async read(n) {
        return docs[(n ?? docs.length) - 1];
      },
      async save(v) {
        assert.equal(v.base, docs.length);
        const row = { id: v.key, revision: docs.length + 1, document: v.document };
        docs.push(row);
        return row;
      },
    },
  };
  // In-memory style storage. The real scoped revision query also runs in migrated-schema.
  const db = {
    release() {},
    async query(sql, args) {
      const result = (...rows) => ({ rowCount: rows.length, rows });
      if (sql.includes("workspace.status workspace_status"))
        return result({
          workspace_status: "active",
          brand_status: "active",
          actor_status: "active",
          organization_status: "active",
          brand_same_organization: true,
          user_type: "noisia_internal",
          primary_role: "noisia_admin",
        });
      if (sql.includes("FROM study_style_layers")) return result(...layers);
      if (sql.includes("UPDATE study_style_assets")) return result();
      if (sql.includes("FROM study_spec_revisions") && !sql.includes("study_style_calls")) {
        const doc = docs.at(-1)?.document;
        return doc
          ? result({
              scenes: doc.plan.image_style.scenes,
              title: "Estudio sintético",
              dek: "Elección del menú",
              industry: "Restaurantes",
              markets: doc.edition.markets,
            })
          : result();
      }
      if (sql.includes("INSERT INTO study_style_assets")) {
        const [, key, kind, mime, file, metadata] = args;
        assets.set(key, { kind, mime, file, metadata: JSON.parse(metadata) });
        return result({});
      }
      if (sql.includes("SELECT key FROM study_style_assets")) {
        const key = [...assets.keys()].find((k) => {
          const { metadata } = assets.get(k);
          return metadata.scene === args[1] && (args.length === 2 || metadata.sceneHash === args[2]);
        });
        return key ? result({ key }) : result();
      }
      if (sql.includes("FROM study_style_assets")) return result();
      if (sql.includes("sum(coalesce(spent"))
        return result({ total: 0, ceiling: 0, attempts: calls.filter(k => k === args[2]).length, takes: takes.get(args[3]) ?? 0 });
      if (sql.includes("INSERT INTO study_style_calls")) {
        if (args[2] === "image") takes.set(args[4], (takes.get(args[4]) ?? 0) + 1);
        calls.push(args[2]);
        return result({ id: String(calls.length) });
      }
      return result({ id: scope.workspaceId, primary_role: "noisia_admin" });
    },
  };
  const store = async () => ({ connect: async () => db });
  const tools = createStyleTools(store);
  const style = (name, input) => tools[name](input, scope);
  const run = (name, input) => compose(env, name, input, name + docs.length);
  return { d, docs, assets, calls, plan, run, style, env, store };
}

test("the versioned agent and the runtime describe the same photo tools", () => {
  const spec = readFileSync("../../infrastructure/claude-platform/agents/estudio.md", "utf8");
  const versioned = JSON.parse(spec.split("---\n")[1]).tools;
  const current = composerTools({
    id: scope.actorId,
    userType: "noisia_internal",
    status: "active",
    primaryRole: "noisia_admin",
  });
  for (const name of ["plan__proponer", "imagen__generar", "fondo__generar", "menciones__buscar"]) {
    const agent = versioned.find((t) => t.name === name),
      runtime = current.find((t) => t.name === name);
    assert.equal(agent.description, runtime.description);
    if (name === "menciones__buscar") assert.match(runtime.description, /30 días.*periodo/);
    assert.deepEqual(agent.input_schema.properties.image_style, runtime.input_schema.properties.image_style);
  }
});

test("the plan accepts complete scenes and rejects phrases, missing fields, duplicate keys and invalid crops", async () => {
  const { plan, run } = setup();
  assert.deepEqual((await run("plan.proponer", plan)).data, { revision: 1, stale: [] });
  const mismatch = setup();
  mismatch.plan.image_style.count = 2;
  assert.ok((await mismatch.run("plan.proponer", mismatch.plan)).error);
  for (const invalid of [
    ["Portada documental"],
    [{ key: "portada" }],
    [scenes[0], scenes[0]],
    [scenes[0], { ...scenes[0], key: "otra" }],
    [{ ...scenes[0], brief: "Children at a table" }],
    [{ ...scenes[0], boxes: [[10, 20, 100, 1500]] }],
  ]) {
    const t = setup();
    t.plan.image_style = { count: invalid.length, scenes: invalid };
    assert.ok((await t.run("plan.proponer", t.plan)).error);
    assert.equal(t.docs.length, 0);
  }
});
test("a saved phrase plan tells the author how to repair it before generation", async () => {
  const { docs, style, d, calls } = setup();
  d.plan.image_style = { count: 1, scenes: ["Portada documental con una persona en un restaurante"] };
  const { studyDocumentSchema } = local("./src/lib/study-spec/layers.ts");
  assert.ok(studyDocumentSchema.safeParse(d).success);
  docs.push({ document: d });
  await assert.rejects(
    style("imagen.generar", {
      escena: "portada",
      plan: { title: "Override", dek: "Override", industry: "Other", market: "AR", scenes },
    }),
  );
  const failure = await style("imagen.generar", { escena: "portada" });
  assert.equal(failure.codigo, "plan_de_imagenes_antiguo");
  assert.match(failure.arreglo, /plan.proponer.*key/);
  assert.deepEqual(calls, []);
});
test("backgrounds return an actionable cover error or a stored asset", async () => {
  const { style, assets } = setup();
  const cover = await style("fondo.generar", { lamina: "s01" });
  assert.equal(cover?.codigo, "portada_sin_fondo");
  assert.match(cover.arreglo, /imagen.generar/);
  assert.equal(assets.get(await style("fondo.generar", { lamina: "s02" })).kind, "background");
  const disabled = setup([
    { scope: "study", revision: 1, tokens: { backgrounds: false }, rules: [], locks: [] },
  ]);
  const error = await disabled.style("fondo.generar", { lamina: "s02" });
  assert.equal(error.codigo, "fondos_desactivados");
  assert.ok(error.arreglo);
  assert.equal(disabled.assets.size, 0);
});
test("a story mismatch identifies the exact expected and received scene without copying content", async () => {
  const { d, docs, run } = setup();
  const cambios = d.stories;
  delete d.stories;
  docs.push({ document: d, revision: 1 });
  cambios.stories[0].scenes[3].from_slide = "s04";
  const result = await run("historias.guardar", { base_revision: 1, cambios });
  assert.ok(result.error);
  assert.equal(result.data.codigo, "historias_no_coinciden");
  assert.equal(result.data.historia, "a");
  assert.equal(result.data.escena, 4);
  assert.deepEqual(result.data.esperado, { type: "answers", from_slide: "s03" });
  assert.deepEqual(result.data.recibido, { type: "answers", from_slide: "s04" });
  const first = cambios.stories[0];
  first.scenes.pop();
  const missing = await run("historias.guardar", { base_revision: 1, cambios });
  assert.equal(missing.data.escena, 4);
  assert.equal(missing.data.recibido, null);
  assert.equal(missing.data.esperado.type, "answers");
  first.id = "otra";
  const wrong = await run("historias.guardar", { base_revision: 1, cambios });
  assert.deepEqual(wrong.data.esperado, { id: "a", kind: "apertura" });
  assert.deepEqual(wrong.data.recibido, { id: "otra", kind: "apertura" });
  assert.equal(docs.length, 1);
});
async function offlinePhotos(t) {
  Object.assign(process.env, {
    OPENAI_API_KEY: "offline",
    ANTHROPIC_API_KEY: "offline",
    NOISIA_STUDY_AGENT_CAP_MICRO_USD: "5000000",
  });
  const png = await sharp({ create: { width: 1536, height: 1024, channels: 3, background: "#e0ddd5" } })
    .png()
    .toBuffer();
  t.mock.method(globalThis, "fetch", async (url, init) => {
    if (url.endsWith("/images/generations"))
      return Response.json({ data: [{ b64_json: png.toString("base64") }] });
    assert.ok(url.endsWith("/messages"));
    return Response.json({
      model: JSON.parse(init.body).model,
      usage: { input_tokens: 10, output_tokens: 10 },
      stop_reason: "end_turn",
      content: [{ type: "text", text: '{"pass":true}' }],
    });
  });
}

test("a replacement plan with the same key cannot reuse a different scene", async (t) => {
  await offlinePhotos(t);
  const { run, style, calls, plan, assets } = setup([], false);
  const photo = () => style("imagen.generar", { escena: "portada" });
  assert.ok(!(await run("plan.proponer", plan)).error);
  const first = await photo();
  assert.equal(await photo(), first);
  const next = structuredClone(plan);
  next.image_style.scenes[0].brief = "Una mujer pide comida en una mesa";
  assert.ok(!(await run("plan.proponer", next)).error);
  const changed = await photo();
  assert.notEqual(changed, first);
  assert.equal(await photo(), changed);
  assert.match(assets.get(first).metadata.sceneHash, /^[a-f0-9]{64}$/);
  assert.notEqual(assets.get(first).metadata.sceneHash, assets.get(changed).metadata.sceneHash);
  assert.deepEqual(calls, ["image", "review", "image", "review"]);
});

test("a paused request cannot return a saved photo from a superseded scene", async (t) => {
  await offlinePhotos(t);
  const { run, style, calls, plan, store } = setup([], false);
  assert.ok(!(await run("plan.proponer", plan)).error);
  await style("imagen.generar", { escena: "portada" });
  const frozen = {
    title: "Estudio sintético", dek: "Elección del menú", industry: "Restaurantes",
    market: "MX", scenes: structuredClone(plan.image_style.scenes),
  };
  const next = structuredClone(plan);
  next.image_style.scenes[0].boxes = [[15, 10, 305, 90]];
  assert.ok(!(await run("plan.proponer", next)).error);
  const resume = createStyleTools(store, { id: "paused", attempt: 0 });
  await assert.rejects(resume["imagen.generar"]({ escena: "portada", plan: frozen }, scope), /theme_changed/);
  assert.deepEqual(calls, ["image", "review"]);
});

test("a loop gets an actionable scene limit before a fourth generation", async (t) => {
  const { run, style, calls, plan } = setup([], false);
  assert.ok(!(await run("plan.proponer", plan)).error);
  Object.assign(process.env, {
    OPENAI_API_KEY: "offline", ANTHROPIC_API_KEY: "offline", NOISIA_STUDY_AGENT_CAP_MICRO_USD: "5000000",
  });
  const fetch = t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 400 }));
  const photo = () => style("imagen.generar", { escena: "portada" });
  assert.equal((await photo()).warning, "without_photo");
  for (let i = 0; i < 2; i++) {
    const result = await photo();
    assert.equal(result.estado, "validacion");
    assert.equal(result.codigo, "limite_intentos_escena");
    assert.match(result.arreglo, /tres.*sin foto/i);
  }
  assert.equal(fetch.mock.callCount(), 3);
  assert.deepEqual(calls, ["image", "image", "image"]);
  const revised = structuredClone(plan);
  revised.image_style.scenes[0].boxes = [[41,10,300,90]];
  assert.ok(!(await run("plan.proponer", revised)).error);
  assert.equal((await photo()).warning, "without_photo");
  assert.equal(fetch.mock.callCount(), 5);
  assert.ok(!(await run("plan.proponer", plan)).error);
  assert.equal((await photo()).codigo, "limite_intentos_escena");
  assert.equal(fetch.mock.callCount(), 5);
});

test("the agent describes text boxes by their two corners and canvas", () => {
  const tools = composerTools({ id: scope.actorId, userType: "noisia_internal", status: "active", primaryRole: "noisia_admin" });
  const description = tools.find((tool) => tool.name === "plan__proponer").description;
  assert.match(description, /boxes.*texto.*izquierda.*superior.*derecha.*inferior/i);
  assert.match(description, /1920×1080.*1024×1536.*vertical/i);
});

test("structured plan → three photos → cover and dividers → three answers → all gates", async (t) => {
  const { d, docs, assets, calls, plan, run, style, env } = setup();
  await offlinePhotos(t);
  async function save(name, args) {
    const r = await run(name, docs.length ? { base_revision: docs.length, ...args } : args);
    assert.ok(!r.error, name + " " + JSON.stringify(r.data).slice(0, 800));
    assert.equal(r.data.revision, docs.length);
  }
  await save("plan.proponer", plan);
  assert.equal((await style("imagen.generar", { escena: "0" })).codigo, "escena_desconocida");
  const keys = [];
  for (const scene of scenes) {
    const key = await style("imagen.generar", { escena: scene.key });
    assert.match(key, /^a_[0-9a-f]{12}$/);
    const photo = assets.get(key);
    assert.equal(photo.kind, "photo");
    assert.equal(photo.metadata.scene, scene.key);
    assert.equal(photo.metadata.market, "MX");
    assert.equal(photo.metadata.industry, "Restaurantes");
    assert.match(photo.metadata.prompt, /Estudio sintético. Elección del menú/);
    keys.push(key);
  }
  assert.equal(await style("imagen.generar", { escena: "portada" }), keys[0]);
  assert.deepEqual(calls, ["image", "review", "image", "review", "image", "review"]);
  await save("hallazgos.guardar", d.findings);
  const slides = d.page.slides;
  slides[0].image = keys[0];
  for (const [i, before] of ["s03", "s06"].entries()) {
    slides.splice(
      slides.findIndex((s) => s.id === before),
      0,
      {
        id: "s" + (13 + i),
        chapter: "c" + (1 + i),
        layout: "full",
        title: i ? "La mesa compartida" : "La espera importa",
        title_kind: "hallazgo",
        image: keys[i + 1],
        blocks: [
          {
            id: "b1",
            area: "main",
            component: "chapter_divider",
            text: { subtitle: "La experiencia cotidiana" },
            data: {},
          },
        ],
      },
    );
  }
  await save("pagina.guardar", {
    cambios: slides.map((valor) => ({ op: "agregar", lamina: valor.id, valor })),
  });
  const answer = d.stories.stories[0].scenes[3];
  answer.items = ["Facilidad", "Precio", "Tiempo"].map((label, i) => ({
    label,
    value: { ref: `q_000000000002[motivo=m0${i + 1}]`, field: "mentions" },
    suffix: "",
  }));
  await save("historias.lista", { items: d.story_list.items });
  await save("historias.guardar", { cambios: d.stories });
  const doc = docs.at(-1).document;
  const resolved = inspect(doc, await env.sources(doc), true);
  assert.deepEqual(
    resolved.stories.stories[0].scenes[3].items.map((i) => i.value.value),
    [300, 240, 180],
  );
  const illustrated = resolved.page.slides.filter((slide) => slide.image);
  assert.deepEqual(
    illustrated.map((slide) => slide.id),
    ["s01", "s13", "s14"],
  );
  for (const slide of illustrated) assert.match(slide.image, /^data:image\/jpeg;base64,/);
  const gates = await run("compuertas.correr", { revision: docs.length, grupo: "todas" });
  assert.deepEqual(gates.data, { revision: docs.length, findings: [] });
});
