import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { Window } from "happy-dom";
import { NextIntlClientProvider } from "next-intl";

const browser = new Window({ width: 1440, url: "https://studio.example.test/brands/synthetic/listening/topics" });
Object.assign(globalThis, { window: browser, self: browser, document: browser.document, navigator: browser.navigator,
  Element: browser.Element, Node: browser.Node, MutationObserver: browser.MutationObserver, ShadowRoot: browser.ShadowRoot,
  HTMLButtonElement: browser.HTMLButtonElement, ResizeObserver: browser.ResizeObserver,
  getComputedStyle: browser.getComputedStyle.bind(browser), requestAnimationFrame: browser.requestAnimationFrame.bind(browser),
  cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser), HTMLElement: browser.HTMLElement, React, IS_REACT_ACT_ENVIRONMENT: true });
const { SignalListeningMap } = await import("../../components/signal-v2/SignalListeningMap");

test("who may edit the map leaves one topic out, or brings it back, from its panel; who may not has no such button", async () => {
  const messages = JSON.parse(await readFile(new URL("../../../messages/es-MX.json", import.meta.url), "utf8"));
  const topic = (key: string, out: { by: "loop" | "person"; reason: string | null } | null) => ({ topic_key: key, name: { es: `Tópico ${key}`, en: `Topic ${key}` },
    definition: { es: "Definición", en: "Definition" }, merged_from: [], out_of_subject: out, under_floor: null, domain: "category", mentions: 12, probable_mentions: 0 });
  const sent: Array<Record<string, unknown>> = [];
  let canEdit = true;
  globalThis.fetch = (async (url: string, init?: { method?: string; body?: string }) => {
    if (url.includes("detail=")) return Response.json({ total: 12, shareOfMap: 0.25, daily: [], platforms: [] });
    if (url.includes("/listening/map/mentions?")) return Response.json({ mentions: [{
      root_id: "root-one", text: "A &amp; B", platform: "Web", published_at: "2026-12-01", url: "https://example.invalid/post"
    }], total: 1 });
    if (url.includes("/listening/map/edits")) { sent.push(JSON.parse(init?.body ?? "{}") as Record<string, unknown>); return Response.json({ ok: true }); }
    return Response.json({ cycle_id: "00000000-0000-4000-8000-0000000000c1", can_edit: canEdit,
      themes: [{ theme_key: "theme-a", name: { es: "Tema A", en: "Theme A" }, topics: [topic("inside", null), topic("outside", { by: "person", reason: "Motivo privado" })] }] });
  }) as never;
  const element = document.createElement("div");
  document.body.appendChild(element);
  const root = createRoot(element);
  const show = (refreshKey: string) => act(async () => {
    root.render(<NextIntlClientProvider locale="es-MX" messages={messages} timeZone="UTC">
      <SignalListeningMap workspaceId="00000000-0000-4000-8000-000000000002" segment="conversation" refreshKey={refreshKey} />
    </NextIntlClientProvider>);
    await new Promise((resolve) => setTimeout(resolve, 10));
  });
  await show("first");
  const click = async (selector: string, label?: string) => {
    const button = [...element.querySelectorAll<HTMLElement>(selector)].find(el => !label || el.textContent === label);
    assert.ok(button, selector + " " + label);
    await act(async () => { button.click(); await new Promise(resolve => setTimeout(resolve, 10)); });
  };
  const first = ".ui-group:first-child .ui-list button";
  const second = ".ui-group:last-child .ui-list button";
  const foot = ".ui-panel footer button";
  const close = ".ui-panel header button";
  assert.equal(element.querySelectorAll("thead,dialog,.ui-field,.ui-group__menu").length, 0);
  assert.equal(element.querySelectorAll(".ui-list button[aria-expanded=false]").length, 1);
  assert.match(element.querySelector(".ui-page")!.textContent!, /1 grupo · 1 tópico/u);
  assert.match(element.querySelector(".ui-group:last-child")!.textContent!, /Dejados fuera · 1/u);
  assert.equal(element.querySelectorAll(".ui-group__head .ui-icon-button[aria-expanded=false]").length, 2);
  await click(first);
  assert.equal(element.querySelector(first)?.getAttribute("aria-expanded"), "true");
  assert.ok(element.querySelector(".ui-index__body > .ui-panel"));
  assert.equal(element.querySelectorAll("td[colspan], .ui-field").length, 0);
  assert.equal(element.querySelectorAll(".ui-metric").length, 3);
  assert.match(element.querySelector("a.ui-button")!.getAttribute("href")!, /listening\/mentions.*segment=conversation.*mapTopic=inside/u);
  assert.doesNotMatch(element.innerHTML, /probable|Relación/u);
  assert.match(element.querySelector(".ui-panel .ui-quote")!.textContent!, /A & B/u);
  assert.equal(element.querySelectorAll(".ui-quote__actions button").length, 2);
  await click(".ui-quote__actions button", "Mover");
  assert.ok(element.querySelector(".ui-quote .ui-choice"));
  await click(".ui-quote button", "Cancelar");
  await click(foot, "Fusionar con otro…");
  assert.ok(element.querySelector("footer .ui-choice"));
  await click(foot, "Cancelar");
  await click(foot, "Dejar fuera");
  assert.ok(element.querySelector(".ui-panel footer .ui-field input[maxlength='400']"));
  assert.equal(sent.length, 0);
  await click(foot, "Confirmar");
  assert.equal(sent.length, 1);
  assert.equal(sent[0]!.operation, "set_topic_scope");
  assert.equal(sent[0]!.topic_key, "inside");
  assert.equal(sent[0]!.outside, true);
  assert.equal(sent[0]!.reason, undefined);
  await click(close);
  await click(".ui-group:last-child .ui-icon-button");
  await click(second);
  assert.match(element.querySelector(".ui-panel")!.textContent!, /Motivo privado/u);
  assert.equal(element.querySelectorAll(foot).length, 1);
  await click(foot, "Regresar");
  assert.equal(sent.length, 2);
  assert.equal(sent[1]!.topic_key, "outside");
  assert.equal(sent[1]!.outside, false);
  await click(close);
  assert.doesNotMatch(element.querySelector(".ui-group__head")!.textContent!, /Más/u);
  await click(".ui-group__head .ui-button");
  await click(foot, "Dejar fuera el grupo");
  assert.ok(element.querySelector(".ui-panel footer input"));
  await click(foot, "Cancelar");
  await click(close);
  assert.equal(sent.length, 2);
  canEdit = false;
  await show("second");
  assert.equal(element.querySelectorAll(".ui-group__menu, .ui-field").length, 0);
  assert.equal(element.querySelectorAll(".ui-index__list .ui-list button[aria-expanded=false]").length, 2);
  assert.equal(element.querySelectorAll(".ui-group__head").length, 3);
  await click(second);
  assert.equal(element.querySelector(second)?.getAttribute("aria-expanded"), "true");
  assert.match(element.textContent ?? "", /Definición/u);
  assert.doesNotMatch(element.textContent ?? "", /Motivo privado/u);
  assert.equal(element.querySelectorAll(".ui-field, .ui-panel footer, .ui-quote__actions").length, 0);
  assert.equal(sent.length, 2);
  await act(async () => root.unmount());
  element.remove();
});

test("a page read again with another country reads the map once; a refresh alone reads it once more", async () => {
  const messages = JSON.parse(await readFile(new URL("../../../messages/es-MX.json", import.meta.url), "utf8"));
  const reads: string[] = [];
  globalThis.fetch = (async (url: string) => {
    if (url.includes("/listening/map")) reads.push(url.split("/listening/map")[1] ?? "");
    // No map yet for this brand: the component shows nothing, and that is enough to count what it asks for.
    return Response.json({ cycle_id: null, can_edit: false, themes: [] });
  }) as never;
  const element = document.createElement("div");
  document.body.appendChild(element);
  const root = createRoot(element);
  const show = (filters: { countries?: string[]; category_focus?: string[] }, refreshKey: string) => act(async () => {
    root.render(<NextIntlClientProvider locale="es-MX" messages={messages} timeZone="UTC">
      <SignalListeningMap workspaceId="00000000-0000-4000-8000-000000000001" segment="conversation" filters={filters} refreshKey={refreshKey} />
    </NextIntlClientProvider>);
    await new Promise((resolve) => setTimeout(resolve, 10));
  });
  const everything = { category_focus: ["about", "undetermined"] };
  await show(everything, "first");
  assert.equal(reads.length, 1);
  // The page comes back for Mexico: its filters and the value that marks the refresh change in the same render.
  await show({ ...everything, countries: ["MX"] }, "second");
  assert.equal(reads.length, 2, `the map was read ${reads.length - 1} times for one choice`);
  assert.match(reads[1]!, /country=MX/u);
  // The same page refreshed, with nothing else changed, reads the map again: a correction by someone else shows up.
  await show({ ...everything, countries: ["MX"] }, "third");
  assert.equal(reads.length, 3);
  // Rendered again with nothing changed, it asks for nothing.
  await show({ ...everything, countries: ["MX"] }, "third");
  assert.equal(reads.length, 3);
  await act(async () => root.unmount());
  element.remove();
});

test("no control of the map, and no box of a brief, is left the way the browser paints it", async () => {
  const signal = await readFile(new URL("../../app/signal-v2/signal-v2.css", import.meta.url), "utf8");
  assert.doesNotMatch(signal, /signal-v2-listening__(edit|toggle|row-scope|topic|previous)\b/u);
  const shell = await readFile(new URL("../../app/workspace-shell.css", import.meta.url), "utf8");
  assert.doesNotMatch(shell, /\.brief-option\b/u);
  const { BriefEditor } = await import("../../components/engagements/BriefEditor");
  const { BRIEF_TEMPLATES } = await import("../engagements/brief-templates");
  const { AppRouterContext } = await import("next/dist/shared/lib/app-router-context.shared-runtime");
  const messages = JSON.parse(await readFile(new URL("../../../messages/es-MX.json", import.meta.url), "utf8"));
  const element = document.createElement("div");
  document.body.appendChild(element);
  const root = createRoot(element);
  try {
    const template=BRIEF_TEMPLATES[0]!;
    for (const [role,kind] of [["checkbox","multi"],["radio","single"],["textarea","text"]] as const) {
      const section=template.sections.find(group=>group.fields.some(field=>
        field.kind===kind && (field.kind!=="text" || (field.lines??2)>1)));
      assert.ok(section);
      await act(async()=>root.render(<AppRouterContext.Provider value={{} as never}>
        <NextIntlClientProvider locale="es-MX" messages={messages} timeZone="UTC">
          <BriefEditor key={role} template={template} answers={{}} fieldSources={{}} revision={1} approvedRevision={null}
            brandId="brand" engagementId="study" status="draft" title="Prueba"/>
        </NextIntlClientProvider></AppRouterContext.Provider>));
      assert.equal(element.querySelectorAll("input,textarea").length,0);
      const pencil=Array.from(element.querySelectorAll("button")).find(button=>
        button.getAttribute("aria-label")==="Editar · "+messages.Briefs.sections[section.key].title);
      assert.ok(pencil);
      await act(async()=>pencil.click());
      if(role==="textarea"){assert.ok(element.querySelector(".ui-field textarea"));continue;}
      const option = element.querySelector(`[role="${role}"]`);
      assert.ok(option, role);
      // Base UI forwards a pointer click to its native form control in a browser.
      const input = element.querySelector(`input[type="${role}"]`);
      assert.ok(input);
      await act(async () => { input.dispatchEvent(new browser.MouseEvent("click", {bubbles:true,cancelable:true}) as unknown as Event); });
      assert.equal(option.getAttribute("aria-checked"), "true", role);
    }
  } finally {
    await act(async () => root.unmount());
    element.remove();
  }
});

test("civil days include gaps, 90 days remain daily and one observation never draws a line", async () => {
  const { mapSeries } = await import("../../components/signal-v2/SignalMapDetail");
  const daily = [{ date: "2026-01-01", value: 4 }, { date: "2026-01-09", value: 3 }];
  const days = mapSeries(daily, null, "2026-03-31", "en-US");
  assert.equal(days.weekly, false);
  assert.equal(days.points.length, 90);
  assert.equal(days.points[1]!.value, 0);
  const weeks = mapSeries(daily, null, "2026-04-01", "es-MX");
  assert.ok(weeks.weekly);
  assert.deepEqual(weeks.points.slice(0, 2).map(row => row.value), [4, 3]);
  assert.deepEqual(mapSeries(daily.slice(0, 1), null, null, "en-US").points, []);
});

for(const locale of ["es-MX","en-US"]) test(locale+" map detail does not publish a share of assigned roots",async t=>{
  const ts=await import("typescript");
  const file=new URL("../../app/api/data-os/signal/[workspaceId]/listening/map/route.ts",import.meta.url);
  const stats={total:615,shareOfMap:615/1710,daily:[],platforms:[]};
  let team=false;
  const deps:Record<string,unknown>={
    "@/lib/data-os/client-reader":await import("./client-reader"),
    "@noisia/db/signal-listening-display":{readSignalTopicDetailStatsV1:async()=>stats},
    "@/lib/data-os/signal-listening-api":{isSignalListeningEnabled:()=>true,signalListeningAttributesV1:()=>({})},
    "@/lib/data-os/signal-consumer-signal-reader":{readsConsumerSignalV1:()=>team},
    "@/lib/db":{},
    "../../topics/_lib":{loadSignalWorkspaceContextForTopics:async()=>({session:{appUser:{id:"actor"}}}),
      topicResponse:Response.json.bind(Response)}
  };
  const handler={} as {GET:(request:Request,context:object)=>Promise<Response>};
  const code=ts.transpileModule(await readFile(file,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}});
  new Function("require","exports",code.outputText)((id:string)=>deps[id],handler);
  const url="https://studio.invalid/map?detail=t"+"a".repeat(32);
  const get=()=>handler.GET(new Request(url),{params:Promise.resolve({workspaceId:"workspace"})});
  const response=await get();
  const json=await response.text();
  assert.equal(JSON.parse(json).total,615);
  assert.equal(JSON.parse(json).shareOfMap,null);
  team=true;
  assert.deepEqual(await (await get()).json(),stats);
  t.mock.method(globalThis,"fetch",async()=>new Response(json));
  const {SignalMapDetail}=await import("../../components/signal-v2/SignalMapDetail");
  const messages=JSON.parse(await readFile(new URL(`../../../messages/${locale}.json`,import.meta.url),"utf8"));
  const rootElement=document.createElement("div");
  const root=createRoot(rootElement);
  try{
    await act(async()=>root.render(<NextIntlClientProvider locale={locale} timeZone="UTC" messages={messages}>
      <SignalMapDetail url={url} start={null} end={null}/>
    </NextIntlClientProvider>));
    assert.match(rootElement.textContent!,/615/);
    assert.doesNotMatch(rootElement.textContent!,/36%|Share of the map|Parte del mapa/);
  }finally{await act(async()=>root.unmount());}
});
