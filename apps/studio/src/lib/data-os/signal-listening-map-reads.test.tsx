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

test("who may edit the map leaves one topic out, or brings it back, from its panel; who may not has no such button", async () => {
  const messages = JSON.parse(await readFile(new URL("../../../messages/es-MX.json", import.meta.url), "utf8"));
  const topic = (key: string, out: { by: "loop" | "person"; reason: string | null } | null) => ({ topic_key: key, name: { es: `Tópico ${key}`, en: `Topic ${key}` },
    definition: { es: "Definición", en: "Definition" }, merged_from: [], out_of_subject: out, under_floor: null, domain: "category", mentions: 12, probable_mentions: 0 });
  const sent: Array<Record<string, unknown>> = [];
  let canEdit = true;
  globalThis.fetch = (async (url: string, init?: { method?: string; body?: string }) => {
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
  const first = "tr.ui-table__row:first-child th button";
  const second = "tr.ui-table__row:last-child th button";
  const foot = "dialog footer button";
  const close = "dialog .ui-icon-button";
  assert.equal(element.querySelectorAll("thead th").length, 3);
  assert.equal(element.querySelectorAll(".ui-table__row button[aria-expanded=false]").length, 2);
  assert.equal(element.querySelectorAll("dialog, .ui-field, .ui-table td button").length, 0);
  assert.match(element.querySelector(".ui-group__head")!.textContent!, /2 tópicos · 24 menciones/u);
  assert.deepEqual([...element.querySelectorAll(".ui-table .ui-tag")].map(tag => tag.textContent), ["Fuera del tema", "Persona"]);
  await click(first);
  assert.equal(element.querySelector(first)?.getAttribute("aria-expanded"), "true");
  assert.ok(element.querySelector(".ui-index__body > dialog[open]"));
  assert.equal(element.querySelectorAll("td[colspan], .ui-field").length, 0);
  assert.match(element.querySelector("dialog .ui-quote")!.textContent!, /A & B/u);
  assert.equal(element.querySelectorAll(".ui-quote__actions button").length, 2);
  await click(".ui-quote__actions button", "Mover");
  assert.ok(element.querySelector(".ui-quote .ui-choice"));
  await click(".ui-quote button", "Cancelar");
  await click(foot, "Fusionar con otro…");
  assert.ok(element.querySelector("footer .ui-choice"));
  await click(foot, "Cancelar");
  await click(foot, "Dejar fuera del tema");
  assert.ok(element.querySelector("dialog footer .ui-field input[maxlength='400']"));
  assert.equal(sent.length, 0);
  await click(foot, "Confirmar");
  assert.equal(sent.length, 1);
  assert.equal(sent[0]!.operation, "set_topic_scope");
  assert.equal(sent[0]!.topic_key, "inside");
  assert.equal(sent[0]!.outside, true);
  assert.equal(sent[0]!.reason, undefined);
  await click(close);
  await click(second);
  assert.match(element.querySelector("dialog")!.textContent!, /Motivo privado/u);
  assert.equal(element.querySelectorAll(foot).length, 1);
  await click(foot, "Regresar al tema");
  assert.equal(sent.length, 2);
  assert.equal(sent[1]!.topic_key, "outside");
  assert.equal(sent[1]!.outside, false);
  await click(close);
  assert.doesNotMatch(element.querySelector(".ui-group__head")!.textContent!, /Más/u);
  await click(".ui-group__menu button", "Dejar todo el tema fuera");
  assert.ok(element.querySelector(".ui-group__menu input"));
  await click(".ui-group__menu button", "Cancelar");
  assert.equal(sent.length, 2);
  canEdit = false;
  await show("second");
  assert.equal(element.querySelectorAll(".ui-group__menu, .ui-field").length, 0);
  assert.equal(element.querySelectorAll(".ui-table__row th button[aria-expanded=false]").length, 2);
  assert.equal(element.querySelectorAll("thead th").length, 3);
  await click(second);
  assert.equal(element.querySelector(second)?.getAttribute("aria-expanded"), "true");
  assert.match(element.textContent ?? "", /Definición/u);
  assert.doesNotMatch(element.textContent ?? "", /Motivo privado/u);
  assert.equal(element.querySelectorAll(".ui-field, dialog footer, .ui-quote__actions").length, 0);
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
  const declarations = (css: string, selector: string) => {
    const at = css.indexOf(selector);
    assert.ok(at >= 0, selector);
    return css.slice(css.indexOf("{", at) + 1, css.indexOf("}", at)).trim();
  };
  // The controls mounted above inherit the shared UI. Retired selectors must stay gone.
  assert.doesNotMatch(signal, /signal-v2-listening__(edit|toggle|row-scope|topic|previous)\b/u);
  // The boxes and choices of a brief are marked in the colour the admin screens use.
  const shell = await readFile(new URL("../../app/workspace-shell.css", import.meta.url), "utf8");
  assert.match(declarations(shell, ".brief-option input {"), /accent-color: #202020;/u);
});
