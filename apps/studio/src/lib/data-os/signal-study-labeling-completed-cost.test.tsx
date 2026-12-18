import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { operationResponse } from "../api/operation-view";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { Window } from "happy-dom";
import { NextIntlClientProvider } from "next-intl";

const browser = new Window({ url: "https://studio.example.test/brands/synthetic/settings/topics" });
Object.assign(globalThis, { window: browser, self: browser, document: browser.document, navigator: browser.navigator,
  HTMLElement: browser.HTMLElement, React, IS_REACT_ACT_ENVIRONMENT: true });
const { StudyLabelingControls } = await import("../../components/brands/StudyLabelingControls");

const workspaceId = "00000000-0000-4000-8000-000000000003";
const status = (spent_micro_usd: number | null, run_status = "completed") => ({ contract_version: "mass-labeling-product-status-v2", workspace_id: workspaceId, enabled: true,
  can_request_processing: true, provider_available: true, map: { id: "00000000-0000-4000-8000-0000000000m1", root_count: 1200, topic_count: 12 },
  selected_map_id: "00000000-0000-4000-8000-0000000000m1", new_data: null, load_request: null,
  run: { id: "00000000-0000-4000-8000-0000000000a1", status: run_status, smoke_root_limit: null, smoke_metrics: null, counts: {},
    estimated_micro_usd: "18888835", cap_micro_usd: "56666505", error_code: null, paused: false, paused_by: null, spent_micro_usd, remaining_micro_usd: null },
  estimated_micro_usd: 18888835, cap_micro_usd: null });

async function shown(locale: string, spent: number | null, run_status = "completed") {
  const messages = JSON.parse(await readFile(new URL(`../../../messages/${locale}.json`, import.meta.url), "utf8"));
  globalThis.fetch = (async () => Response.json(status(spent, run_status))) as never;
  const element = document.createElement("div");
  document.body.appendChild(element);
  const root = createRoot(element);
  await act(async () => {
    root.render(<NextIntlClientProvider locale={locale} messages={messages} timeZone="UTC">
      <StudyLabelingControls workspaceId={workspaceId} signalHref="/brands/synthetic/listening" /></NextIntlClientProvider>);
  });
  for (let turn = 0; turn < 20 && !/completada|completed|en curso|in progress/iu.test(element.textContent ?? ""); turn += 1)
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 5)); });
  const text = (element.textContent ?? "").replace(/\s+/gu, " ");
  await act(async () => { root.unmount(); });
  element.remove();
  return text;
}

for (const language of ["es-MX","en-US"]) for (const phase of ["completed","running"]) {
  test(language + " hides classification receipts when " + phase, async () => {
    const html = await shown(language, 7_961_007, phase);
    assert.doesNotMatch(html, /USD|\$|18[.,]89|7[.,]96|estimad|estimat/iu);
    assert.match(html,/completada|completed|en curso|in progress/iu);
  });
}

test("a finished classification whose status brings no cost says only that it finished", async () => {
  const es = await shown("es-MX", null);
  assert.match(es, /Clasificación completada\./u);
  assert.doesNotMatch(es, /Costó/u);
});

for (const locale of ["es-MX", "en-US"]) test(locale + " offers classification for new mentions after the operational projection", async t => {
  const messages = JSON.parse(await readFile(new URL(`../../../messages/${locale}.json`, import.meta.url), "utf8"));
  const old = status(null);
  const classification = { carried: 1183, interests_carried: 2366, pending: 17 };
  const payload = { ...old, run: null, estimate_available: true,
    map: { ...old.map, id: "next", extends_map_id: old.map.id, extension: { classification } } };
  const original = globalThis.fetch;
  globalThis.fetch = async () => operationResponse(payload);
  const element = document.createElement("div");
  document.body.appendChild(element);
  const root = createRoot(element);
  t.after(async () => { globalThis.fetch = original; await act(async () => root.unmount()); element.remove(); });
  await act(async () => {
    root.render(<NextIntlClientProvider locale={locale} messages={messages} timeZone="UTC">
      <StudyLabelingControls workspaceId={workspaceId} signalHref="/brands/synthetic/listening" /></NextIntlClientProvider>);
  });
  for (let i = 0; i < 20 && !element.textContent?.includes("17"); i++)
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 5)); });
  assert.match(element.textContent ?? "", locale === "es-MX" ? /17 elementos por clasificar/u : /17 items left to classify/u);
  const button = Array.from(element.querySelectorAll("button")).find(el => el.textContent === messages.StudyLabeling.load.classify);
  assert.ok(button && !button.disabled);
  const counts = { pending: 17, selected: 4, carried: 1183, interests_carried: 2366 };
  const view = await operationResponse({ ...payload, run: { counts: { ...counts, tokens: 1, price: 2 } } }).json();
  assert.deepEqual(view.run.counts, counts);
  assert.deepEqual(view.map.extension.classification, classification);
});
