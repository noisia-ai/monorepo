import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import React, { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";

// The components are compiled with the classic JSX runtime under the test loader, so they read React from the global.
Object.assign(globalThis, { React });
const { SignalFinishedStudies, signalFinishedStudiesV1, signalStudyMotiveLeanV1 } = await import("../../components/signal-v2/SignalFinishedStudies");

test("only finished studies are offered to a reader of the deliverables, in the order they came", () => {
  const studies = [{ id: "c", status: "running" }, { id: "b", status: "completed" }, { id: "x", status: "failed" },
    { id: "q", status: "queued" }, { id: "a", status: "completed" }, { id: "z", status: "canceled" }];
  assert.deepEqual(signalFinishedStudiesV1(studies).map(study => study.id), ["b", "a"]);
  assert.deepEqual(signalFinishedStudiesV1([]), []);
});

test("a motive leans to the signal the study counted more of, and to neither on a tie or without signal", () => {
  assert.equal(signalStudyMotiveLeanV1({ mentions_with_trigger_signal: 3, mentions_with_barrier_signal: 1 }), "trigger");
  assert.equal(signalStudyMotiveLeanV1({ mentions_with_trigger_signal: 1, mentions_with_barrier_signal: 3 }), "barrier");
  assert.equal(signalStudyMotiveLeanV1({ mentions_with_trigger_signal: 2, mentions_with_barrier_signal: 2 }), null);
  assert.equal(signalStudyMotiveLeanV1({ mentions_with_trigger_signal: 0, mentions_with_barrier_signal: 0 }), null);
});

for (const locale of ["es-MX", "en-US"]) test(`${locale}: before the studies arrive the section says it is loading`, async () => {
  const messages = JSON.parse(await readFile(new URL(`../../../messages/${locale}.json`, import.meta.url), "utf8"));
  const html = renderToStaticMarkup(createElement(NextIntlClientProvider,
    { locale, messages, timeZone: "UTC" } as React.ComponentProps<typeof NextIntlClientProvider>,
    createElement(SignalFinishedStudies, { workspaceId: "00000000-0000-4000-8000-000000000001" })));
  assert.match(html, /aria-busy="true"/);
  assert.ok(html.includes(locale === "es-MX" ? "Cargando los estudios" : "Loading the studies"));
});

test("the section shows what a study found and none of the counts of the cut it was read from", async () => {
  const source = await readFile(new URL("../../components/signal-v2/SignalFinishedStudies.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(source, /kappa|corpus_mentions|share_of_directed|about_the_subject|with_a_motive|cap_micro_usd|spent_micro_usd/);
  // A quote is read as a person reads it: the entities a provider left in the post become their characters.
  assert.match(source, /\{signalDisplayTextV1\(item\.quote\)\}/);
  assert.doesNotMatch(source, /\{item\.quote\} </);
  for (const locale of ["es-MX", "en-US"]) {
    const messages = JSON.parse(await readFile(new URL(`../../../messages/${locale}.json`, import.meta.url), "utf8"));
    assert.deepEqual(Object.keys(messages.SignalV2.finishedStudies).sort(),
      ["directional", "empty", "emptyTeam", "help", "lean", "loading", "loadingStudy", "title", "unavailable"]);
    assert.deepEqual(Object.keys(messages.SignalV2.finishedStudies.lean).sort(), ["barrier", "trigger"]);
  }
});

test("a finished study opens in a single panel and keeps the collected quote with its source", async t => {
  const { Window } = await import("happy-dom");
  const browser = new Window({ width: 390 });
  const { act } = React;
  Object.assign(globalThis, { window: browser, self: browser, document: browser.document, navigator: browser.navigator,
    HTMLElement: browser.HTMLElement, Element: browser.Element, Node: browser.Node, IS_REACT_ACT_ENVIRONMENT: true });
  const { createRoot } = await import("react-dom/client");
  const messages = JSON.parse(await readFile(new URL("../../../messages/es-MX.json", import.meta.url), "utf8"));
  const study = { id: "example", status: "completed", name: "Estudio de prueba" };
  t.mock.method(globalThis, "fetch", async (url: string) => Response.json({ studies: url.endsWith("/example")
    ? [{ ...study, output: { motives: [{ motive_key: "one", wording: { es: { name: "Acceso", definition: "Opciones" } },
      layer: Object.keys(messages.Studies.layer)[0], permission: Object.keys(messages.Studies.permission)[0], lean: "trigger",
      verbatims: [{ quote: "A &amp; B", platform: "Web", url: "https://example.invalid/post", published_at: "2026-12-01" }] }] } }]
    : [study, { ...study, id: "pending", status: "running" }] }));
  const element = document.createElement("div");
  document.body.appendChild(element);
  const root = createRoot(element);
  try {
    await act(async () => root.render(<NextIntlClientProvider locale="es-MX" messages={messages} timeZone="UTC">
      <SignalFinishedStudies workspaceId="synthetic" />
    </NextIntlClientProvider>));
    const click = async (selector: string) => act(async () => element.querySelector<HTMLButtonElement>(selector)!.click());
    assert.equal(element.querySelectorAll(".ui-list__row").length, 1);
    await click(".ui-list__row button");
    assert.ok(element.querySelector(".ui-list button[aria-expanded=true]"));
    assert.equal(element.querySelector(".ui-list .ui-quote"), null);
    assert.equal(element.querySelector(".ui-panel .ui-group__head .ui-section__description")?.textContent, messages.SignalV2.finishedStudies.lean.trigger);
    await click(".ui-panel .ui-group__head button");
    assert.equal(element.querySelector(".ui-panel .ui-secondary")?.textContent,messages.SignalV2.finishedStudies.directional);
    assert.match(element.querySelector(".ui-panel .ui-chip-row")!.textContent!,/La marca puede moverlo/);
    assert.ok(element.querySelector(".ui-panel button[data-help]"));
    assert.match(element.querySelector(".ui-panel .ui-quote")!.textContent!, /A & B/u);
    assert.equal(element.querySelector(".ui-panel .ui-quote a")!.getAttribute("href"), "https://example.invalid/post");
    await click(".ui-panel header button");
    assert.equal(element.querySelector(".ui-panel"), null);
  } finally {
    await act(async () => root.unmount());
    element.remove();
  }
});

test("two periods remain visible and a published edition wins only within its period", async () => {
  const { groupStudyVersions } = await import("../../components/signal-v2/SignalFinishedStudies");
  const march = { start_at: "2026-03-01T00:00:00Z", end_at: "2026-04-01T00:00:00Z" };
  const a = { id: "a", name: "Study", status: "completed", completed_at: null, period: march };
  const b = { ...a, id: "b", period: { ...march, start_at: "2026-03-15T00:00:00Z" } };
  const c = { ...a, id: "c", name: "STUDY", edition: "published" as const };
  const { current, previous } = groupStudyVersions([a,b,c], "en-US");
  assert.deepEqual(current.map(row => row.id), ["c","b"]);
  assert.deepEqual(previous.map(row => row.id), ["a"]);
});

test("both study entry points pass the authorized workspace time zone to the reader", async () => {
  for (const route of ["(app-workspace)/brands/[slug]/studies", "(app-brand)/brands/[slug]/studies/[id]"]) {
    const code = await readFile(new URL("../../app/" + route + "/page.tsx", import.meta.url), "utf8");
    assert.match(code, /<SignalFinishedStudies[^>]+timezone=\{brand\.workspace\.timezone\}/);
  }
});

for (const locale of ["es-MX", "en-US"] as const) test(locale+" published study GET and hydration disclose findings without internal counts",async t=>{
  const { Window } = await import("happy-dom");
  const { renderToString } = await import("react-dom/server");
  const { hydrateRoot } = await import("react-dom/client");
  const browser = new Window();
  Object.assign(globalThis, {window:browser,self:browser,document:browser.document,navigator:browser.navigator,
    HTMLElement:browser.HTMLElement,Element:browser.Element,Node:browser.Node,IS_REACT_ACT_ENVIRONMENT:true});
  const {readerMessages} = await import("../../i18n/reader-messages");
  const messages=readerMessages(JSON.parse(await readFile(new URL(`../../../messages/${locale}.json`, import.meta.url), "utf8")),locale);
  const studyId="10000000-0000-4000-8000-000000000001";
  const privateStats={analyzed_mentions:1710,processed_mentions:1637,sample_size:1462,coverage:0.714};
  const row={id:studyId,name:"Example",status:"completed",completed_at:null,cut:privateStats,
    output:{...privateStats,motives:[{...privateStats,motive_key:"one",mentions:1234,mentions_with_trigger_signal:1095,
      mentions_with_barrier_signal:139,layer:"personal",permission:"movable",
      wording:{en:{name:"Access",definition:"Options"},es:{name:"Acceso",definition:"Opciones"}}}]}};
  const ts=await import("typescript");
  const dependencies:Record<string,unknown>={
    "@noisia/db/study-revisions":{publishedStudyRows:async()=>[row]},
    "@/lib/data-os/client-reader":await import("./client-reader"),
    "@/lib/data-os/study-visibility":await import("./study-visibility"),
    "@noisia/db":{readSignalStudiesV1:async()=>({studies:[row]})},
    "@/lib/data-os/signal-listening-api":{isSignalListeningEnabled:()=>true,readsWholeListeningSetup:()=>false},
    "@/lib/data-os/signal-study-api":await import("./signal-study-api"),
    "@/lib/db":{},
    "../../topics/_lib":{loadSignalWorkspaceContextForTopics:async()=>({session:{appUser:{}},workspace:{subject:{type:"brand"}}}),
      topicResponse:Response.json.bind(Response)}
  };
  const file=new URL("../../app/api/data-os/signal/[workspaceId]/studies/[studyId]/route.ts",import.meta.url);
  const route={} as {GET:(request:Request,context:object)=>Promise<Response>};
  const code=ts.transpileModule(await readFile(file,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}});
  new Function("require","exports",code.outputText)((id:string)=>dependencies[id],route);
  const response=await route.GET(new Request("https://studio.invalid/studies/"+studyId),{params:Promise.resolve({workspaceId:"workspace",studyId})});
  assert.equal(response.status,200);
  const json=await response.text();
  const privateCounts=/1710|1637|1462|0\.714|1234|1095|sample_size|analyzed_mentions|processed_mentions/;
  assert.doesNotMatch(json,privateCounts);
  t.mock.method(globalThis,"fetch",async()=>new Response(json));
  const tree=<NextIntlClientProvider locale={locale} messages={messages} timeZone="UTC">
    <SignalFinishedStudies workspaceId="workspace" readerId={studyId}/>
  </NextIntlClientProvider>;
  const element=document.createElement("div");
  document.body.appendChild(element);
  element.innerHTML=renderToString(tree);
  assert.doesNotMatch(element.innerHTML,privateCounts);
  let root!:ReturnType<typeof hydrateRoot>;
  const errors:unknown[]=[];
  try {
    await React.act(async()=>{root=hydrateRoot(element,tree,{onRecoverableError:error=>errors.push(error)});});
    assert.deepEqual(errors,[]);
    assert.match(element.textContent!,locale==="es-MX"?/Acceso/:/Access/);
    assert.doesNotMatch(element.textContent!,privateCounts);
  }finally{
    await React.act(async()=>root.unmount());
    element.remove();
    await browser.happyDOM.close();
  }
});
