import assert from "node:assert/strict";
import test from "node:test";
import React, {act} from "react";
import {createRoot} from "react-dom/client";
import {Window} from "happy-dom";
import {NextIntlClientProvider} from "next-intl";
import messages from "../../../messages/en-US.json";
import {MfpFacetWorkspace} from "../../components/brands/MfpFacetWorkspace";

const browser = new Window({url:"https://studio.example.test/brands/demo/sources/processing"});
Object.assign(globalThis, {React, window:browser, document:browser.document, navigator:browser.navigator,
  self:browser, Element:browser.Element, HTMLElement:browser.HTMLElement, Node:browser.Node,
  location:browser.location, IntersectionObserver:browser.IntersectionObserver, MutationObserver:browser.MutationObserver,
  getComputedStyle:browser.getComputedStyle.bind(browser), requestAnimationFrame:browser.requestAnimationFrame.bind(browser),
  cancelAnimationFrame:browser.cancelAnimationFrame.bind(browser), IS_REACT_ACT_ENVIRONMENT:true});

async function inspect(check:(body:HTMLElement)=>void|Promise<void>) {
  const saved = globalThis.fetch;
  const body = document.createElement("div");
  document.body.appendChild(body);
  const root = createRoot(body);
  globalThis.fetch = async input => {
    const request = String(input);
    if(request.includes("view=mentions")) return Response.json({
      contract_version:"mention-facets-browser-v1", entities:[], items:[], labeler_status:"approved",
      distributions:[{dimension:"relevance",value:"abstained",count:12}]});
    if(request.includes("view=labeling")) return Response.json({
      contract_version:"mention-facets-status-v1",counts:[],latest:null});
    return Response.json({}, {status:503});
  };
  try {
    await act(async()=>root.render(<NextIntlClientProvider locale="en-US" timeZone="UTC" messages={messages}>
      <MfpFacetWorkspace workspaceId="demo" dataHref="#import" signalHref="#listening"/>
    </NextIntlClientProvider>));
    await act(async()=>{await new Promise(resolve=>setTimeout(resolve,40));});
    await check(body);
  } finally {
    await act(async()=>root.unmount());
    globalThis.fetch = saved;
    body.remove();
  }
}

test("preparation still names its status when the first read fails",()=>inspect(body=>{
  const step = body.querySelector('[data-processing-stage="prepare"]');
  assert.ok(step);
  assert.ok(step.querySelector('[role="alert"]'));
  assert.ok(step.textContent?.includes("Unavailable"), step.textContent ?? "");
}));

test("each journey link starts beside its number",()=>inspect(body=>{
  const links = [...body.querySelectorAll(".mfp-journey a")];
  assert.equal(links.length,4);
  for(const link of links) assert.ok(link.classList.contains("tw:justify-self-start"));
}));

test("pressing a selected distribution chip clears the filter",()=>inspect(async body=>{
  const chip = () => body.querySelector<HTMLButtonElement>("button[aria-pressed]");
  for(const expected of ["true","false"]) {
    assert.ok(chip());
    await act(async()=>{chip()!.click();});
    await act(async()=>{await new Promise(resolve=>setTimeout(resolve,40));});
    assert.equal(chip()?.getAttribute("aria-pressed"),expected);
  }
}));

test("Processing uses its menu heading and the journey ends in Listening in both languages", async () => {
  const {readFile} = await import("node:fs/promises");
  const page = await readFile(new URL("../../app/(app-brand)/brands/[slug]/sources/processing/page.tsx", import.meta.url),"utf8");
  assert.ok(page.includes('getTranslations("App.nav.brand")') && page.includes('title={t("sources-mentions")}'));
  const spanish = JSON.parse(await readFile(new URL("../../../messages/es-MX.json",import.meta.url),"utf8"));
  for (const locale of [messages,spanish]) assert.equal(locale.Mfp.journey.signal,locale.App.nav.groups.listening);
});
