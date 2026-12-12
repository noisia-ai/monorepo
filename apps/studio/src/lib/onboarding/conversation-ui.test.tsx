import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import test from "node:test";
import React, { act, createElement } from "react";
import { Window } from "happy-dom";
import { NextIntlClientProvider } from "next-intl";
import type { BrandOnboardingConversationV1, BrandOnboardingEventV1 } from "@noisia/db";

const browser = new Window({ url: "https://studio.example.test/new/brand?c=00000000-0000-4000-8000-0000000000c1" });
Object.assign(globalThis, { window: browser, self: browser, document: browser.document, navigator: browser.navigator,
  HTMLElement: browser.HTMLElement, React, IS_REACT_ACT_ENVIRONMENT: true });
// React decides how it listens to typing when its DOM code is first loaded: it is loaded after the page exists, or a
// typed character would never reach a field.
const { createRoot } = await import("react-dom/client");
const require = createRequire(import.meta.url);
const { AppRouterContext } = require("next/dist/shared/lib/app-router-context.shared-runtime");
const pushed: string[] = [];
const router = { back() {}, forward() {}, refresh() {}, push(href: string) { pushed.push(href); }, replace() {}, prefetch() {} };
const { OnboardingConversation } = await import("../../components/onboarding/OnboardingConversation");
const { OnboardingEntry } = await import("../../components/onboarding/OnboardingEntry");

const id = "00000000-0000-4000-8000-0000000000c1", actor = "00000000-0000-4000-8000-0000000000a1", at = "2026-12-12T12:00:00.000Z";
const conversation = (change: Partial<BrandOnboardingConversationV1> = {}): BrandOnboardingConversationV1 => ({ id, opened_by_user_id: actor, brand_id: null, engagement_id: null,
  locale: "en-US", status: "open", sheet: {}, form_drafts: {}, last_seq: 1, created_at: at, updated_at: at, closed_at: null, ...change });
const event = (seq: number, author: BrandOnboardingEventV1["author"], kind: BrandOnboardingEventV1["kind"], payload: Record<string, unknown>): BrandOnboardingEventV1 =>
  ({ seq, author, kind, payload, created_at: at });
const identity = event(1, "system", "form", { form_id: "identity", fields: ["name", "display_name", "organization_name", "organization_id", "slug", "countries", "industry", "industry_sub", "timezone"] });
const context = event(4, "system", "form", { form_id: "context", fields: ["brand_seed_handles", "competitors", "description", "knowledge_notes"] });

async function mount(node: React.ReactElement, locale = "en-US") {
  const messages = JSON.parse(await readFile(new URL(`../../../messages/${locale}.json`, import.meta.url), "utf8"));
  const element = document.createElement("div");
  document.body.appendChild(element);
  const root = createRoot(element);
  await act(async () => { root.render(createElement(AppRouterContext.Provider, { value: router }, createElement(NextIntlClientProvider,
    { locale, messages, timeZone: "UTC" } as React.ComponentProps<typeof NextIntlClientProvider>, node))); });
  return { element, text: () => (element.textContent ?? "").replace(/\s+/gu, " "), async close() { await act(async () => { root.unmount(); }); element.remove(); } };
}
const settle = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
async function type(input: Element | null, value: string) {
  assert.ok(input);
  const proto = input.tagName === "TEXTAREA" ? browser.HTMLTextAreaElement.prototype : browser.HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(input, value);
    input.dispatchEvent(new browser.Event("input", { bubbles: true }) as unknown as Event);
  });
}
async function submit(form: Element | null) {
  assert.ok(form);
  await act(async () => { form.dispatchEvent(new browser.Event("submit", { bubbles: true, cancelable: true }) as unknown as Event); });
  await settle();
}
async function click(element: Element | null | undefined) {
  assert.ok(element);
  await act(async () => { element.dispatchEvent(new browser.MouseEvent("click", { bubbles: true, cancelable: true }) as unknown as Event); });
  await settle();
}
const named = (element: Element, name: string) => element.querySelector(`[name="${name}"]`) as HTMLInputElement | null;
const calls: Array<{ url: string; method: string; body: Record<string, unknown> | null; key: string | null }> = [];
function answers(...responses: Array<() => Response>) {
  calls.length = 0;
  globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
    calls.push({ url: String(url), method: init.method ?? "GET", body: typeof init.body === "string" ? JSON.parse(init.body) : null,
      key: new Headers(init.headers).get("Idempotency-Key") });
    return (responses.shift() ?? (() => Response.json({ data: {} })))();
  }) as never;
}

test("a card keeps what was typed before the page was closed, sends a person's values, and the page goes on from the answer", async () => {
  answers(
    () => Response.json({ error: "onboarding_values_invalid", details: { fields: [{ key: "name", issue: "too_short" }] } }, { status: 422 }),
    () => Response.json({ data: { conversation: conversation({ last_seq: 4, sheet: { name: { value: "Synthetic Fryers", source: "person", seq: 3 }, countries: { value: ["MX"], source: "call", seq: 3, evidence: { quote: "we sell in Mexico" } } } }),
      events: [event(2, "person", "form_sent", { form_id: "identity" }), event(3, "person", "sheet", { source: "person", applied: ["name"], skipped: [] }), context], replayed: false, form_already_sent: false } }));
  const page = await mount(createElement(OnboardingConversation, { classicHref: "/new/brand?classic=1", organizationNames: ["Synthetic Org"],
    initial: { conversation: conversation({ form_drafts: { identity: { name: "S" } } }), events: [identity] } }));
  try {
    assert.match(page.text(), /Let’s set up the brand\./u);
    assert.match(page.text(), /Who the brand is/u);
    assert.ok(page.element.querySelector('a[href="/new/brand?classic=1"]'), "the classic form is still one click away");
    // What was typed before closing the page is back in the card; the sheet says those fields are still in the card.
    const name = named(page.element, "onboarding-name");
    assert.equal(name?.value, "S");
    assert.match(page.text(), /Brand sheet/u);
    assert.match(page.element.querySelector(".onboarding__sheet")!.textContent ?? "", /In the card/u);
    assert.equal(page.element.querySelectorAll(".onboarding__edit").length, 4, "only what no card is asking for can be edited on the sheet");
    // The field of an organization that already exists is not drawn: it is offered inside the organization's name.
    assert.equal(named(page.element, "onboarding-organization_id"), null);

    // A refusal names the field, beside it; nothing else changes.
    await submit(page.element.querySelector("form"));
    assert.deepEqual([calls[0]!.url, calls[0]!.method, calls[0]!.body?.type, calls[0]!.body?.form_id], [`/api/onboarding/conversations/${id}/actions`, "POST", "form", "identity"]);
    assert.ok(calls[0]!.key && calls[0]!.key.length >= 8, "every send names itself");
    assert.match(page.element.querySelector(".new-study-field-error")?.textContent ?? "", /Brand: too short/u);

    // Typed again and sent: the values go as the person wrote them.
    await type(named(page.element, "onboarding-name"), "Synthetic Fryers");
    assert.equal(page.element.querySelector(".new-study-field-error"), null, "correcting a field clears its error");
    await submit(page.element.querySelector("form"));
    const sent = calls.find(call => call.url.endsWith("/actions") && (call.body?.values as { name?: string } | undefined)?.name === "Synthetic Fryers");
    assert.ok(sent, "the corrected name was sent");
    assert.notEqual(sent.key, calls[0]!.key, "a new attempt is a new request");
    // The page goes on from the answer: the first card is sent, the next one is open, and the sheet says who gave each value.
    assert.match(page.text(), /Who the brand is ?1 field on the sheet|Who the brand is ?2 fields on the sheet/u);
    assert.match(page.text(), /What is already known/u);
    assert.ok(named(page.element, "onboarding-description"), "the context card is drawn");
    const sheet = page.element.querySelector(".onboarding__sheet")!;
    assert.match(sheet.textContent ?? "", /Synthetic Fryers ?You/u);
    assert.match(sheet.textContent ?? "", /Mexico \(MX\) ?Call/u);
    // A value read from the call shows its quote with a tap on its source: a finger has no hover.
    assert.equal(sheet.querySelector(".onboarding__proof"), null);
    await click(sheet.querySelector("button.onboarding__source--call"));
    assert.equal(sheet.querySelector(".onboarding__proof")?.textContent, "we sell in Mexico");
    assert.equal(sheet.querySelector("button.onboarding__source--call")?.getAttribute("aria-expanded"), "true");
    assert.equal(sheet.querySelector(".onboarding__source--person")?.tagName, "SPAN", "what a person wrote has no quote to open");
    assert.match(page.element.querySelector("form button[type=submit]")?.textContent ?? "", /Create brand/u);
  } finally { await page.close(); }
});

test("what is typed into a card is kept as it is typed, without sending the card", async () => {
  answers();
  const page = await mount(createElement(OnboardingConversation, { classicHref: "/classic", initial: { conversation: conversation(), events: [identity] } }));
  try {
    await type(named(page.element, "onboarding-name"), "Synthetic");
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 800)); });
    const kept = calls.find(call => call.url.endsWith("/drafts"));
    assert.deepEqual([kept?.method, kept?.body?.form_id, (kept?.body?.values as { name?: string } | undefined)?.name], ["PUT", "identity", "Synthetic"]);
    assert.equal(calls.some(call => call.url.endsWith("/actions")), false);
  } finally { await page.close(); }
});

test("a value on the sheet is corrected with its pencil, before the brand exists", async () => {
  const before = conversation({ last_seq: 3, sheet: { name: { value: "Synthetic Fryers", source: "call", seq: 3 } } });
  answers(() => Response.json({ data: { conversation: { ...before, last_seq: 5, sheet: { name: { value: "Synthetic Fryers MX", source: "person", seq: 5 } } },
    events: [event(5, "person", "sheet", { source: "person", applied: ["name"], skipped: [] })], replayed: false, form_already_sent: false } }));
  const page = await mount(createElement(OnboardingConversation, { classicHref: "/classic",
    initial: { conversation: before, events: [identity, event(2, "person", "form_sent", { form_id: "identity" }), event(3, "agent", "sheet", { source: "call", applied: ["name"], skipped: [] }), context] } }));
  try {
    await click(page.element.querySelector('.onboarding__edit[aria-label="Edit Brand"]'));
    const editor = page.element.querySelector(".onboarding__row--open");
    await type(editor!.querySelector("input"), "Synthetic Fryers MX");
    await click([...editor!.querySelectorAll("button")].find(button => button.textContent === "Save"));
    assert.deepEqual([calls[0]!.body?.type, calls[0]!.body?.values], ["sheet", { name: "Synthetic Fryers MX" }]);
    assert.match(page.element.querySelector(".onboarding__sheet")!.textContent ?? "", /Synthetic Fryers MX ?You/u);
    assert.equal(page.element.querySelector(".onboarding__row--open"), null);
  } finally { await page.close(); }
});

test("once the brand exists the page says so, offers what comes next, and the sheet is no longer edited here", async () => {
  const brand = { brand_id: id, slug: "synthetic-fryers", name: "Synthetic Fryers" };
  const done = conversation({ brand_id: id, last_seq: 7, sheet: { name: { value: "Synthetic Fryers", source: "person", seq: 3 }, competitors: { value: ["One", "Two"], source: "person", seq: 7 } } });
  const log = [identity, event(2, "person", "form_sent", { form_id: "identity" }), context, event(5, "person", "form_sent", { form_id: "context" }),
    event(6, "system", "step", { step_id: "create_brand", tool: "create_brand", state: "completed", brand })];
  answers(() => Response.json({ data: { ...done, status: "completed", closed_at: at } }));
  const page = await mount(createElement(OnboardingConversation, { classicHref: "/classic", initial: { conversation: done, events: log } }));
  try {
    assert.match(page.text(), /Brand created: Synthetic Fryers/u);
    assert.match(page.text(), /The brand is ready/u);
    for (const href of ["/brands/synthetic-fryers/settings/brand-context", "/brands/synthetic-fryers/sources", "/brands/synthetic-fryers/briefs"])
      assert.ok(page.element.querySelector(`.onboarding__card--ready a[href="${href}"]`), href);
    assert.equal(page.element.querySelector("form"), null, "no card is left open");
    assert.equal(page.element.querySelectorAll(".onboarding__edit").length, 0);
    assert.match(page.element.querySelector(".onboarding__sheet")!.textContent ?? "", /The brand exists now\./u);
    assert.match(page.element.querySelector(".onboarding__sheet")!.textContent ?? "", /One, Two ?You/u);
    assert.equal(page.element.querySelector('a[href="/classic"]'), null, "the classic form is not offered for a brand that exists");
    // Closing the conversation keeps it with the brand.
    await click([...page.element.querySelectorAll("button")].find(button => button.textContent === "Close this conversation"));
    assert.deepEqual([calls[0]!.url, calls[0]!.body], [`/api/onboarding/conversations/${id}/close`, { outcome: "completed" }]);
    assert.match(page.text(), /This conversation is closed and kept with the brand\./u);
    assert.equal([...page.element.querySelectorAll("button")].some(button => button.textContent === "Close this conversation"), false);
  } finally { await page.close(); }
});

test("the page is worded in Spanish too, and a step still working says so", async () => {
  const page = await mount(createElement(OnboardingConversation, { classicHref: "/classic", initial: { conversation: conversation({ locale: "es-MX" }),
    events: [identity, event(2, "agent", "step", { step_id: "s1", tool: "read_call", state: "progress", note: "texto extraído" }), event(3, "agent", "message", { text: "Leí la llamada." })] } }), "es-MX");
  try {
    for (const said of ["Vamos a dar de alta la marca.", "Quién es la marca", "Ficha de la marca", "Trabajando", "texto extraído", "Leí la llamada.", "Usar el formulario clásico", "En la tarjeta"])
      assert.ok(page.text().includes(said), said);
    assert.ok(page.element.querySelector(".onboarding__card--working .onboarding__spinner"));
    assert.equal(/Onboarding\.|BrandOs\./u.test(page.text()), false, "no key is shown in place of its wording");
  } finally { await page.close(); }
});

test("the entry opens a conversation only when asked, and lists the ones left open", async () => {
  answers(() => Response.json({ data: { conversation: { id }, events: [] } }, { status: 201 }));
  const page = await mount(createElement(OnboardingEntry, { classicHref: "/new/brand?classic=1", path: "/new/brand", notice: "not_found",
    open: [{ id: "00000000-0000-4000-8000-0000000000c2", name: "Synthetic Fryers", updated_at: at }, { id: "00000000-0000-4000-8000-0000000000c3", name: null, updated_at: at }] }));
  try {
    assert.equal(calls.length, 0, "visiting the page opens nothing");
    assert.match(page.text(), /That conversation is not yours to open/u);
    assert.ok(page.element.querySelector('a[href="/new/brand?c=00000000-0000-4000-8000-0000000000c2"]')?.textContent === "Synthetic Fryers");
    assert.match(page.text(), /Brand without a name yet/u);
    await click([...page.element.querySelectorAll("button")].find(button => /New brand/u.test(button.textContent ?? "")));
    assert.deepEqual([calls[0]!.url, calls[0]!.method, pushed.at(-1)], ["/api/onboarding/conversations", "POST", `/new/brand?c=${id}`]);
  } finally { await page.close(); }
});

test("on a phone the conversation and the sheet are two panels, and the sheet's tab counts what is known", async () => {
  const page = await mount(createElement(OnboardingConversation, { classicHref: "/classic", initial: { conversation: conversation({ last_seq: 3,
    sheet: { name: { value: "Synthetic Fryers", source: "person", seq: 3 }, countries: { value: ["MX"], source: "person", seq: 3 }, industry: { value: null, source: "person", seq: 3 } } }),
    events: [identity, event(2, "person", "form_sent", { form_id: "identity" }), context] } }));
  try {
    const tabs = [...page.element.querySelectorAll('[role="tab"]')];
    assert.deepEqual(tabs.map(tab => [tab.textContent, tab.getAttribute("aria-selected"), tab.getAttribute("aria-controls")]),
      [["Conversation", "true", "onboarding-panel-chat"], ["Brand sheet2", "false", "onboarding-panel-sheet"]]);
    assert.ok(page.element.querySelector(".onboarding.onboarding--chat"), "the conversation is the panel a phone opens on");
    // Both panels stay in the page, so a wide screen shows them together and switching loses nothing typed.
    assert.ok(page.element.querySelector("#onboarding-panel-chat") && page.element.querySelector("#onboarding-panel-sheet"));
    await type(named(page.element, "onboarding-description"), "Typed before looking at the sheet");
    await click(tabs[1]);
    assert.ok(page.element.querySelector(".onboarding.onboarding--sheet"));
    assert.equal(page.element.querySelector('[role="tab"][aria-selected="true"]')?.getAttribute("aria-controls"), "onboarding-panel-sheet");
    await click(tabs[0]);
    assert.equal(named(page.element, "onboarding-description")?.value, "Typed before looking at the sheet");
  } finally { await page.close(); }
});

test("the conversation's styles are written for a phone first, and a wide screen adds to them", async () => {
  const css = await readFile(new URL("../../app/workspace-shell.css", import.meta.url), "utf8");
  const block = css.slice(css.indexOf("/* ── Brand onboarding as a conversation"));
  const wide = block.indexOf("@media (min-width: 980px)");
  assert.ok(wide > 0, "the wide screen is the addition");
  const phone = block.slice(0, wide), desktop = block.slice(wide);
  // No rule narrows a wide layout down: there is no max-width query at all.
  assert.doesNotMatch(block, /@media \(max-width/u);
  // Base: one column, one panel at a time, and the tabs to switch between them.
  assert.match(phone, /\.onboarding \{[^}]*grid-template-columns: minmax\(0, 1fr\);/u);
  assert.match(phone, /\.onboarding--chat > \.onboarding__sheet,\s*\.onboarding--sheet > \.onboarding__chat \{\s*display: none;/u);
  assert.match(phone, /\.onboarding__fields \{[^}]*grid-template-columns: minmax\(0, 1fr\);/u);
  // A finger hits what it aims at, and a field does not make a phone zoom.
  assert.match(phone, /\.onboarding__tabs button \{[^}]*min-height: 44px;/u);
  assert.match(phone, /\.onboarding \.admin-button,[^{]*\{[^}]*min-height: 44px;/u);
  assert.match(phone, /\.onboarding__edit \{[^}]*width: 44px;\s*height: 44px;/u);
  assert.match(phone, /\.onboarding input,\s*\.onboarding textarea,\s*\.onboarding select \{\s*font-size: 16px;/u);
  assert.match(phone, /padding-bottom: env\(safe-area-inset-bottom\);/u);
  // Wide: both panels in view and no tabs.
  assert.match(desktop, /\.onboarding__tabs \{\s*display: none;/u);
  assert.match(desktop, /\.onboarding--chat > \.onboarding__sheet,\s*\.onboarding--sheet > \.onboarding__chat \{\s*display: grid;/u);
});
