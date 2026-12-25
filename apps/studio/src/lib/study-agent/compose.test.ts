import assert from "node:assert/strict";
import test from "node:test";
import { designFixture } from "./design-fixture";
import { freeze } from "./publish";
import { example, fixture } from "./eval";
import { studyDocumentSchema } from "../study-spec/layers";
import { quoteForRole } from "../study-data/project";
import { syntheticDocument as d, syntheticRefs as refs, syntheticResolvedPage } from "../study-spec/fixtures";
import { compose, patch, type Runtime } from "./compose";
import { inspect, textGates } from "./gates";
import { answerContent } from "../agent-tools/managed-transport";
import { complete, sequence, nextStage, tableFiles, permits } from "./units";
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
        const row = { id: v.key, revision: docs.length + 1, document: v.document, pending:v.pending };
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

function readingPage() {
  const doc = fixture();
  const first = "c_000000000001", long = "c_000000000003";
  const plain = "En Brasaluz's pedí café & té.";
  const sources = structuredClone(example);
  const voice = sources.refs[first];
  voice.text = "En Brasaluz&apos;s pedí caf&#233; &amp; té.";
  const refs = { ...sources.refs, [long]: { ...voice, id: long, text: "La espera fue larga. ".repeat(14).trim() } };
  const reading = doc.page.slides[1]!;
  reading.title = "Cómo leer la conversación";
  reading.blocks = [{ id: "b1", area: "main", component: "glossary", data: {}, text: {
    label_1: "Base", body_1: "Recolectamos {{ref:q_000000000001.mentions}} menciones.",
    label_2: "Motivo", body_2: "La razón para elegir.",
  } }];
  doc.page.slides.splice(-1, 0, { ...doc.page.slides[4]!, id: "s13", title: "La espera se alarga",
    blocks: [{ id: "b1", area: "main", component: "quote_bubble", data: { voice: [long] } }] });
  for (const story of doc.stories!.stories) for (const scene of story.scenes)
    if (scene.type === "quote") scene.text = story.id === "b" ? plain : voice.text;
  return { doc, refs, plain, first } as const;
}

test("apertura needs a visible, unfiltered total on the reading slide", () => {
  const { doc, refs } = readingPage();
  const step = sequence(doc).find(s => s.name === "apertura")!;
  const done = () => complete({ name: step.name, revision: 2 }, 3, doc, refs);
  assert.ok(done());
  const block = doc.page.slides[1]!.blocks[0]!;
  assert.ok("text" in block && block.text);
  for (const text of ["Recolectamos menciones.", "1200", "{{ref:q_000000000002.mentions[motivo=m01]}}",
    "{{ref:q_000000000099.mentions}}"]) {
    block.text.body_1 = text;
    assert.equal(done(), false, text);
  }
  block.text.body_1 = "{{ref:q_000000000001.mentions}}";
  const base = refs.q_000000000001.base;
  base.filters = { network: "Foro" };
  assert.equal(done(), false);
  delete base.filters;
  base.period.from = "2026-02-01";
  assert.equal(done(), false);
  base.period.from = doc.edition.period.from;
  refs.q_000000000001.rows[0]!.mentions = 3;
  assert.equal(done(), false);
  assert.match(step.prompt, /corpus\.total.*mentions/);
});

test("quote projection decodes named and numeric entities without changing evidence", () => {
  const { refs, first, plain } = readingPage();
  for (const role of ["client", "team"] as const) assert.equal(quoteForRole(refs[first], role).text, plain);
  assert.match(refs[first].text, /&apos;/);
});

test("page to six stories through the actual tools and all story gates", async () => {
  process.env.NOISIA_STUDY_AGENT_ENABLED = "true";
  const { env, docs } = setup();
  const { doc: reading, refs, plain, first } = readingPage();
  const { doc, src: sources } = designFixture(reading);
  sources.refs[first] = { ...refs[first], country: "MX" };
  env.sources = async () => sources;
  const { questions, chapters, empty, image_style, literals, logos } = doc.plan;
  const save = async (name: string, input: object) => {
    const result = await compose(env, name, { ...input, ...(docs.length && { base_revision: docs.length }) }, name);
    assert.ok(!result.error, name + " " + JSON.stringify(result.data));
  };
  await save("plan.proponer", { questions, chapters, empty, image_style, literals, logos });
  await save("hallazgos.guardar", doc.findings);
  await save("pagina.guardar", { cambios: doc.page.slides.map(valor => ({ op: "agregar", lamina: valor.id, valor })) });
  await save("historias.lista", { items: doc.story_list!.items });
  await save("historias.guardar", { cambios: doc.stories });
  const saved = studyDocumentSchema.parse(docs.at(-1)!.document);
  const result = inspect(saved, sources, true);
  assert.deepEqual(result.findings.filter(f => f.grupo === "historias" || f.severidad === "bloquea"), []);
  assert.deepEqual(result.stories!.stories.map(s => s.kind), ["apertura", "capitulo", "capitulo", "capitulo", "climax", "cierre"]);
  assert.match(result.page!.slides.find(s => s.id === "s02")!.blocks[0]!.text.body_1!, /1,200/);
  const client = freeze(saved, sources);
  assert.equal(client.page.slides.find(s => s.id === "s05")!.blocks[0]!.quotes.voice![0]!.text, plain);
  assert.doesNotMatch(JSON.stringify(client), /&apos;|&#233;/);
  const scenes = client.stories.stories.flatMap(s => s.scenes);
  assert.ok(scenes.some(s => s.type === "base" && s.from_slide === "s02"));
  assert.deepEqual(scenes.flatMap(s => s.type === "quote" ? [s.text] : []), [plain, plain]);
  const altered = saved.stories!.stories[1]!.scenes.find(s => s.type === "quote")!;
  altered.text += "!";
  assert.ok(inspect(saved, sources, true).findings.some(f => f.severidad === "bloquea"));
});

test("historias.lista rejects an impossible quote or post before saving, but allows a short alternative", async () => {
  process.env.NOISIA_STUDY_AGENT_ENABLED = "true";
  for (const type of ["quote", "post"] as const) {
    const { env, docs } = setup();
    const { doc, refs, first } = readingPage();
    env.sources = async () => ({ ...example, refs });
    env.rejections = 2;
    const items = structuredClone(doc.story_list!.items);
    const scene = items.flatMap(i => i.scenes).find(sc => sc.type === type)!;
    scene.from_slide = "s13";
    delete doc.stories;
    delete doc.story_list;
    docs.push({ id: "page", revision: 1, document: doc });
    const list = (key: string) => compose(env, "historias.lista", { items, base_revision: 1 }, key);
    const bad = await list("bad");
    assert.ok(bad.error, type);
    assert.match(JSON.stringify(bad.data), /s13.*260.*otra lámina.*otro tipo de escena/i);
    assert.equal(docs.length, 1);
    const block = doc.page.slides.at(-2)!.blocks[0]!;
    assert.ok("data" in block && Array.isArray(block.data.voice));
    block.data.voice.push(first);
    assert.ok(!(await list("mixed")).error);
  }
});

test("automatic stories save a short verified voice in the opening and its matching chapter",async()=>{
  process.env.NOISIA_STUDY_AGENT_ENABLED="true";
  const {docs,env}=setup();
  const {doc,src}=designFixture(fixture());
  const chapter=doc.stories!.stories[1]!;
  chapter.scenes=chapter.scenes.filter(s=>s.type!=="quote");
  doc.story_list!.items[1]!.scenes=chapter.scenes.map(({type,from_slide})=>({type,from_slide}));
  const {stories,...draft}=doc;
  docs.push({id:"initial",revision:1,document:draft});
  const result=await compose({...env,automaticStories:true,sources:async()=>src},"historias.guardar",{base_revision:1,cambios:stories},"auto");
  assert.ok(!result.error,JSON.stringify(result.data));
  const saved=studyDocumentSchema.parse(docs.at(-1)!.document);
  for(const i of [0,1]){
    const story=saved.stories!.stories[i]!;
    const quote=story.scenes.find(s=>s.type==="quote");
    assert.ok(quote && quote.type==="quote");
    assert.equal(quote.text,refs.c_000000000001.text);
    assert.equal(quote.from_slide,"s05");
    assert.deepEqual(saved.story_list!.items[i]!.scenes,story.scenes.map(({type,from_slide})=>({type,from_slide})));
  }
  assert.ok(!inspect(saved,src,true).findings.some(f=>f.grupo==="historias"));
});

test("B6d a rejected shared quote or story leaves the whole dependency group intact",async()=>{
  for(const shared of ["quote","story"]){
    const {docs,env}=setup();
    const doc=structuredClone(d);
    if(shared==="quote"){
      delete doc.stories;
      delete doc.story_list;
      doc.page.slides[7]!.blocks=structuredClone(doc.page.slides[4]!.blocks);
    }
    const ids=shared==="quote"?["s05","s08"]:[...new Set(doc.stories!.stories[0]!.scenes.map(scene=>scene.from_slide))].slice(0,2);
    assert.equal(ids.length,2);
    docs.push({id:"before",revision:1,document:doc});
    const cambios=ids.map((lamina,i)=>({lamina,op:"reemplazar",valor:{...doc.page.slides.find(slide=>slide.id===lamina),title:i?"Mal — texto":"La percepción mejora"}}));
    const result=await compose({...env,reviewSlides:ids},"pagina.guardar",{base_revision:1,cambios},"shared");
    assert.equal(docs.length,1);
    assert.match(JSON.stringify(result.data),/depend|junt/i);
  }
});
test("B6d review gives a field limit in the edition language",async()=>{
  const {docs,env}=setup();
  const doc=structuredClone(d);
  doc.edition.language="en-US";
  docs.push({id:"before",revision:1,document:doc});
  const valor={...doc.page.slides[1],blocks:[{component:"method",id:"b1",area:"main",data:{},text:{body_4:"x".repeat(212)}}]};
  const result=await compose({...env,reviewSlides:["s02"]},"pagina.guardar",{base_revision:1,cambios:[{op:"reemplazar",lamina:"s02",valor}]},"limit");
  assert.match(JSON.stringify(result.data),/body_4: 212 of 120 characters/);
});
test("B6d an unchanged chart with a small base does not block a correction",async()=>{
  const {docs,env}=setup();
  const doc=structuredClone(d);
  delete doc.stories;
  delete doc.story_list;
  const chart=doc.page.slides[2]!.blocks[0]!;
  assert.ok("chart" in chart && "ref" in chart.chart.data);
  const data=structuredClone(refs);
  const source=data[chart.chart.data.ref as keyof typeof data];
  assert.ok("rows" in source);
  source.columns.push({name:"cuota",role:"measure",type:"ratio",unit:"percent",format:"pct"});
  source.rows[0]!.mentions=15;
  source.rows.forEach(r=>r.cuota=0.1);
  env.sources=async()=>({refs:data,theme:syntheticResolvedPage.theme,rules:[],approvals:{plan:true,tres_frases:true}});
  docs.push({id:"base",revision:1,document:doc});
  assert.ok(inspect(doc,await env.sources(doc)).findings.some(f=>f.id==="tipo_cuenta" && f.detalle==="base_chica"));
  const cambios=[{lamina:"s03",op:"reemplazar",valor:doc.page.slides[2]},
    {lamina:"s02",op:"reemplazar",valor:{...doc.page.slides[1],title:"Conversación observada"}}];
  const result=await compose({...env,reviewSlides:["s02","s03"]},"pagina.guardar",{base_revision:1,cambios},"prior");
  assert.equal(docs.length,2,JSON.stringify(result.data));
});
test("B6d empty and small-base charts give a usable repair in both edition languages",async()=>{
  const {feedback}=await import("./review-batch");
  for(const [cause,es,en] of [
    ["base_chica",/30 menciones.*mentions/,/30 mentions.*mentions/],
    ["empty",/filas visibles.*conversation_total/,/visible rows.*conversation_total/],
  ] as const){
    const finding={lamina:"s03",bloque:"b1",grupo:"grafica",id:"tipo_cuenta",severidad:"bloquea",detalle:cause,arreglo:"Try table"} as const;
    assert.match(feedback(finding,true),es);
    assert.match(feedback(finding,false),en);
  }
});
test("B6d one unknown dataset cannot discard an independent correction or bypass authorization",async()=>{
  for(const revoked of [false,true]){
    const {docs,env}=setup(),doc=structuredClone(d);
    delete doc.stories;
    delete doc.story_list;
    docs.push({id:"base",revision:1,document:doc});
    let checked=false;
    env.sources=async candidate=>{
      if(JSON.stringify(candidate).includes("q_ffffffffffff") || checked && revoked){
        checked=true;throw Error("acceso_denegado");
      }
      return {refs,theme:syntheticResolvedPage.theme,rules:[],approvals:{plan:true,tres_frases:true}};
    };
    const broken={...doc.page.slides[1],blocks:[{id:"b1",area:"main",component:"conversation_total",data:{total:"q_ffffffffffff.mentions"}}]};
    const cambios=[{lamina:"s02",op:"reemplazar",valor:broken},{lamina:"s01",op:"reemplazar",valor:{...doc.page.slides[0],title:"La conversación de la marca"}}];
    const result=await compose({...env,reviewSlides:["s01","s02"]},"pagina.guardar",{base_revision:1,cambios},"unknown");
    assert.equal(docs.length,revoked?1:2,JSON.stringify(result.data));
  }
});
