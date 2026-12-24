import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { Window } from "happy-dom";
import { NextIntlClientProvider } from "next-intl";
import React, { act } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { SignalListeningMetrics } from "../../components/signal-v2/SignalListeningMetrics";
import { listeningMetricsForReaderV1 } from "./signal-listening-metrics-reader";
import { readerMessages } from "../../i18n/reader-messages";

const question = { key:"use", active:true, text:"Delivery?", options:[{ key:"delivery", definition:"Delivery" }] };
const metrics = {
  question_key:question.key, answered:60, revision:3,
  distribution:[{ option:"delivery", roots:60 }],
  by_topic:[{ topic_key:"orders", option:"delivery", roots:15 }],
  trend:[{ period:"2026-11", option:"delivery", roots:20 }, { period:"2026-12", option:"delivery", roots:40 }]
};
const volume = [
  {period_start:"2026-11-01",value:70}, {period_start:"2026-11-02",value:30}, {period_start:"2026-12-01",value:200}
];

for (const locale of ["en-US","es-MX"] as const) {
  for (const scenario of ["month","topic","missing","team"] as const) {
    test(locale+" hydrated question shares by "+scenario, async () => {
      const browser = new Window({url:"https://studio.invalid/"});
      const globals = Object.getOwnPropertyDescriptors(globalThis);
      const messages = readerMessages(JSON.parse(await readFile(new URL(`../../../messages/${locale}.json`, import.meta.url),"utf8")), locale);
      const props = { workspaceId:"workspace", collected:300, topicTotals:{orders:75},
        monthlyVolume:scenario === "missing" ? volume.slice(1) : volume };
      const tree = <NextIntlClientProvider locale={locale} timeZone="UTC" messages={messages}>
        <SignalListeningMetrics {...props}/>
      </NextIntlClientProvider>;
      const mocks = { window:browser, self:browser, document:browser.document, navigator:browser.navigator, React,
        HTMLElement:browser.HTMLElement, Element:browser.Element, Node:browser.Node, IS_REACT_ACT_ENVIRONMENT:true,
        fetch:async (url:string) => Response.json(url.endsWith("/listening") ? {configuration:{questions:[question]}}
          : listeningMetricsForReaderV1(metrics, scenario === "team")) };
      Object.assign(globalThis, mocks);
      let root:ReturnType<typeof hydrateRoot> | undefined;
      try {
        const element = document.createElement("div");
        document.body.appendChild(element);
        element.innerHTML = renderToString(tree);
        const errors:unknown[] = [];
        await act(async()=>{ root=hydrateRoot(element, tree, {onRecoverableError:e=>errors.push(e)}); });
        assert.deepEqual(errors, []);
        const line = element.querySelector<HTMLElement>('[data-plot="line"]')!;
        const read = async (key:string) => {
          await act(async()=>{ line.dispatchEvent(new browser.KeyboardEvent("keydown",{key,bubbles:true}) as unknown as KeyboardEvent); });
          return line.nextElementSibling?.textContent;
        };
        const topic = element.querySelector('[data-plot="stacked"]')!.nextElementSibling?.textContent;
        if (scenario === "topic") return assert.match(topic!,/20\s?%$/);
        if (scenario === "team") assert.match(topic!,/100\s?%$/);
        const first=await read("ArrowLeft"), second=await read("ArrowRight");
        if (scenario === "missing") {
          assert.match(first!,/ 20$/);
          assert.match(second!,/ 40$/);
        } else {
          const share = scenario === "team" ? /100\s?%$/ : /20\s?%$/;
          assert.match(first!,share);
          assert.match(second!,share);
        }
      } finally {
        if(root) await act(async()=>root!.unmount());
        for (const key of Object.keys(mocks)) {
          const descriptor=Object.getOwnPropertyDescriptor(globals,key)?.value;
          if(descriptor) Object.defineProperty(globalThis,key,descriptor);
          else Reflect.deleteProperty(globalThis,key);
        }
        await browser.happyDOM.close();
      }
    });
  }
}
