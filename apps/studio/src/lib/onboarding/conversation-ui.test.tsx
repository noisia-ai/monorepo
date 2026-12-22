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
  Element: browser.Element, Node: browser.Node, getComputedStyle: browser.getComputedStyle.bind(browser),
  ResizeObserver: browser.ResizeObserver, MutationObserver: browser.MutationObserver,
  requestAnimationFrame: browser.requestAnimationFrame.bind(browser), cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser),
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
  const page = await mount(createElement(OnboardingConversation, { organizationNames: ["Synthetic Org"],
    initial: { conversation: conversation({ form_drafts: { identity: { name: "S" } } }), events: [identity] } }));
  try {
    assert.match(page.text(), /Let’s set up the brand\./u);
    // The agent asks; the card carries its fields and its action, with no title or description of its own.
    assert.match(page.text(), /Let’s start with who the brand is\./u);
    assert.deepEqual([page.element.querySelector("form .ui-section__title"), page.element.querySelector("form .ui-section__description"), page.element.querySelector("form h3")], [null, null, null]);
    assert.equal(page.element.querySelector("form")?.getAttribute("aria-label"), "Who the brand is", "its name is still told to whoever cannot see the conversation");
    assert.equal(page.element.querySelector('a[href="/new/brand?classic=1"]'),null);
    // What was typed before closing the page is back in the card; a field still in the card says nothing on the sheet.
    const name = named(page.element, "onboarding-name");
    assert.equal(name?.value, "S");
    assert.match(page.text(), /Brand sheet/u);
    assert.doesNotMatch(page.element.querySelector("#onboarding-panel-sheet")!.textContent ?? "", /In the card|Slug/u);
    // The card asks for what only a person knows. Nobody is asked for a slug; the name a brand is shown under and
    // its clock are offered, not asked.
    assert.equal(named(page.element, "onboarding-slug"), null);
    assert.deepEqual([...page.element.querySelectorAll("form .ui-add-chip")].map(chip => chip.textContent), ["Display name", "Brand timezone"]);
    assert.equal(page.element.querySelector("form select, form .workspace-combobox, form .workspace-token-input"), null, "every control is the system's");

    // Choosing from a list: what is typed only searches, what is chosen is a chip, and a chip is taken away whole.
    const search = (key: string) => page.element.querySelector(`form .ui-choice:has([name="onboarding-${key}"]) [role="combobox"]`);
    const options = () => [...page.element.querySelectorAll('form [role="listbox"] [role="option"]')].map(option => option.textContent);
    await type(search("countries"), "mexi");
    assert.deepEqual(options(), ["Mexico"]);
    await click(page.element.querySelector('form [role="option"]'));
    assert.equal(named(page.element, "onboarding-countries")?.value, "MX");
    assert.deepEqual([...page.element.querySelectorAll("form .ui-chip__label")].map(chip => chip.textContent), ["Mexico"]);
    assert.equal(named(page.element, "onboarding-industry_sub"), null, "a sub-industry is asked for once there is an industry");
    await type(search("industry"), "juguetes");
    assert.deepEqual(options(), ["Toys & Games"], "an industry is found by what people call it");
    assert.equal(page.element.querySelectorAll('form [role="listbox"]').length, 1, "one list is open at a time");
    await click(page.element.querySelector('form [role="option"]'));
    assert.equal(named(page.element, "onboarding-industry")?.value, "Toys & Games");
    assert.equal(search("industry"), null, "a chosen industry is a chip, not text to edit");
    assert.ok(named(page.element, "onboarding-industry_sub"));
    await click(page.element.querySelector('form .ui-choice:has([name="onboarding-industry"]) .ui-chip__remove'));
    assert.equal(named(page.element, "onboarding-industry")?.value, "");
    assert.ok(search("industry"), "taken away, another can be chosen");
    assert.equal(page.element.querySelectorAll("#onboarding-panel-sheet .ui-icon-button").length, 4, "only what no card is asking for can be edited on the sheet");
    // The field of an organization that already exists is not drawn: it is offered inside the organization's name.
    assert.equal(named(page.element, "onboarding-organization_id"), null);

    // A refusal names the field, beside it; nothing else changes.
    await submit(page.element.querySelector("form"));
    assert.deepEqual([calls[0]!.url, calls[0]!.method, calls[0]!.body?.type, calls[0]!.body?.form_id], [`/api/onboarding/conversations/${id}/actions`, "POST", "form", "identity"]);
    assert.ok(calls[0]!.key && calls[0]!.key.length >= 8, "every send names itself");
    const refused = page.element.querySelector("form .ui-field__error[role=alert]");
    assert.equal(refused?.textContent, "too short");
    assert.match(refused?.closest(".ui-field")?.querySelector("label")?.textContent ?? "", /^Brand/u, "the error sits under the field it is about");

    // Typed again and sent: the values go as the person wrote them.
    await type(named(page.element, "onboarding-name"), "Synthetic Fryers");
    assert.equal(page.element.querySelector("form .ui-field__error"), null, "correcting a field clears its error");
    await submit(page.element.querySelector("form"));
    const sent = calls.find(call => call.url.endsWith("/actions") && (call.body?.values as { name?: string } | undefined)?.name === "Synthetic Fryers");
    assert.ok(sent, "the corrected name was sent");
    assert.notEqual(sent.key, calls[0]!.key, "a new attempt is a new request");
    // The page goes on from the answer: the first card is sent, the next one is open, and the sheet says who gave each value.
    // What the person sent is theirs, on their side: it never looks like what the agent says.
    // Each answer is under its question, and a list is its items: nothing is strung together.
    const answers = [...page.element.querySelectorAll(".ui-message--person.ui-answers .ui-answers__row")].map(row => [row.querySelector("dt")?.textContent, [...row.querySelectorAll("dd .ui-answers__item")].map(item => item.textContent).join("|") || row.querySelector("dd")?.textContent]);
    assert.deepEqual(answers.slice(0, 2), [["Brand", "Synthetic Fryers"], ["Countries / markets", "Mexico"]]);
    assert.equal(page.element.querySelector(".ui-message:not(.ui-message--person) .ui-message__author")?.textContent, "Noisia");
    assert.match(page.text(), /What else is known about it\?/u);
    assert.equal(page.element.querySelector("form .ui-section__title"), null);
    // What is known of a brand is all optional: the next card offers each field as a chip and opens it when asked.
    assert.deepEqual([...page.element.querySelectorAll("form .ui-add-chip")].map(chip => chip.textContent), ["Aliases / handles", "Competitors", "Strategic description", "Knowledge Base notes"]);
    assert.equal(named(page.element, "onboarding-description"), null);
    await click([...page.element.querySelectorAll("form .ui-add-chip")].find(chip => chip.textContent === "Strategic description"));
    assert.ok(named(page.element, "onboarding-description"), "the field opens in the card");
    assert.equal(page.element.querySelectorAll("form .ui-add-chip").length, 3);
    const sheet = page.element.querySelector("#onboarding-panel-sheet")!;
    assert.match(sheet.textContent ?? "", /Synthetic Fryers ?You/u);
    assert.match(sheet.textContent ?? "", /Mexico \(MX\) ?Call/u);
    // A value read from the call shows its quote with a tap on its source: a finger has no hover.
    assert.equal(sheet.querySelector(".ui-evidence"), null);
    await click(sheet.querySelector("button.ui-tag--opens"));
    assert.equal(sheet.querySelector(".ui-evidence q")?.textContent, "we sell in Mexico");
    assert.equal(sheet.querySelector("button.ui-tag--opens")?.getAttribute("aria-expanded"), "true");
    assert.equal(sheet.querySelector(".ui-tag:not(.ui-tag--opens)")?.tagName, "SPAN", "what a person wrote has no quote to open");
    assert.match(page.element.querySelector("form button[type=submit]")?.textContent ?? "", /Create brand/u);
  } finally { await page.close(); }
});

test("a web finding shows its title, host, sheet date and a safe link on tap", async () => {
  answers();
  const page = await mount(createElement(OnboardingConversation, { initial: {
    conversation: conversation({ sheet: { description: { value: "Deliveries", source: "agent", seq: 1,
      evidence: { title: "Delivery areas", url: "https://news.example.test/service?private=value#fragment" } } } }),
    events: [event(1, "agent", "sheet", { source: "agent", applied: ["description"] })] } }));
  try {
    await click(page.element.querySelector("#onboarding-panel-sheet button.ui-tag--opens"));
    const card = page.element.querySelector(".ui-evidence")!;
    assert.equal(card.querySelector("q"), null);
    assert.match(card.textContent!, /Delivery areas.*news.example.test.*Added to the brand profile on Dec 12, 2026/u);
    assert.equal(card.querySelector("a")?.getAttribute("href"), "https://news.example.test/service");
    assert.doesNotMatch(page.element.innerHTML, /private=value|fragment/u);
  } finally { await page.close(); }
});

test("what is typed into a card is kept as it is typed, without sending the card", async () => {
  answers();
  const page = await mount(createElement(OnboardingConversation, { initial: { conversation: conversation(), events: [identity] } }));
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
  const page = await mount(createElement(OnboardingConversation, {
    initial: { conversation: before, events: [identity, event(2, "person", "form_sent", { form_id: "identity" }), event(3, "agent", "sheet", { source: "call", applied: ["name"], skipped: [] }), context] } }));
  try {
    await click(page.element.querySelector('.ui-icon-button[aria-label="Edit Brand"]'));
    const editor = page.element.querySelector(".ui-property--editing");
    await type(editor!.querySelector("input"), "Synthetic Fryers MX");
    await click([...editor!.querySelectorAll("button")].find(button => button.textContent === "Save"));
    assert.deepEqual([calls[0]!.body?.type, calls[0]!.body?.values], ["sheet", { name: "Synthetic Fryers MX" }]);
    assert.match(page.element.querySelector("#onboarding-panel-sheet")!.textContent ?? "", /Synthetic Fryers MX ?You/u);
    assert.equal(page.element.querySelector(".ui-property--editing"), null);
  } finally { await page.close(); }
});

test("once the brand exists the page says so, offers what comes next, and the sheet is no longer edited here", async () => {
  const brand = { brand_id: id, slug: "synthetic-fryers", name: "Synthetic Fryers" };
  const done = conversation({ brand_id: id, last_seq: 7, sheet: { name: { value: "Synthetic Fryers", source: "person", seq: 3 }, competitors: { value: ["One", "Two"], source: "person", seq: 7 } } });
  const log = [identity, event(2, "person", "form_sent", { form_id: "identity" }), context, event(5, "person", "form_sent", { form_id: "context" }),
    event(6, "system", "step", { step_id: "create_brand", tool: "create_brand", state: "completed", brand })];
  answers(() => Response.json({ data: { ...done, status: "completed", closed_at: at } }));
  const page = await mount(createElement(OnboardingConversation, { initial: { conversation: done, events: log } }));
  try {
    assert.match(page.text(), /Brand created: Synthetic Fryers/u);
    assert.match(page.text(), /The brand is ready/u);
    for (const href of ["/brands/synthetic-fryers/settings/profile", "/brands/synthetic-fryers/sources/searches", "/brands/synthetic-fryers/briefs"])
      assert.ok(page.element.querySelector(`#onboarding-panel-chat a[href="${href}"]`), href);
    assert.equal(page.element.querySelector("form"), null, "no card is left open");
    assert.equal(page.element.querySelectorAll("#onboarding-panel-sheet .ui-icon-button").length, 0);
    assert.match(page.element.querySelector("#onboarding-panel-sheet")!.textContent ?? "", /The brand exists now\./u);
    assert.match(page.element.querySelector("#onboarding-panel-sheet")!.textContent ?? "", /One, Two ?You/u);
    assert.equal(page.element.querySelector('a[href="/classic"]'), null, "the classic form is not offered for a brand that exists");
    // Closing the conversation keeps it with the brand.
    await click([...page.element.querySelectorAll("button")].find(button => button.textContent === "Close this conversation"));
    assert.deepEqual([calls[0]!.url, calls[0]!.body], [`/api/onboarding/conversations/${id}/close`, { outcome: "completed" }]);
    assert.match(page.text(), /This conversation is closed and kept with the brand\./u);
    assert.equal([...page.element.querySelectorAll("button")].some(button => button.textContent === "Close this conversation"), false);
  } finally { await page.close(); }
});

test("one card tracks a turn without hiding a pause, a second request or an error",async()=>{
  const step=(seq:number,tool:string,state="completed")=>event(seq,"agent","step",{step_id:"s"+seq,tool,state,note:"updated"});
  const page=await mount(createElement(OnboardingConversation,{agent:true,initial:{conversation:conversation(),events:[
    step(1,"estimate"),step(2,"research"),step(3,"prepare"),step(4,"prepare"),
    event(5,"person","message",{text:"More details"}),step(6,"prepare","paused"),
    step(7,"prepare","failed"),step(8,"read_material","started")
  ]}}));
  try{
    const cards=page.element.querySelectorAll(".ui-step");
    assert.equal(cards.length,4);
    assert.equal(cards[0]!.querySelectorAll("li").length,2);
    assert.ok(cards[1]!.classList.contains("ui-step--paused"));
    assert.ok(cards[2]!.classList.contains("ui-step--failed"));
    assert.ok(cards[3]!.classList.contains("ui-step--working"));
  }finally{await page.close();}
});

test("the page is worded in Spanish too, and a step still working says so", async () => {
  const page = await mount(createElement(OnboardingConversation, { initial: { conversation: conversation({ locale: "es-MX" }),
    events: [identity, event(2, "agent", "step", { step_id: "s1", tool: "read_call", state: "progress", note: "texto extraído" }), event(3, "agent", "message", { text: "Leí la llamada." })] } }), "es-MX");
  try {
    for (const said of ["Vamos a dar de alta la marca.", "Empecemos por quién es la marca.", "Ficha de la marca", "Trabajando", "texto extraído", "Leí la llamada.", "Noisia"])
      assert.ok(page.text().includes(said), said);
    assert.ok(page.element.querySelector(".ui-step--working .ui-spinner"));
    assert.equal(/Onboarding\.|BrandOs\./u.test(page.text()), false, "no key is shown in place of its wording");
  } finally { await page.close(); }
});

test("the entry opens a conversation only when asked, and lists the ones left open", async () => {
  answers(() => Response.json({ data: { conversation: { id }, events: [] } }, { status: 201 }));
  const page = await mount(createElement(OnboardingEntry, { path: "/new/brand", notice: "not_found",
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
  const page = await mount(createElement(OnboardingConversation, { initial: { conversation: conversation({ last_seq: 3,
    sheet: { name: { value: "Synthetic Fryers", source: "person", seq: 3 }, countries: { value: ["MX"], source: "person", seq: 3 }, industry: { value: null, source: "person", seq: 3 } } }),
    events: [identity, event(2, "person", "form_sent", { form_id: "identity" }), context] } }));
  try {
    const tabs = [...page.element.querySelectorAll('[role="tab"]')];
    assert.deepEqual(tabs.map(tab => [tab.textContent, tab.getAttribute("aria-selected"), tab.getAttribute("aria-controls")]),
      [["Conversation", "true", "onboarding-panel-chat"], ["Brand sheet2", "false", "onboarding-panel-sheet"]]);
    assert.ok(page.element.querySelector(".ui-split.ui-split--main"), "the conversation is the panel a phone opens on");
    assert.ok(page.element.querySelector(".ui-tabs.ui-tabs--dock"), "on a phone the tabs float at the bottom, where a thumb reaches");
    // Both panels stay in the page, so a wide screen shows them together and switching loses nothing typed.
    assert.ok(page.element.querySelector("#onboarding-panel-chat") && page.element.querySelector("#onboarding-panel-sheet"));
    await click([...page.element.querySelectorAll("form .ui-add-chip")].find(chip => chip.textContent === "Strategic description"));
    await type(named(page.element, "onboarding-description"), "Typed before looking at the sheet");
    await click(tabs[1]);
    assert.ok(page.element.querySelector(".ui-split.ui-split--aside"));
    assert.equal(page.element.querySelector('[role="tab"][aria-selected="true"]')?.getAttribute("aria-controls"), "onboarding-panel-sheet");
    await click(tabs[0]);
    assert.equal(named(page.element, "onboarding-description")?.value, "Typed before looking at the sheet");
  } finally { await page.close(); }
});

test("the conversation brings no look of its own: every piece is the interface system's", async () => {
  for (const file of ["OnboardingConversation.tsx", "OnboardingEntry.tsx"]) {
    const source = await readFile(new URL(`../../components/onboarding/${file}`, import.meta.url), "utf8");
    // The only class it names is the scope the system's pieces are drawn in.
    assert.deepEqual([...new Set(source.match(/className=(?:"[^"]*"|\{[^}]*\})/gu) ?? [])], ['className="ui-scope"'], file);
    // And it draws no control of its own.
    assert.doesNotMatch(source, /<(?:input|select|textarea|button)\b/u, file);
    assert.doesNotMatch(source, /style=/u, file);
  }
  // Its own block of styles is gone from the product's stylesheets.
  for (const sheet of ["workspace-shell.css", "globals.css"]) assert.doesNotMatch(await readFile(new URL(`../../app/${sheet}`, import.meta.url), "utf8"), /\.onboarding/u, sheet);
});

for (const [locale, notice, label] of [
  ["es-MX", "Esta marca ya existe", "Abrir marca"],
  ["en-US", "This brand already exists", "Open brand"]
] as const) {
  test(locale + ": a local duplicate opens the existing brand and keeps the card editable", async () => {
    answers(
      () => Response.json({ error: "brand_already_exists", existing_slug: "taller-nube-2" }, { status: 409 }),
      () => Response.json({ error: "brand_already_exists", existing_slug: "//untrusted.invalid" }, { status: 409 })
    );
    const page = await mount(createElement(OnboardingConversation, { initial: {
      conversation: conversation({ last_seq: 4 }), events: [identity, event(2, "person", "form_sent", { form_id: "identity" }), context]
    } }), locale);
    try {
      await submit(page.element.querySelector("form"));
      assert.equal(page.text().includes(notice), true);
      const link = page.element.querySelector('a[href="/brands/taller-nube-2/settings/profile"]');
      assert.equal(link?.textContent?.trim(), label);
      assert.equal(page.element.querySelectorAll("form").length, 1);
      await submit(page.element.querySelector("form"));
      assert.equal(page.element.querySelector('a[href*="taller-nube"],a[href*="untrusted"]'), null);
      assert.equal(calls.length, 2);
    } finally { await page.close(); }
  });
}

test("with the agent, a person answers in words while a card is open, and the card takes what the agent then proposes", async () => {
  // The agent asked a question and offered the card in the same turn: the card is waiting.
  const asked = [event(1, "person", "message", { text: "Synthetic Fryers" }), event(2, "agent", "message", { text: "Which markets does it cover?" }),
    event(3, "system", "form", { form_id: "identity", fields: ["name", "display_name", "organization_name", "organization_id", "slug", "countries", "industry", "industry_sub", "timezone"] })];
  answers(() => Response.json({ data: { conversation: conversation({ last_seq: 6, sheet: { countries: { value: ["MX"], source: "agent", seq: 5 }, industry: { value: "Retail", source: "agent", seq: 5 } } }),
    events: [event(4, "person", "message", { text: "Mexico. These are the notes of the call." }), event(6, "agent", "message", { text: "Noted: Mexico." })], replayed: false, form_already_sent: false } }));
  const page = await mount(createElement(OnboardingConversation, { agent: true, initial: { conversation: conversation({ last_seq: 3 }), events: asked } }));
  try {
    // The name given to research is the brand's name until the person writes another.
    assert.equal(named(page.element, "onboarding-name")?.value, "Synthetic Fryers");
    // The reply is under the card, with room for the notes of a call, and says both ways work.
    const reply = page.element.querySelector("textarea[name=message]");
    assert.ok(reply, "the agent can be answered while its card is open");
    assert.equal(reply.getAttribute("maxlength"), "4000");
    assert.ok(reply.compareDocumentPosition(page.element.querySelector('form[aria-label="Who the brand is"]')!) & 2, "the reply comes after the card");
    assert.match(page.text(), /Answer in your own words or fill in the card: either works\./u);

    // The person corrects the name on the card and then answers in words.
    await type(named(page.element, "onboarding-name"), "Synthetic Fryers MX");
    await type(reply, "Mexico. These are the notes of the call.");
    await submit(reply.closest("form"));
    const sent = calls.find(call => call.url.endsWith("/actions") && call.body?.type === "message");
    assert.equal(sent?.body?.text, "Mexico. These are the notes of the call.");

    // The card now carries what the agent proposed from that answer, and still what the person typed.
    assert.equal(named(page.element, "onboarding-countries")?.value, "MX");
    assert.equal(named(page.element, "onboarding-industry")?.value, "Retail");
    assert.equal(named(page.element, "onboarding-name")?.value, "Synthetic Fryers MX");
    assert.match(page.text(), /Noted: Mexico\./u);
    assert.ok(page.element.querySelector("textarea[name=message]"), "and the agent can be answered again");
  } finally { await page.close(); }
});

test("without the agent the cards are the whole conversation: nothing asks for a reply once a card is open", async () => {
  const page = await mount(createElement(OnboardingConversation, { initial: { conversation: conversation(), events: [identity] } }));
  try {
    assert.equal(page.element.querySelector("[name=message]"), null);
  } finally { await page.close(); }
});

test("discard retains a failed conversation and closes just the selected one on success", async () => {
  answers(() => Response.json({}, { status: 403 }), () => Response.json({ data: { id, status: "discarded" } }));
  const page = await mount(createElement(OnboardingEntry, { path: "/new/brand", open: [
    { id, name: "Blue Hills", updated_at: at }, { id: actor, name: "Copper Fields", updated_at: at }
  ] }), "es-MX");
  const button = (title = "Descartar") => [...page.element.querySelectorAll("button")].find(b => b.textContent === title);
  async function menu() {
    await click(page.element.querySelector('[aria-haspopup="menu"]'));
    await click([...document.querySelectorAll('[role="menuitem"]')].find(item=>item.textContent==="Descartar"));
  }
  try {
    await menu();
    assert.match(page.text(), /sin enviar/u);
    await click(button("Conservar"));
    assert.equal(calls.length, 0);
    await menu();
    await click(button("Descartar conversación"));
    assert.match(page.text(), /Blue Hills/u);
    assert.equal(calls[0]?.url, `/api/onboarding/conversations/${id}/close`);
    assert.deepEqual(calls[0]?.body, { outcome: "discarded" });
    await menu();
    await click(button("Descartar conversación"));
    assert.doesNotMatch(page.text(), /Blue Hills/u);
    assert.match(page.text(), /Copper Fields/u);
  } finally { await page.close(); }
});

test("start with a name only sends it on submit and retries the same conversation and action", async () => {
  answers(() => Response.json({data:{conversation:{id}}},{status:201}),()=>Response.json({}, {status:503}),()=>Response.json({data:{}}));
  const page = await mount(createElement(OnboardingEntry, {path:"/new/brand", open:[]}));
  try {
    await type(named(page.element,"brand_name"),"  Blue Hills  ");
    assert.equal(calls.length,0);
    await submit(page.element.querySelector("form"));
    assert.equal(calls[1]?.url,"/api/onboarding/conversations/"+id+"/actions");
    assert.deepEqual(calls[1]?.body,{type:"message",text:"Blue Hills"});
    assert.ok(calls[1]?.key);
    await submit(page.element.querySelector("form"));
    assert.equal(calls.length,3);
    assert.equal(calls[2]?.url,calls[1]?.url);
    assert.equal(calls[2]?.key,calls[1]?.key);
    assert.equal(pushed.at(-1),"/new/brand?c="+id);
  } finally {await page.close();}
});

for (const [locale, label] of [["es-MX", "hoy"], ["en-US", "today"]] as const) {
  test(locale + " describes a recent draft without zero days", async () => {
    const page = await mount(createElement(OnboardingEntry, {
      path: "/new/brand", open: [{id, name: "Blue Hills", updated_at: at}], now: Date.parse(at) + 120000,
    }), locale);
    try { assert.ok(page.text().toLowerCase().includes(label), page.text()); }
    finally { await page.close(); }
  });
}
