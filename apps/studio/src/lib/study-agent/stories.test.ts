import assert from "node:assert/strict";
import test from "node:test";
import type { Pool } from "pg";
import { fixture, example } from "./eval";
import { freeze } from "./publish";
import { readStories, storyProjection } from "./stories";
import { studyProgress } from "./units";
import { pagePath, storyPath } from "../study-stories/navigation";

test("P5: the player only receives safe resolved stories, stripping source URLs and stale locators", () => {
  const { page, stories } = freeze(fixture(), example, (_, s) => s);
  const scenes = stories.stories.flatMap((s) => s.scenes);
  const chart = scenes.find((s) => s.type === "chart")!;
  const post = scenes.find((s) => s.type === "post")!;
  post.url = "https://post.example.invalid/";
  chart.spec.table.drill = { 0: "old" };
  const projection = storyProjection(page, stories, true);
  assert.doesNotMatch(JSON.stringify(projection), /post\.example\.invalid|"old"|"slides"|"document"/);
  assert.ok(JSON.stringify(storyProjection(page, stories, false)).includes("post.example.invalid"));
  assert.throws(() => storyProjection(page, { ...stories, internal: true }, true));
  post.text = "q_123456789abc";
  assert.throws(() => storyProjection(page, stories, true));
});

test("P5: a recipient may never open the draft or substitute the actor", async () => {
  const previous = { ...process.env };
  Object.assign(process.env, {
    NOISIA_AGENT_ENABLED: "true",
    NOISIA_AGENT_STUDIES_ENABLED: "true",
    NOISIA_STUDY_AGENT_ENABLED: "true",
  });
  try {
    const pool = { connect: () => assert.fail("access rejected before querying") } as unknown as Pool;
    const s = { workspace: "one", actor: "reader", team: false, brand: "brand", organization: "org" };
    const actor = {
      id: "reader",
      userType: "client",
      primaryRole: "client_viewer",
      status: "active",
      organizationId: "org",
    };
    assert.equal(
      await readStories(pool, s, actor, { study: "draft", revision: 3 }, "a".repeat(43)),
      undefined,
    );
    assert.equal(await readStories(pool, s, actor), undefined);
    assert.equal(await readStories(pool, s, { ...actor, id: "other" }, undefined, "a".repeat(43)), undefined);
  } finally {
    process.env = previous;
  }
});
test("P5: the shared link stays in the fragment and a draft keeps its revision", () => {
  const hash = "#" + "x".repeat(43);
  const url = pagePath("/online", 3, undefined, hash, "s04");
  assert.equal(url, "/online?view=page&fromStory=3&slide=s04" + hash);
  assert.equal(storyPath("/online", 3, {study:"published"}, hash), "/online/historias/published/3" + hash);
  assert.equal(
    storyPath("/online", 4, { study: "draft", revision: 8 }),
    "/online/historias/draft/4?revision=8",
  );
});
test("P5: one current stage and ordered chapters without identifiers, prompts or stale attempts", () => {
  const progress = studyProgress(
    [
      { name: "plan", status: "done" },
      { name: "hallazgos", status: "done" },
      { name: "apertura", status: "done" },
      { name: "capitulo-c1", status: "failed" },
      { name: "capitulo-c1", status: "done" },
      { name: "capitulo-c2", status: "paused" },
    ],
    fixture(),
  );
  assert.deepEqual(
    progress.filter((s) => s.status === "current"),
    [{ label: "chapter", number: 2, status: "current" }],
  );
  assert.equal(progress.filter((s) => s.status === "done").length, 4);
  assert.equal(progress.at(-1)?.status, "pending");
  assert.doesNotMatch(JSON.stringify(progress), /capitulo-c|prompt|cost|micro_usd/);
});

test("the live projection binds photos, source bars and the anonymous card to their own scenes",()=>{
  const {page,stories}=freeze(fixture(),example,(_,s)=>s);
  const cover="data:image/jpeg;base64,AAAA";
  const shot="data:image/png;base64,AABB";
  page.slides[0]!.image=cover;
  const quote=page.slides.find(s=>s.id==="s08")!.blocks[0]!;
  quote.component="quote_capture";
  quote.assets.capture=shot;
  const media=()=>storyProjection(page,stories,true).media;
  const projection=media();
  assert.equal(projection["a/0"]?.cover,cover);
  assert.deepEqual(projection["a/2"]?.networks?.map(n=>n.value),[600,400,200]);
  assert.equal(projection["c/2"]?.capture,shot);
  assert.equal(projection["c/0"]?.capture,undefined);
  assert.equal(projection["f/2"]?.logo,"noisia");
  quote.quotes.voice![0]!.text="Otra voz";
  page.slides[0]!.image="https://example.invalid/external.jpg";
  assert.equal(media()["a/0"]?.cover,undefined);
  assert.equal(media()["c/2"]?.capture,undefined);
  page.slides[0]!.image=cover;
  page.theme.image.no_photos=true;
  assert.equal(media()["a/0"]?.cover,undefined);
});

test("seven stories can be published with a measured climax and three ordered recommendations",async()=>{
  const {inspect}=await import("./gates");
  const {studyDocumentSchema}=await import("../study-spec/layers");
  const {designFixture}=await import("./design-fixture");
  const {doc,src:example}=designFixture(fixture());
  const list=doc.story_list!.items;
  const stories=doc.stories!.stories;
  const comparison=structuredClone(stories[1]!);
  comparison.id="comparison";
  comparison.title="La ventaja frente a otras opciones";
  comparison.scenes=[
    {type:"hook",text:"¿Qué nos distingue?",from_slide:"s07"},
    {type:"chart",spec:{block:"s07/b1"},focus:comparison.title,variant:"story",from_slide:"s07",note:"Menciones del motivo"},
    comparison.scenes.find(s=>s.type==="quote")!,
    {type:"takeaway",text:"La facilidad es la ventaja.",from_slide:"s07"},
  ];
  stories.splice(4,0,comparison);
  list.splice(4,0,{...list[1]!,id:comparison.id,question:comparison.title,
    scenes:comparison.scenes.map(({type,from_slide})=>({type,from_slide}))});
  const closing=stories.at(-1)!;
  const actions=["Facilitar la elección.","Anticipar el precio.","Confirmar la entrega."];
  const refs=actions.map((_,i)=>"q_000000000002.mentions[motivo=m0"+(i+1)+"]");
  doc.page.slides.find(slide=>slide.id==="s11")!.blocks=[
    {id:"b1",area:"main",component:"recommendations",
      data:Object.fromEntries(refs.flatMap((ref,i)=>[
        ["figure_"+(i+1),ref],["image_"+(i+1),"a_"+String(i+1).padStart(12,"0")]])),

      text:Object.fromEntries(actions.flatMap((text,i)=>[["label_"+(i+1),text],["body_"+(i+1),[
        "Coloca el acceso en la primera pantalla. Ver p. 9. Precedente Tienda Alfa probó el acceso directo.",
        "Expón el total al elegir. Ver p. 9. Territorio abierto. Buscamos precios en las tiendas.",
        "Envía un aviso al salir. Ver p. 9. Territorio abierto. Buscamos avisos de entrega en tiendas.",
      ][i]!]]))},
  ];
  closing.scenes.splice(1,1,...actions.map((text,i)=>({
    type:"bet" as const,text,from_slide:"s11",note:"Menciones del motivo",value:{ref:refs[i]!,field:"mentions"},
    ...(i?{open_field:true as const}:{precedent:"El acceso directo ya funciona."}),
  })));
  list.at(-1)!.scenes=closing.scenes.map(({type,from_slide})=>({type,from_slide}));
  const result=inspect(studyDocumentSchema.parse(doc),example,true);
  assert.deepEqual(result.findings.filter(f=>f.grupo==="historias" || f.severidad==="bloquea"),[]);
  const frozen=freeze(doc,example);
  const {resolved}=storyProjection(frozen.page,frozen.stories,true);
  assert.equal(resolved.stories.length,7);
  assert.deepEqual(resolved.stories.at(-1)!.scenes.flatMap(s=>s.type==="bet"?[s.value.value]:[]),[300,240,180]);
  closing.scenes.splice(2,1);
  assert.ok(inspect(doc,example,true).findings.some(f=>f.id==="apuesta_completa"));
});
