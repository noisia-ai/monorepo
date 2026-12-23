import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import test from "node:test";
import { chromium, webkit } from "playwright";
import { gallery } from "../study-browser/stories.mjs";

const local = createRequire(resolve("apps/studio/package.json"));
const { managedTurn, TOOL_CALLS } = local("./src/lib/agent-tools/managed-turn.ts");
const { compose } = local("./src/lib/study-agent/compose.ts");
const { currentPending } = local("./src/lib/study-agent/notices.ts");
const { fixture, example } = local("./src/lib/study-agent/eval.ts");
const { inspect } = local("./src/lib/study-agent/gates.ts");
const { reviewBatches } = local("./src/lib/study-agent/reviewer.ts");
const { planUnit, openingPatch, runStage, readUsage, permits } = local("./src/lib/study-agent/units.ts");
const { chartPoster } = local("./src/lib/study-page/poster.ts");

async function evaluate() {
  const doc = fixture(), sources = structuredClone(example);
  const { stories, story_list: list } = doc;
  delete doc.stories;
  delete doc.story_list;
  const table = sources.refs.q_000000000002;
  for (const name of ["Horario", "Servicio", "Rapidez", "Confianza", "Disponibilidad"]) {
    table.rows.push({ motivo: { k: "m" + (table.rows.length + 1), l: name }, mentions: 64, up: 40, down: 24, saldo: 16 });
  }
  table.total_rows = table.rows.length;
  const reading = doc.page.slides[1];
  reading.blocks = [{ id: "b1", area: "main", component: "glossary", text: { label_1: "Motivo", body_1: "Razón de compra" }, data: {} }];
  const long = "c_000000000009", short = "c_000000000001";
  sources.refs[long] = { ...sources.refs[short], id: long, text: "El pedido llegó a tiempo. ".repeat(12).trim() };
  const evidence = doc.page.slides.find(s => s.id === "s05");
  evidence.blocks[0].data.voice = [long];
  stories.stories[1].scenes[1].context = "El precio aparece en {{ref:q_000000000002.mentions[motivo=m02]}} menciones.";
  let head = { id: "page", revision: 1, document: doc }, batches = 0, passes = 0;
  const history = ["plan", "hallazgos"].map(name => ({ name, status: "done", actual: "0", thread: name }));
  const read = async () => structuredClone(head);
  const env = {
    edition: doc.edition, sources: async () => sources,
    store: { read, async replay() {}, async save(v) {
      assert.equal(v.base, head.revision);
      return head = structuredClone({ ...v, id: v.key, revision: head.revision + 1 });
    } },
  };
  const reviewed=[];
  let previous;
  const review = async (changed) => {
    reviewed.push(changed);
    const { page } = inspect(head.document, sources);
    const issues=await reviewBatches(page, head.revision, {
      async reserve(ticket) { return { ticket }; },
      async settle() {},
    }, 1000000, async ({ body }) => {
      if (++batches === 1) throw Object.assign(Error("outage"), { status: 503, request_id: "req_fixture" });
      const { slides } = JSON.parse(body);
      if(previous)assert.deepEqual(slides.map(s=>s.id),["s01","s03"]);
      const issues = passes === 0 && slides[0].id === "s01" ?
        [{ severidad: "alto", lamina: "s01", regla: "apertura", detalle: "Falta una pregunta", arreglo: "Reformula el título" },
        { severidad:"medio",lamina:"s03",regla:"claridad",detalle:"Precisa la medida",arreglo:"Nombra la medida" }] : [];
      return { input: 10, output: 10, text: JSON.stringify({ issues }) };
    }, async (_, ids) => ({ images: ids.map(() => "sealed"), data: { ids, findings: [] } }),{previous,sleep:async ms=>assert.equal(ms,5000)});
    previous={page,issues};
    return issues;
  };
  // A recorded API exchange with journal replay and real writer contracts.
  // All inputs, revisions, usage and review replies are synthetic.
  for (let step = 0; step < 20; step++) {
    const next = planUnit(history, head.document, head.revision, { language: "es-MX", rules: [], mount: false, restart: false });
    if (!next) break;
    const { name } = next;
    const u = { ...next, key: name + step, language: "es-MX", revision: head.revision, thread: name, reserved: "2000000" };
    const answers = new Map();
    let data, version = 0, sends = 0;
    function* events(issues) {
      const tool = (name, id, input = {}) => ({ kind: "tool", id, name, input });
      const write = (name, id, args) => tool(name, id, { ...args, base_revision: head.revision });
      const replace = (valor, id) => write("pagina__guardar", id, { cambios: [{ op:"reemplazar",lamina:valor.id,valor }] });
      yield { kind: "person", id: "start" };
      if (name === "apertura") {
        for (let i = 0; i <= TOOL_CALLS; i++) yield tool("pagina__leer", "read"+i);
      } else if (name === "revision") {
        assert.equal(issues[0].severidad, "alto");
        const slide = structuredClone(head.document.page.slides[0]);
        assert.equal(issues[1].severidad,"medio");
        passes++;
        slide.title = "¿Qué lleva a elegir?";
        yield replace(slide, "fix");
        const other=structuredClone(head.document.page.slides.find(s=>s.id==="s03"));
        other.title="Menciones por motivo";
        yield replace(other,"fix-detail");
      } else if (name === "cierre") {
        yield replace(head.document.page.slides.at(-1), "closing");
      } else if (name === "lista") {
        yield write("historias__lista", "long", { items:list.items });
        assert.equal(answers.get("long").data.codigo,"cita_no_cabe");
        yield tool("citas__candidatas", "search", { estudio:"actual",motivo:"m01",cortas:true,pais:"MX",n:1 });
        const voice = answers.get("search").data.items[0];
        const slide = structuredClone(evidence);
        slide.blocks[0].data.voice.push(voice.id);
        yield replace(slide, "voice");
        for (const story of stories.stories) for (const scene of story.scenes)
          if (scene.type === "quote") scene.text = voice.text;
        yield write("historias__lista", "list", { items:list.items });
      } else if (name === "historias") {
        yield write("historias__guardar", "first", { cambios:stories });
        assert.ok(answers.get("first").data.findings.some(f=>f.id==="una_cifra_por_pantalla"));
        yield write("historias__lista", "adjusted-list", { items:list.items });
        yield write("historias__guardar", "second", { cambios:stories });
        assert.ok(answers.get("second").data.degraded);
      }
      yield {kind:"idle",id:"end",reason:"end_turn",pending:[]};
    }
    const result = await runStage(u, [], {
      read, review:name==="listo"?async()=>[]:review, openingRefs: async () => sources.refs,
      async repairOpening(d, base_revision) {
        const response = await compose(env,"pagina.guardar",{base_revision,cambios:openingPatch(d,"q_000000000001")},"base");
        assert.ok(!response.error,JSON.stringify(response.data));
      },
      async validate(d) { return inspect(d,sources).findings.map(f=>f.arreglo); },
      usage:async()=>readUsage(data,u.key),
      async turn(issues) {
        const result = await managedTurn({
          profile:"synthetic",key:u.key,text:u.instruction,limitCents:200,unit:{cents:200},
          async authorize(){},
          storage:{ async read(){return {revision:String(version),data:structuredClone(data)};},
            async save(r,v){assert.equal(r,String(version));data=structuredClone(v);return String(++version);},
            async orphan(){assert.fail();} },
          api:{async create(){return "offline";},async send(){sends++;return "start";},
            async *events(){yield* events(issues);},
            async answer(_,id,reply){answers.set(id,reply);},async cost(){return "3";}},
          async execute(call,_memory,_id,authority){
            const tool=call.name.replace("__",".");
            assert.ok(permits(tool,name));
            if(tool==="pagina.leer")return {data:{revision:head.revision}};
            if(tool==="citas.candidatas")return {data:{items:[sources.refs[short]]}};
            const reply=await compose({...env,storyRejections:authority.storyRejections},tool,call.input,call.id);
            if(!["long","first"].includes(call.id))assert.ok(!reply.error,JSON.stringify(reply.data));
            return reply;
          },
        });
        return {paused:result.estado==="pausa"};
      },
    });
    assert.equal(sends,1);
    assert.equal(result?.status,"done",name+" "+JSON.stringify(result));
    if (name==="apertura") assert.ok(result.pending.includes("tool_limit") && !result.pending.includes("unidad_incompleta"));
    history.push({...u,...result,revision:head.revision});
  }
  assert.equal(history.at(-1).name,"listo");
  assert.equal(passes,1);
  assert.deepEqual(reviewed,[undefined,["s01","s03"]]);
  assert.deepEqual(previous.issues,[]);
  assert.deepEqual(history.find(row=>row.name==="revision").pending,[]);
  assert.ok(head.document.stories);
  const pending=currentPending(history.at(-1),head,history);
  assert.match(JSON.stringify(pending),/cifra.*240/);
  const { stories:saved }=inspect(head.document,sources);
  const scene=saved.stories[1].scenes[2];
  assert.equal(scene.spec.table.rows.at(-1).motivo.l,"Otros");
  for (const s of saved.stories.flatMap(story=>story.scenes)) if(s.type==="chart")
    s.poster=chartPoster(s.spec,{surface:"story",width:912,height:853,locale:"es-MX"});
  console.log("KFC v10",history.map(r=>r.name).join(" → "),saved.stories.length,"stories",pending);
  return saved;
}

test("D · KFC v10 reaches listo without a click and renders the saved stories",async t=>{
  const saved=await evaluate();
  const folder=resolve(process.env.RUNNER_TEMP || ".data","journey-screens","kfc-v10");
  await mkdir(folder,{recursive:true});
  for(const engine of [chromium,webkit]){
    const browser=await engine.launch();
    try {
      for(const width of [390,1440])await t.test(engine.name()+" "+width,async child=>{
        const page=await gallery(child,browser,width,true,"2",saved);
        for(const scene of [1,2]){
          await page.keyboard.press("ArrowRight");
          await page.locator(`.ui-story-player[data-active="1"][data-scene="${scene}"]`).waitFor();
          const active=page.locator("article[aria-hidden=false]");
          if(scene===1)await active.getByText(/precio aparece en 240/).waitFor();
          else await active.locator("[data-plot] svg text").filter({hasText:"Otros"}).first().waitFor();
          await page.screenshot({path:join(folder,`${engine.name()}-${width}-${scene}.png`)});
        }
      });
    } finally {await browser.close();}
  }
});
