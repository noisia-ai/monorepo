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

function setup(layers = [], approved = true, designed = false) {
  const d = fixture();
  const { src } = designed ? local("./src/lib/study-agent/design-fixture.ts").designFixture(d) : { src: example };
  const { status, ...plan } = d.plan;
  if (!designed) plan.image_style = { count: 3, scenes: structuredClone(scenes) };
  const docs = [],
    assets = new Map(),
    calls = [],
    takes = new Map();
  const env = {
    edition: d.edition,
    sources: async () => ({
      ...src,
      photos: Object.fromEntries(
        [...assets]
          .filter(([, a]) => a.kind === "photo" && a.metadata.baked)
          .map(([asset, a]) => [a.metadata.scene, { asset }]),
      ),
      refs: {
        ...src.refs,
        ...Object.fromEntries(
          [...assets]
            .filter(([, a]) => a.kind === "photo")
            .map(([k, a]) => [k, `data:${a.mime};base64,${a.file.toString("base64")}`]),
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
      if (sql.includes("FROM noisia_features")) return result({ enabled: true });
      if (sql.includes("SELECT FROM study_agent_units")) return result();
      if(sql.includes("metadata->'warnings' warnings")){
        const found=[...assets].reverse().find(([,a])=>a.kind==="photo" && a.metadata.scene===args[1] &&
          [a.metadata.sceneHash,a.metadata.originalHash].includes(args[2]));
        return found ? result({key:found[0],warnings:found[1].metadata.warnings}):result();
      }
      if(sql.includes("'reviewOwner'")){
        const item=assets.get(args[1]);
        if(!item || item.metadata.approved)return result();
        if(sql.includes("jsonb_build_object")){
          if(item.metadata.reviewOwner)return result();
          item.metadata.reviewOwner=args[3];
        }else if(item.metadata.reviewOwner===args[2])delete item.metadata.reviewOwner;
        return result({});
      }
      if (sql.includes("END AS progress")) return result({progress:"pending"});
      if (sql.includes("SELECT key,file,metadata->>'reason' AS reason FROM study_style_assets")) {
        const found = [...assets].reverse().find(([,a]) => a.kind === "candidate" && !a.metadata.approved && a.metadata.scene === args[1]);
        return found ? result({ key: found[0], file: found[1].file, reason: found[1].metadata.reason }) : result();
      }
      if (sql.includes("metadata->>'rebaked' rebaked")) {
        return result(...[...assets].reverse().filter(([,a])=>!a.metadata.approved).map(([key,a])=>({
          key, kind:a.kind, scene:a.metadata.scene, hash:a.metadata.sceneHash, reason:a.metadata.reason, defects:a.metadata.defects, rebaked:a.metadata.rebaked
        })));
      }
      if (sql.includes("SELECT file,metadata,kind,mime FROM study_style_assets")) {
        const a = assets.get(args[1]);
        return args[0] === scope.studyId && a?.kind === "candidate" && !a.metadata.approved ? result(a) : result();
      }
      if (sql.includes("FROM study_spec_revisions WHERE") && sql.includes("request_digest")) return result();
      if (sql.includes("SELECT id,revision,document,reason")) return result(docs.at(-1));
      if (sql.includes("INSERT INTO study_spec_revisions")) {
        const revision = { id: "manual", revision: args[2], document: args[9], origin: args[5] };
        docs.push(revision);
        return result(revision);
      }
      if (sql.includes("FROM study_style_layers")) return result(...layers);
      if (sql.includes("UPDATE study_style_assets") && sql.includes("jsonb_build_object")) return result();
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
      if (sql.includes("UPDATE study_style_assets SET metadata=")) {
        const item = assets.get(args[1]);
        if (!item) return result();
        Object.assign(item.metadata, JSON.parse(args[2]));
        return result({});
      }
      if (sql.includes("SELECT key FROM study_style_assets")) {
        const key = [...assets.keys()].find((k) => {
          const { kind, metadata } = assets.get(k);
          return kind === "photo" && metadata.scene === args[1] && (args.length === 2 || metadata.sceneHash === args[2]);
        });
        return key ? result({ key }) : result();
      }
      if (sql.includes("FROM study_style_assets")) return result();
      if (sql.includes("sum(coalesce(spent"))
        return result({ total: 0, ceiling: 0, attempts: calls.filter(k => k === args[2]).length, takes: takes.get(args[3]) ?? 0 });
      if (sql.includes("INSERT INTO study_style_calls")) {
        if (args[2] === "image") {
          const key = args[4].startsWith("[") ? JSON.parse(args[4])[0] : args[4];
          takes.set(key, (takes.get(key) ?? 0) + 1);
        }
        calls.push(args[2]);
        return result({ id: String(calls.length) });
      }
      return result({ id: scope.workspaceId, primary_role: "noisia_admin" });
    },
  };
  // Model the transaction lock and the outstanding image reservation.
  let tail = Promise.resolve();
  const pending = new Map();
  const store = async () => ({ connect: async () => {
    let unlock;
    return {
      release(){ unlock?.(); },
      async query(sql,args) {
        if(sql.includes("pg_advisory_xact_lock")){
          const before=tail;
          tail=new Promise(resolve=>{ unlock=resolve; });
          await before;
        }
        const result=await db.query(sql,args);
        if(sql.includes("sum(coalesce(spent")) result.rows[0].inflight=[...pending.values()].includes(args[3]);
        if(sql.includes("INSERT INTO study_style_calls") && args[2]==="image")pending.set(result.rows[0].id,JSON.parse(args[4])[0]);
        if(sql.includes("UPDATE study_style_calls SET spent"))pending.delete(args[0]);
        return result;
      }
    };
  }});
  const tools = createStyleTools(store);
  const style = (name, input) => tools[name](input, scope);
  const run = (name, input) => compose(env, name, input, name + docs.length);
  return { d, docs, assets, calls, plan, run, style, env, store, db };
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
    if (name === "menciones__buscar") assert.match(runtime.description, /todo el corte del estudio.*periodo/);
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
    [{ ...scenes[0], boxes: [[10, 1100, 100, 1500]] }],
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
  const disabled = setup([{ scope: "study", revision: 1, tokens: { backgrounds: false }, rules: [], locks: [] }]);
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
async function offlinePhotos(t, defects=[]) {
  Object.assign(process.env, {
    OPENAI_API_KEY: "offline",
    ANTHROPIC_API_KEY: "offline",
    NOISIA_STUDY_AGENT_CAP_MICRO_USD: "5000000",
  });
  const png = await sharp({ create: { width: 1536, height: 1024, channels: 3, background: "#e0ddd5" } })
    .png()
    .toBuffer();
  t.mock.method(globalThis, "fetch", async (url, init) => {
    if (url.endsWith("/images/generations")) return Response.json({ data: [{ b64_json: png.toString("base64") }] });
    assert.ok(url.endsWith("/messages"));
    return Response.json({
      model: JSON.parse(init.body).model,
      usage: { input_tokens: 10, output_tokens: 10 },
      stop_reason: "end_turn",
      content: [{ type: "text", text: JSON.stringify({defects}) }],
    });
  });
}

test("two simultaneous image requests share the purchase, review and asset", async t=>{
  await offlinePhotos(t);
  const { run, style, calls, plan, assets } = setup();
  assert.equal((await run("plan.proponer",plan)).error, undefined);
  const photo=()=>style("imagen.generar",{escena:"portada"});
  const [a,b]=await Promise.all([photo(),photo()]);
  assert.deepEqual(calls,["image","review"]);
  assert.equal(a,b);
  assert.equal(assets.get(a).kind,"photo");
});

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
  // One technical failure consumes exactly one attempt, even across repeated tool calls.
  for (let n = 1; n <= 3; n++) {
    const result = await photo();
    assert.equal(result.warning, "without_photo");
    assert.equal(result.reason, "generation_failed");
    assert.equal(result.status, 400);
    assert.equal(fetch.mock.callCount(), n);
  }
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
  assert.equal((await photo()).codigo, "limite_intentos_escena", "changing the boxes cannot buy a fourth image");
  assert.equal(fetch.mock.callCount(), 3);
  assert.ok(!(await run("plan.proponer", plan)).error);
  assert.equal((await photo()).codigo, "limite_intentos_escena");
  assert.equal(fetch.mock.callCount(), 3);
});

test("the agent describes text boxes by their two corners and canvas", () => {
  const tools = composerTools({ id: scope.actorId, userType: "noisia_internal", status: "active", primaryRole: "noisia_admin" });
  const description = tools.find((tool) => tool.name === "plan__proponer").description;
  assert.match(description, /boxes.*texto.*izquierda.*superior.*derecha.*inferior/i);
  assert.match(description, /1920×1080.*1024×1536.*vertical/i);
});

test("the image tool describes warnings, failure reasons and the repair", () => {
  const tools = composerTools({ id: scope.actorId, userType: "noisia_internal", status: "active", primaryRole: "noisia_admin" });
  const image = tools.find((tool) => tool.name === "imagen__generar").description;
  for (const code of ["asset","warnings","without_photo","low_luminance","bake_failed","review_rejected","generation_failed","timeout"])
    assert.ok(image.includes(code), code);
});

test("structured plan → five photos → cover and dividers → three answers → all gates", async (t) => {
  const { d, docs, assets, calls, plan, run, style, env } = setup([], true, true);
  await offlinePhotos(t);
  async function save(name, args) {
    const r = await run(name, docs.length ? { base_revision: docs.length, ...args } : args);
    assert.ok(!r.error, name + " " + JSON.stringify(r.data).slice(0, 800));
    assert.equal(r.data.revision, docs.length);
  }
  await save("plan.proponer", plan);
  assert.equal((await style("imagen.generar", { escena: "0" })).codigo, "escena_desconocida");
  const keys = [];
  for (const scene of plan.image_style.scenes) {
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
  assert.deepEqual(calls, Array(5).fill(["image", "review"]).flat());
  await save("hallazgos.guardar", d.findings);
  const slides = d.page.slides;
  const contents = slides[1].blocks[0];
  const illustratedSlides = slides.filter((s) => s.image);
  for (const [i, slide] of illustratedSlides.entries()) {
    slide.image = keys[i];
    if (i) contents.data["image_" + i] = keys[i];
  }
  assert.equal([...assets.values()].filter((a) => a.kind === "candidate" && a.metadata.approved).length, 5);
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
    ["s01", "s18", "s19", "s20", "s21"],
  );
  for (const slide of illustrated) assert.match(slide.image, /^data:image\/jpeg;base64,/);
  // Exercise the agent's real chapter preview, including the approved JPEG,
  // the production loader and the render retry wrapper, without a provider.
  const chapter = resolved.page.slides.find(s => s.chapter === "c2");
  assert.ok(chapter);
  const laminas = [...new Set([chapter.id, illustrated[2].id])];
  const preview = await run("pagina.renderizar", { revision: docs.length, laminas, modo: "print" });
  assert.deepEqual(preview.data.ids, laminas);
  assert.equal(preview.images.length, laminas.length);
  assert.ok(preview.images.every(image => image.startsWith("iVBOR")));
  assert.equal(calls.filter(call => call === "image").length, 5);
  const gates = await run("compuertas.correr", { revision: docs.length, grupo: "todas" });
  assert.deepEqual(gates.data, { revision: docs.length, findings: [] });
});

test("reject boxes outside the canvas instead of clipping them before buying", async () => {
  for (const box of [
    [-2, 120, 1840, 560],
    [1870, 1020, 2100, 1100],
    [10, 100, 50, 50],
    [1, 2, 1, 10],
  ]) {
    const bad = setup();
    bad.plan.image_style.scenes[0].boxes = [box];
    const result = await bad.run("plan.proponer", bad.plan);
    assert.equal(result.error, true, "out-of-bounds box was accepted");
    assert.match(JSON.stringify(result.data), /1920.*1080/);
    assert.equal(bad.calls.length, 0);
  }
});
for (const reason of ["low_luminance","bake_failed"])
  test("recoverable "+reason+" blocks theme fallback until a moved bake was attempted",async t=>{
    await offlinePhotos(t);
    const { coverage }=local("./src/lib/study-style/photo-coverage.ts");
    const { sceneHash }=local("./src/lib/study-style/images.ts");
    const {plan,run,style,assets,calls,store}=setup();
    const scene=plan.image_style.scenes[0];
    scene.boxes=[[20,10,1910,520]];
    assert.equal((await run("plan.proponer",plan)).error, undefined);
    const file=await sharp({create:{width:1536,height:1024,channels:3,background:"#222"}}).png().toBuffer();
    assets.set("a_000000000001",{kind:"candidate",file,mime:"image/png",metadata:{scene:scene.key,sceneHash:reason==="bake_failed" ? "previous" : sceneHash(scene),reason}});
    const current=async()=> (await coverage(await store(),scope,[scene],true))[scene.key];
    assert.equal((await current()).failed,false);
    const result=await style("imagen.generar",{escena:scene.key});
    assert.equal(result.reason,"low_luminance");
    assert.equal((await current()).failed,true);
    assert.deepEqual(calls,[]);
  });
function coverWithBoxes(boxes,approved){
  const d=fixture(),asset="a_123456789abc";
  d.plan.image_style={count:1,scenes:[{...scenes[0],boxes}]};
  d.page.slides[0].image=asset;
  const {resolveDocument}=local("./src/lib/study-data/resolve.ts");
  const refs={...example.refs,[asset]:"data:image/jpeg;base64,YWJj"};
  const {page}=resolveDocument(d,refs,{theme:example.theme,role:"client",locale:d.edition.language,
    photos:{portada:{asset:approved?asset:"a_000000000000"}}});
  return page.slides[0];
}
test("an older JPEG never inherits boxes measured on a different photo",()=>{
  const slide=coverWithBoxes([[80,120,490,570]],false);
  assert.ok(slide.image);
  assert.equal(slide.photoBox,undefined);
});
test("multiple measured boxes use the one that fits the largest complete frame, not the biggest area",()=>{
  // The widest band has more area but barely fits the text at slide aspect ratio.
  const boxes=[[0,0,1900,180],[0,280,720,685],[900,300,1100,530]];
  assert.deepEqual(coverWithBoxes(boxes,true).photoBox,boxes[1]);
});

test("automatic rebake moves the box to the bright side before theme fallback",async t=>{
  await offlinePhotos(t);
  const { plan,run,style,assets,calls,docs,d,env }=setup();
  plan.image_style.scenes[0].boxes=[[1400,120,1800,560]];
  assert.equal((await run("plan.proponer",plan)).error, undefined);
  const get=()=>style("imagen.generar",{escena:"portada"});
  const asset=await get();
  assert.deepEqual(calls,["image","review"]);
  const boxes=assets.get(asset).metadata.bakedBoxes;
  assert.deepEqual(boxes,[[0,120,400,560]]);
  d.plan=docs.at(-1).document.plan;
  d.page.slides[0].image=asset;
  const src=await env.sources();
  const {resolveDocument}=local("./src/lib/study-data/resolve.ts");
  const {renderStudyDocument}=local("./src/lib/study-page/document.ts");
  const {offline}=local("./src/lib/study-style/media.ts");
  const {page}=resolveDocument(d,src.refs,{theme:src.theme,photos:src.photos,role:"client",locale:d.edition.language});
  const html=renderStudyDocument(page,{mode:"print",slides:[page.slides[0].id]});
  const title=await offline(async browser=>{
    await browser.setContent(html);
    await browser.evaluate(()=>document.fonts.ready);
    return browser.locator("[data-study-title]").first().boundingBox();
  });
  assert.ok(title.x>=0 && title.x+title.width<=400.1 && title.y>=120 && title.y+title.height<=560.1,JSON.stringify(title));
  assert.deepEqual(d.plan.image_style.scenes[0].boxes,boxes);
  const {sceneHash}=local("./src/lib/study-style/images.ts");
  assert.equal(assets.get(asset).metadata.sceneHash,sceneHash(d.plan.image_style.scenes[0]));
  assert.equal(await get(),asset);
});

test("a box spanning the entire photo gives a repair, new boxes reuse its PNG without a second purchase", async (t) => {
  await offlinePhotos(t);
  const { plan, run, style, assets, calls, docs } = setup([],false);
  plan.image_style.scenes[0].boxes = [[20, 120, 1900, 560]];
  assert.equal((await run("plan.proponer", plan)).error, undefined);
  const get = () => style("imagen.generar", { escena: "portada" });
  const failure = await get();
  assert.equal(failure.reason, "low_luminance");
  assert.match(failure.arreglo, /caja.*lado blanco.*sujeto/i);
  assert.deepEqual(docs.at(-1).document.plan.image_style.scenes[0].boxes,[[20,120,1900,560]]);
  assert.deepEqual(calls, ["image"]);
  const [key, candidate] = [...assets][0];
  assert.equal(candidate.metadata.reason, "low_luminance");
  const updated = structuredClone(plan);
  updated.image_style.scenes[0].boxes = [[10,10,350,90]];
  assert.equal((await run("plan.proponer", updated)).error, undefined);
  const asset = await get();
  assert.equal(assets.get(asset).metadata.candidate, key);
  assert.notEqual(assets.get(asset).metadata.sceneHash, candidate.metadata.sceneHash);
  assert.equal(await get(), asset);
  assert.deepEqual(calls, ["image","review"]);
});

test("a paid candidate gets priority by key after a card edit, most recent first", async (t) => {
  await offlinePhotos(t);
  const {plan, run, style, assets, calls} = setup();
  assert.equal((await run("plan.proponer", plan)).error, undefined);
  const file = await sharp({create:{width:1536,height:1024,channels:3,background:"#272727"}}).png().toBuffer();
  for (const [i,scene] of ["portada","portada","mesa"].entries()) {
    assets.set("a_00000000000"+i,{kind:"candidate",file,mime:"image/png",metadata:{scene,sceneHash:"old",reason:"bake_failed"}});
  }
  const result = await style("imagen.generar",{escena:"portada"});
  assert.deepEqual(calls,["review"]);
  assert.equal(assets.get(result).metadata.candidate,"a_000000000001");
});

test("team can rebake a rejected candidate with the current card but never approve a pending one", async (t) => {
  const { plan, run, style, assets, calls, docs, d, db } = setup();
  plan.image_style.scenes[0].boxes = [[20, 10, 380, 120]];
  Object.assign(process.env, {
    OPENAI_API_KEY: "offline",
    ANTHROPIC_API_KEY: "offline",
    NOISIA_STUDY_AGENT_CAP_MICRO_USD: "5000000",
  });
  const raw = await sharp({ create: { width: 1536, height: 1024, channels: 3, background: "#202020" } })
    .png()
    .toBuffer();
  t.mock.method(globalThis, "fetch", async (url, init) => {
    if (url.endsWith("/images/generations")) return Response.json({ data: [{ b64_json: raw.toString("base64") }] });
    const body = JSON.parse(init.body);
    assert.ok(body.output_config.format.schema.properties.defects);
    return Response.json({
      model: body.model,
      stop_reason: "end_turn",
      usage: { input_tokens: 100, output_tokens: 30 },
      content: [{ type: "text", text: JSON.stringify({ defects: ["logo", "camera_gaze"] }) }],
    });
  });
  assert.equal((await run("plan.proponer", plan)).error, undefined);
  const failure = await style("imagen.generar", { escena: "portada" });
  assert.equal(failure.reason, "review_rejected");
  assert.deepEqual(failure.defects, ["logo", "camera_gaze"]);
  assert.equal(failure.background, "tema");
  assert.deepEqual(calls, ["image", "review", "image", "review"]);
  const candidates = [...assets].filter(([, a]) => a.kind === "candidate");
  assert.equal(candidates.length, 2);
  for (const [, a] of candidates) {
    assert.deepEqual(a.file, raw);
    assert.equal(a.metadata.reason, "review_rejected");
  }
  const { preparePhoto, choosePhoto, photoOptions } = local("./src/lib/study-agent/photo-choice.ts");
  const [key, candidate] = candidates[0];
  d.plan.image_style = docs[0].document.plan.image_style;
  d.page.slides[0].background = "tema";
  const ctx = {
    database: { connect: async () => db },
    scope,
    actor: { id: scope.actorId, userType: "noisia_internal", primaryRole: "noisia_admin", status: "active" },
  };
  d.plan.image_style.scenes[0].boxes = [[60, 20, 300, 250]];
  const other = candidates[1][1];
  other.metadata.reason = "pending";
  assert.deepEqual((await photoOptions(ctx,d)).map(p=>p.key),[key]);
  await assert.rejects(preparePhoto(d, candidates[1][0], other), /theme_changed/);
  const head = { document: d, id: "review", revision: 2 };
  docs.push(head);
  await assert.rejects(
    choosePhoto({ ...ctx, actor: { ...ctx.actor, userType: "client" } }, head, key, "view"),
    /acceso_denegado/,
  );
  assert.equal((await choosePhoto(ctx, head, key, "view")).src, "data:image/png;base64," + raw.toString("base64"));
  const dark=structuredClone(head);
  dark.document.plan.image_style.scenes[0].boxes=[[1400,120,1800,560]];
  assert.deepEqual(await choosePhoto(ctx,dark,key,"approve"),{kind:"photo_repair",arreglo:"photo_low_luminance"});
  assert.equal(docs.length,2);
  await choosePhoto(ctx, head, key, "approve");
  assert.equal(docs.length, 3);
  assert.equal(docs.at(-1).origin, "persona");
  const next = docs.at(-1).document;
  const approved = assets.get(next.page.slides[0].image);
  assert.equal(approved.kind, "photo");
  assert.equal(approved.metadata.manual, true);
  assert.deepEqual(assets.get(key).file, raw);
  await assert.rejects(choosePhoto(ctx, docs.at(-1), key, "approve"), /theme_changed/);
  const pixels = await sharp(approved.file).extract({ left: 1000, top: 120, width: 840, height: 440 }).raw().toBuffer();
  assert.ok(pixels.some((c) => c < 60), "the dark subject must remain visible");
  assert.equal(approved.metadata.candidate, key);
  assert.equal(next.page.slides[0].image, candidate.metadata.approved);
  assert.equal(next.page.slides[0].background, undefined);
  assert.equal(d.page.slides[0].image, undefined);
  const {sceneHash} = local("./src/lib/study-style/images.ts");
  assert.equal(approved.metadata.sceneHash,sceneHash(d.plan.image_style.scenes[0]));
  other.metadata.reason = "review_rejected";
  d.plan.image_style.scenes[0].key = "otra";
  await assert.rejects(preparePhoto(d, candidates[1][0], candidates[1][1]), /theme_changed/);
  assert.equal(calls.length, 4);
});

test("missing keys and divider cards use the theme and report notices without buying", async (t) => {
  const { coverage } = local("./src/lib/study-style/photo-coverage.ts");
  const { plan, run, docs, d, style, store, env, calls } = setup([], true, true);
  const saved = process.env.OPENAI_API_KEY;
  delete process.env.OPENAI_API_KEY;
  t.after(()=>{ if(saved===undefined)delete process.env.OPENAI_API_KEY;else process.env.OPENAI_API_KEY=saved; });
  plan.image_style.scenes.pop();
  plan.image_style.count--;
  const photos=await coverage(await store(),scope,plan.image_style.scenes);
  const sources=await env.sources();
  env.sources=async()=>({...sources,photos});
  assert.equal((await run("plan.proponer",plan)).error,undefined);
  assert.equal((await style("imagen.generar",{escena:"portada"})).reason,"unavailable");
  await run("hallazgos.guardar",{...d.findings,base_revision:1});
  const slides=d.page.slides;
  for(const slide of slides) delete slide.image;
  const index=slides[1].blocks[0];
  index.data={};
  const result=await run("pagina.guardar",{base_revision:2,cambios:slides.map(valor=>({op:"agregar",lamina:valor.id,valor}))});
  assert.equal(result.error,undefined);
  const doc=docs.at(-1).document;
  assert.equal(doc.page.slides.filter(s=>s.background==="tema").length,5);
  const findings=inspect(doc,await env.sources(),true).findings.filter(f=>/^regla:R[78]$/.test(f.id));
  assert.deepEqual(findings.map(f=>f.severidad),Array(5).fill("aviso"));
  assert.deepEqual(calls,[]);
});

test("concurrent followers and cached calls receive the same review warnings",async t=>{
  await offlinePhotos(t,["stock_gesture"]);
  const {run,style,calls,plan,docs,assets}=setup();
  await run("plan.proponer",plan);
  const get=()=>style("imagen.generar",{escena:"portada"});
  const [a,b]=await Promise.all([get(),get()]);
  assert.deepEqual(calls,["image","review"]);
  assert.deepEqual(a.warnings,["stock_gesture"]);
  assert.deepEqual(b,a);
  assert.deepEqual(await get(),a);
  assert.deepEqual(assets.get(a.asset).metadata.bakedBoxes,plan.image_style.scenes[0].boxes);
  assert.equal(docs.length,1);
});
test("two resumptions of one paid original share one review",async t=>{
  await offlinePhotos(t);
  const {plan,run,style,calls,assets}=setup();
  await run("plan.proponer",plan);
  const file=await sharp({create:{width:1536,height:1024,channels:3,background:"#fff"}}).png().toBuffer();
  assets.set("a_000000001111",{kind:"candidate",mime:"image/png",file,metadata:{scene:"portada",reason:"bake_failed"}});
  const get=()=>style("imagen.generar",{escena:"portada"});
  const [a,b]=await Promise.all([get(),get()]);
  assert.deepEqual(calls,["review"]);
  assert.equal(a,b);
  assert.equal([...assets.values()].filter(r=>r.kind==="photo").length,1);
});
test("a portrait moves to the measured clear side on the right",async t=>{
  await offlinePhotos(t);
  const {plan,run,style,calls,assets,docs}=setup();
  Object.assign(plan.image_style.scenes[0],{shape:"portrait",boxes:[[30,30,330,450]]});
  await run("plan.proponer",plan);
  const white=await sharp({create:{width:400,height:1536,channels:3,background:"#fff"}}).png().toBuffer();
  const file=await sharp({create:{width:1024,height:1536,channels:3,background:"#222"}})
    .composite([{input:white,left:624,top:0}]).png().toBuffer();
  assets.set("a_000000001111",{kind:"candidate",mime:"image/png",file,metadata:{scene:"portada",reason:"low_luminance"}});
  const key=await style("imagen.generar",{escena:"portada"});
  assert.deepEqual(calls,["review"]);
  assert.deepEqual(docs.at(-1).document.plan.image_style.scenes[0].boxes,[[724,30,1024,450]]);
  assert.ok(assets.has(key));
});
