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

test("who may edit the map leaves one topic out, or brings it back, from its row; who may not has no such button", async () => {
  const messages = JSON.parse(await readFile(new URL("../../../messages/es-MX.json", import.meta.url), "utf8"));
  const topic = (key: string, out: { by: "loop" | "person"; reason: string | null } | null) => ({ topic_key: key, name: { es: `Tópico ${key}`, en: `Topic ${key}` },
    definition: { es: "Definición", en: "Definition" }, merged_from: [], out_of_subject: out, under_floor: null, domain: "category", mentions: 12, probable_mentions: 0 });
  const sent: Array<Record<string, unknown>> = [];
  let canEdit = true;
  globalThis.fetch = (async (url: string, init?: { method?: string; body?: string }) => {
    if (url.includes("/listening/map/edits")) { sent.push(JSON.parse(init?.body ?? "{}") as Record<string, unknown>); return Response.json({ ok: true }); }
    return Response.json({ cycle_id: "00000000-0000-4000-8000-0000000000c1", can_edit: canEdit,
      themes: [{ theme_key: "theme-a", name: { es: "Tema A", en: "Theme A" }, topics: [topic("inside", null), topic("outside", { by: "person", reason: null })] }] });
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
  const buttons = () => [...element.querySelectorAll("button.signal-v2-listening__row-scope")] as unknown as Array<{ textContent: string | null; click(): void }>;
  // One button a row, in sight without opening the topic, and it says what it will do to that row.
  assert.deepEqual(buttons().map(button => button.textContent), ["Dejar fuera", "Regresar al tema"]);
  assert.equal(element.querySelectorAll("thead th").length, 4);
  await act(async () => { buttons()[0]!.click(); await new Promise((resolve) => setTimeout(resolve, 10)); });
  assert.equal(sent.length, 1);
  assert.equal(sent[0]!.operation, "set_topic_scope");
  assert.equal(sent[0]!.topic_key, "inside");
  assert.equal(sent[0]!.outside, true);
  await act(async () => { buttons()[1]!.click(); await new Promise((resolve) => setTimeout(resolve, 10)); });
  assert.equal(sent.length, 2);
  assert.equal(sent[1]!.topic_key, "outside");
  assert.equal(sent[1]!.outside, false);
  // A reader who may not edit sees the map with its three columns and no button.
  canEdit = false;
  await show("second");
  assert.equal(buttons().length, 0);
  assert.equal(element.querySelectorAll("thead th").length, 3);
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
  const declarations = (css: string, selector: string) => {
    const at = css.indexOf(selector);
    assert.ok(at >= 0, selector);
    return css.slice(css.indexOf("{", at) + 1, css.indexOf("}", at)).trim();
  };
  // The button of a whole theme sits in the caption, outside the editing block: one rule gives both the same look.
  assert.match(signal, /^\.signal-v2-listening__edit button, \.signal-v2-listening caption button \{/mu);
  assert.match(signal, /^\.signal-v2-listening__edit button:disabled, \.signal-v2-listening caption button:disabled \{/mu);
  // The field of the reason takes the border and the radius of the list the head of the map already has.
  const field = declarations(signal, "div.signal-v2-listening__edit input {");
  const list = declarations(signal, ".signal-v2-listening__head select {");
  for (const value of ["padding: 6px 8px", "border: 1px solid #c9cccf", "border-radius: 8px", "background: #fff", "font-size: 13px"]) {
    assert.ok(list.includes(value), value);
    assert.ok(field.includes(value), value);
  }
  // Only the block above the tables stacks its label: the one inside an opened topic keeps its list on the line.
  assert.match(signal, /^div\.signal-v2-listening__edit label \{ display: grid;/mu);
  assert.doesNotMatch(signal, /^\.signal-v2-listening__edit label \{/mu);
  assert.match(declarations(signal, ".signal-v2-listening__toggle input {"), /accent-color: #303030/u);
  // The boxes and choices of a brief are marked in the colour the admin screens use.
  const shell = await readFile(new URL("../../app/workspace-shell.css", import.meta.url), "utf8");
  assert.match(declarations(shell, ".brief-option input {"), /accent-color: #202020;/u);
});
