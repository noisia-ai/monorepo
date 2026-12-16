import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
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

test("a finished classification says what it cost when the status brings it, beside what it was estimated at", async () => {
  const es = await shown("es-MX", 7_961_007);
  // The estimate kept when the run was queued is said in the past: beside the real cost, "estimated cost" read as a
  // second amount still to be spent.
  assert.match(es, /Se estimó en USD\s?18\.89/u);
  assert.doesNotMatch(es, /Costo estimado de clasificación/u);
  assert.match(es, /Clasificación completada\. Costó USD\s?7\.96\./u);
  const en = await shown("en-US", 7_961_007);
  assert.match(en, /It was estimated at \$18\.89/u);
  assert.doesNotMatch(en, /Estimated classification cost/u);
  assert.match(en, /It cost \$7\.96\./u);
});

test("a classification that has not finished still says its estimated cost", async () => {
  const es = await shown("es-MX", null, "running");
  assert.match(es, /Costo estimado de clasificación USD\s?18\.89/u);
  assert.doesNotMatch(es, /Se estimó en/u);
  assert.match(await shown("en-US", null, "running"), /Estimated classification cost \$18\.89/u);
});

test("a finished classification whose status brings no cost says only that it finished", async () => {
  const es = await shown("es-MX", null);
  assert.match(es, /Clasificación completada\./u);
  assert.doesNotMatch(es, /Costó/u);
});
