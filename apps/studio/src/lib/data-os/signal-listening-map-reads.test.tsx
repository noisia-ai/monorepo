import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { Window } from "happy-dom";
import { NextIntlClientProvider } from "next-intl";

const browser = new Window({ url: "https://studio.example.test/brands/synthetic/knowledge/topics" });
Object.assign(globalThis, { window: browser, self: browser, document: browser.document, navigator: browser.navigator,
  HTMLElement: browser.HTMLElement, React, IS_REACT_ACT_ENVIRONMENT: true });
const { SignalListeningMap } = await import("../../components/signal-v2/SignalListeningMap");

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
