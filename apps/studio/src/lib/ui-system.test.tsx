import assert from "node:assert/strict";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import React, { act, createElement } from "react";
import { Window } from "happy-dom";
import { NextIntlClientProvider } from "next-intl";

import { cn } from "./utils";
import uiTokens from "../../../../packages/ui-tokens/tokens.json";
import { UiMessage } from "../components/ui/UiFeedback";
import { renderToStaticMarkup as previewMarkup } from "react-dom/server";

test("Studio text sizes coexist with foreground colors and replace only other sizes", () => {
  assert.equal(cn("tw:text-foreground","tw:text-ui-xs"),"tw:text-foreground tw:text-ui-xs");
  for (const key of Object.keys(uiTokens.text)) {
    const size = `tw:text-ui-${key}`;
    assert.equal(cn("tw:text-inherit", "tw:text-sm", size, "tw:text-muted-foreground"), `${size} tw:text-muted-foreground`);
    assert.equal(cn("tw:text-foreground", size, "tw:text-lg"), "tw:text-foreground tw:text-lg");
  }
});

test("search editing preserves literal operators without changing ordinary text fields", async () => {
  const { UiLabeledInput } = await import("../components/ui/UiField");
  const doc = new Window().document;
  const query = '("a" OR "b") AND NOT c';
  doc.body.innerHTML = previewMarkup(<><UiLabeledInput label="Query" rows={7} literal defaultValue={query}/>
    <UiLabeledInput label="Notes" rows={3}/></>);
  const [editor, notes] = doc.querySelectorAll("textarea");
  assert.equal(editor?.value,query);
  assert.equal(editor?.hasAttribute("data-literal"),true);
  assert.equal(editor?.getAttribute("spellcheck"),"false");
  assert.equal(notes?.hasAttribute("data-literal"),false);
});

test("a plain preview preserves a multiline query literally, including its last unbroken term", () => {
  const query = "one OR <tag>\n" + "item".repeat(120) + "_END";
  const doc = new Window().document;
  doc.body.innerHTML = previewMarkup(<UiMessage>{query}</UiMessage>);
  assert.equal(doc.body.textContent, query);
  assert.equal(doc.querySelector("tag"), null);
});

/**
 * The guards of the interface system (docs/product/81_NOISIA_UI_SYSTEM.md). A piece of the interface exists once and
 * is reused everywhere; these keep it that way:
 *
 * 1. No appearance outside the system: the system's stylesheet only styles its own pieces from its own values, and
 *    every other stylesheet of Studio may only shrink.
 * 2. No raw controls in a screen: a screen uses the system's field and button, not its own. What exists today is
 *    frozen, file by file, and that list can only shrink.
 * 3. Every piece is on the system's page, drawn and working.
 *
 * `UI_SYSTEM_FREEZE=1` rewrites the frozen list. It is for lowering it after removing something, never for raising it.
 */

const SRC = path.resolve(import.meta.dirname, "..");
const UI = path.join(SRC, "components/ui");
const FROZEN = path.join(UI, "ui-system.frozen.json");
function files(directory: string, keep: (file: string) => boolean): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const file = path.join(directory, entry.name);
    return entry.isDirectory() ? files(file, keep) : keep(file) ? [file] : [];
  }).sort();
}
const relative = (file: string) => path.relative(SRC, file);
const withoutComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//gu, "");

/** How many rules a stylesheet has: what may only go down in the stylesheets that are not the system's. */
const rules = (css: string) => (withoutComments(css).match(/\{/gu) ?? []).length;
/** How many controls a screen draws by itself instead of using the system's. */
const rawControls = (source: string) => (source.match(/<(?:input|select|textarea|button)\b/gu) ?? []).length;

const legacyStyles = Object.fromEntries(files(SRC, file => file.endsWith(".css") && !file.startsWith(UI)).map(file => [relative(file), rules(readFileSync(file, "utf8"))]));
const screens = Object.fromEntries(files(SRC, file => file.endsWith(".tsx") && !file.startsWith(UI) && !file.endsWith(".test.tsx"))
  .map(file => [relative(file), rawControls(readFileSync(file, "utf8"))] as const).filter(([, count]) => count > 0));
if (process.env.UI_SYSTEM_FREEZE === "1") writeFileSync(FROZEN, `${JSON.stringify({ styles: legacyStyles, raw_controls: screens }, null, 1)}\n`);
const frozen = JSON.parse(readFileSync(FROZEN, "utf8")) as { styles: Record<string, number>; raw_controls: Record<string, number> };

test("the system's variables are the ones its values file gives", async () => {
  const build = path.resolve(SRC, "../../../packages/ui-tokens/build.mjs");
  const { tokensCss } = await import(build) as { tokensCss: (tokens: unknown) => string };
  const tokens = JSON.parse(readFileSync(path.resolve(SRC, "../../../packages/ui-tokens/tokens.json"), "utf8"));
  assert.equal(readFileSync(path.join(UI, "tokens.css"), "utf8"), tokensCss(tokens), "run `node packages/ui-tokens/build.mjs` after changing a value");
});

test("Studio uses a single local type family for the shell, controls and charts", () => {
  const generated = readFileSync(path.join(UI, "tokens.css"), "utf8");
  assert.match(generated,/--ui-font-family:\s*"Product Sans", sans-serif;/u);
  const css = files(SRC, f=>f.endsWith(".css")).map(f=>withoutComments(readFileSync(f,"utf8"))).join("\n");
  const literals = [...css.matchAll(/([^{}]+)\{[^{}]*font-family:\s*var\(--ui-font-literal\)[^{}]*\}/gu)];
  assert.equal(literals.length, 1);
  assert.deepEqual(literals[0]![1]!.split(",").map(s => s.trim()),
    [".ui-input__control[data-literal]", ".ui-message[data-literal]"]);
  assert.doesNotMatch(literals[0]![0], /\bfont(?:-size)?\s*:/u, "literal editors inherit responsive field sizes");
  const faces = [...css.matchAll(/@font-face\s*\{([^}]+)\}/gu)].map(match=>match[1]!);
  assert.equal(faces.length,2);
  for(const [weight,file] of [[400,"Regular"],[700,"Bold"]] as const){
    const face=faces.find(text=>text.includes("ProductSans-"+file+".ttf"));
    assert.ok(face?.includes('font-family: "Product Sans"') && face.includes("font-display: swap") && face.includes("font-weight: "+weight+";"));
  }
  for (const [,value] of css.matchAll(/(?:^|[;{])\s*font\s*:\s*([^;}]+)/gu)) {
    assert.match(value!.trim(), /^(?:inherit|.*var\(--(?:ui-font-family|ui-font-literal|font-sans)\))$/u);
  }
  for (const [,family] of css.matchAll(/(?:font-family|--font-sans)\s*:\s*([^;}]+)/gu)) {
    assert.match(family!.trim(), /^(?:"Product Sans"(?:, sans-serif)?|var\(--(?:ui-font-family|ui-font-literal|font-sans)\)|inherit|(?:var\(--font-mono|ui-monospace|"SFMono-Regular").*)(?: !important)?$/u);
  }
  for (const f of files(path.join(SRC,"components"), f=>/\.tsx?$/u.test(f))) {
    const source = readFileSync(f,"utf8");
    assert.doesNotMatch(source, /\bfontFamily\s*:\s*["'`]/u, relative(f));
    for (const [, value] of source.matchAll(/\bfont\s*:\s*(["'`][^\n]+)/gu)) {
      assert.ok(value!.includes("tokens.font.family") && !value!.includes("Google Sans"), relative(f));
    }
  }
});

test("the system's stylesheet styles only its own pieces, and only from its values", () => {
  const css = withoutComments(readFileSync(path.join(UI, "ui.css"), "utf8"));
  // No colour is written here: every one is a value of the system.
  assert.deepEqual(css.match(/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/giu) ?? [], [], "a colour written by hand");
  for (const variable of css.match(/var\(--[a-z0-9-]+/gu) ?? []) assert.ok(variable.startsWith("var(--ui-"), `${variable}: not a value of the system`);
  const tokens = readFileSync(path.join(UI, "tokens.css"), "utf8");
  for (const variable of new Set(css.match(/--ui-[a-z0-9-]+/gu) ?? [])) assert.ok(tokens.includes(`${variable}:`), `${variable} is not defined in tokens.css`);
  // Every rule is about a piece of the system (or the page that documents them).
  for (const selector of css.replace(/@font-face\s*\{[^}]*\}/gu, "").replace(/@keyframes[^{]+\{(?:[^{}]*\{[^}]*\})*\s*\}/gu, "").match(/[^{}]+(?=\{)/gu) ?? []) {
    const text = selector.trim();
    if (!text || text.startsWith("@media")) continue;
    for (const part of text.split(",")) assert.match(part.trim(), /^\.ui-[a-z]/u, `${part.trim()}: only the system's own pieces are styled here`);
  }
  // Written for a phone first: a wide screen only adds.
  assert.doesNotMatch(css, /@media \(max-width/u);
  assert.match(css, /@media \(min-width: 980px\)/u);
});

test("no appearance outside the system: every other stylesheet of Studio may only shrink", () => {
  for (const [file, count] of Object.entries(legacyStyles)) {
    const allowed = frozen.styles[file];
    assert.ok(allowed !== undefined, `${file}: a new stylesheet. A screen brings its pieces from components/ui; a new piece is added there.`);
    assert.ok(count <= allowed, `${file}: ${count} rules, ${allowed} allowed. New styles go in the system (components/ui/ui.css), as a piece every screen can use.`);
    assert.equal(count, allowed, `${file}: now ${count} rules. Lower its number in ui-system.frozen.json (UI_SYSTEM_FREEZE=1) so it cannot grow back.`);
  }
  for (const file of Object.keys(frozen.styles)) assert.ok(file in legacyStyles, `${file}: gone. Remove it from ui-system.frozen.json.`);
});

test("no raw controls in a screen: what exists today is frozen and can only shrink", () => {
  for (const [file, count] of Object.entries(screens)) {
    const allowed = frozen.raw_controls[file] ?? 0;
    assert.ok(count <= allowed, `${file}: ${count} raw controls, ${allowed} allowed. Use the system's pieces (components/ui): UiField, UiTextInput, UiTextArea, UiSwitch, UiButton.`);
    assert.equal(count, allowed, `${file}: now ${count} raw controls. Lower its number in ui-system.frozen.json (UI_SYSTEM_FREEZE=1) so it cannot grow back.`);
  }
  for (const file of Object.keys(frozen.raw_controls)) assert.ok(file in screens, `${file}: has no raw controls any more. Remove it from ui-system.frozen.json.`);
});

const browser = new Window({ url: "https://studio.example.test/ui" });
Object.assign(globalThis, {
  Element: browser.Element, Node: browser.Node, MutationObserver: browser.MutationObserver,
  HTMLInputElement: browser.HTMLInputElement, HTMLButtonElement: browser.HTMLButtonElement, ShadowRoot: browser.ShadowRoot,
  getComputedStyle: browser.getComputedStyle.bind(browser), requestAnimationFrame: browser.requestAnimationFrame.bind(browser),
  cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser), window: browser, ResizeObserver: browser.ResizeObserver, self: browser, document: browser.document, navigator: browser.navigator, HTMLElement: browser.HTMLElement, React, IS_REACT_ACT_ENVIRONMENT: true });
// React decides how it listens to typing when its DOM code is first loaded: it is loaded after the page exists.
const { createRoot } = await import("react-dom/client");
const require = createRequire(import.meta.url);
const { AppRouterContext } = require("next/dist/shared/lib/app-router-context.shared-runtime");
const router = { back() {}, forward() {}, refresh() {}, push() {}, replace() {}, prefetch() {} };
const { UiGallery } = await import("../components/ui/UiGallery");
const system = await import("../components/ui/index");
const { UiTable } = await import("../components/ui/UiTable");
const { UiPage } = await import("../components/ui/primitives/surfaces");

async function mount(locale: string) {
  const messages = JSON.parse(readFileSync(path.resolve(SRC, `../messages/${locale}.json`), "utf8"));
  const element = document.createElement("div");
  document.body.appendChild(element);
  const root = createRoot(element);
  await act(async () => { root.render(createElement(AppRouterContext.Provider, { value: router }, createElement(NextIntlClientProvider,
    { locale, messages, timeZone: "UTC" } as React.ComponentProps<typeof NextIntlClientProvider>, createElement(UiGallery)))); });
  return { element, async close() { await act(async () => { root.unmount(); }); element.remove(); } };
}
async function click(element: Element | null | undefined) {
  assert.ok(element);
  await act(async () => { element.dispatchEvent(new browser.MouseEvent("click", { bubbles: true, cancelable: true }) as unknown as Event); });
}

test("team member roles received by Studio have a label in both languages", () => {
  for (const locale of ["en-US", "es-MX"]) {
    const messages = JSON.parse(readFileSync(path.resolve(SRC, `../messages/${locale}.json`), "utf8"));
    for (const role of ["insights_manager", "source_service"]) {
      assert.ok(messages.Team.roles[role]?.trim(), locale + " Team.roles." + role);
    }
  }
});

test("every piece of the system is on its page", () => {
  const page = readFileSync(path.join(UI, "UiGallery.tsx"), "utf8");
  const pieces = Object.keys(system).filter(name => /^Ui[A-Z]/u.test(name));
  assert.ok(pieces.length >= 18, "and it found the pieces");
  for (const piece of pieces) assert.match(page, new RegExp(`<${piece}[\\s/>]`, "u"), `${piece} is exported but not drawn on the system's page`);
  // The page documents; it draws no control of its own.
  assert.equal(rawControls(page), 0);
});

for (const locale of ["en-US", "es-MX"]) {
  test(`${locale}: the system's page draws every piece in its states, with production defaults`, async () => {
    const page = await mount(locale);
    try {
      const nav = page.element.querySelector(".ui-nav-demo .ui-nav")!;
      const compact = nav.getAttribute("data-compact");
      await click(nav.querySelector(".ui-nav-head button"));
      assert.notEqual(nav.getAttribute("data-compact"), compact);
      await click(nav.querySelector(".ui-nav-head button"));
      assert.equal(nav.getAttribute("data-compact"), compact);
      const text = page.element.textContent ?? "";
      const submit = page.element.querySelector('button[form="ui-doc-action"]');
      assert.equal(submit?.getAttribute("type"), "submit");
      assert.ok(page.element.querySelector("form#ui-doc-action"));
      const hint = page.element.querySelector("#" + submit?.getAttribute("aria-describedby"));
      assert.ok(hint?.matches("form#ui-doc-action .ui-field .ui-field__hint"));
      const date = page.element.querySelector('input[type="date"][aria-describedby="ui-doc-picker-hint"]');
      assert.ok(date?.parentElement?.classList.contains("tw:focus-within:outline-ring"));
      assert.ok(date?.closest(".ui-field")?.querySelector("#ui-doc-picker-hint")?.textContent?.includes("pickerFocus"));
      assert.match(text, /pickerFocus/);
      assert.match(text, /aria-describedby/);
      assert.ok(page.element.querySelector('[data-help][data-ui-control="UiHelp"]'));
      assert.equal(/UiSystem\./u.test(text), false, "no key is shown in place of its wording");
      assert.equal(page.element.querySelectorAll(".ui-doc__piece").length, 26);
      assert.equal(page.element.querySelectorAll(".ui-review progress").length,3);
      assert.ok(page.element.querySelector(".ui-process-step > footer a"));
      assert.ok(page.element.querySelector(".ui-page-primary a"));
      assert.equal(page.element.querySelectorAll('.ui-tabs a[aria-current=page]').length,1);
      assert.equal(page.element.querySelectorAll(".ui-skeleton[role=status] [aria-hidden]").length, 7);
      assert.equal(page.element.querySelectorAll('.ui-list[aria-busy=true] li .ui-skeleton').length, 3);
      for (const table of [".ui-table", ".ui-matrix"]) {
        const cells = page.element.querySelectorAll(`${table} tbody .ui-skeleton`);
        assert.equal(cells.length, 8 * 2);
        assert.ok([...cells].every(cell => cell.getAttribute("aria-hidden") === "true"));
      }
      assert.ok(page.element.querySelector(".ui-stack > .ui-section__description[role=status]"));
      assert.deepEqual([...page.element.querySelectorAll(".ui-chart")].map(el => el.getAttribute("data-state")),
        ["ready", "loading", "empty", "sparse", "error", "ready"]);
      assert.equal(page.element.querySelectorAll(".ui-metric").length, 4);
      assert.match(page.element.querySelector(".ui-bars li")!.textContent!, /62/u);
      await click(page.element.querySelector(".ui-chart .ui-notice button"));
      assert.equal(page.element.querySelectorAll('[data-plot="line"]').length, 2);
      const row = page.element.querySelector(".ui-list__row > button");
      assert.equal(row?.getAttribute("aria-expanded"), "false");
      await click(row);
      assert.equal(row?.getAttribute("aria-expanded"), "true");
      assert.ok(page.element.querySelector(".ui-list__row > button[disabled]"));
      assert.equal(page.element.querySelectorAll(".ui-quote").length, 2);
      assert.equal(page.element.querySelector(".ui-quote a")?.getAttribute("rel"), "noreferrer noopener");
      assert.ok(page.element.querySelector(".ui-quote__actions .ui-button--danger"));
      await click(page.element.querySelector(".ui-table__row:last-child td"));
      assert.equal(page.element.querySelector(".ui-table__row:last-child")?.getAttribute("data-selected"), "true");
      assert.ok(page.element.querySelector(".ui-table__row[data-selected=true] th .ui-tag"));
      assert.equal(page.element.querySelector(".ui-table th button .ui-tag"), null);
      assert.equal(page.element.querySelector(".ui-table td[colspan] .ui-quote"), null);
      const header = page.element.querySelector(".ui-table th[aria-sort]");
      assert.equal(header?.getAttribute("aria-sort"), "ascending");
      await click(header?.querySelector("button"));
      assert.equal(header?.getAttribute("aria-sort"), "descending");
      assert.equal(header?.closest("table")?.querySelectorAll(".ui-table__label").length, 2);
      const group = page.element.querySelector(".ui-index .ui-group__head")!;
      await click(group.querySelector("button"));
      assert.ok(page.element.querySelector(".ui-index .ui-group > [hidden]"));
      await click(group.querySelector("button"));
      await click(group.querySelector(".ui-button"));
      assert.equal(group.getAttribute("data-selected"), "true");
      await click(page.element.querySelector(".ui-index .ui-list button"));
      assert.ok(page.element.querySelector(".ui-panel--detail"));
      assert.equal(browser.location.search, "?example=one");
      const opener = page.element.querySelector<HTMLButtonElement>(".ui-index + .ui-button")!;
      opener.focus();
      await click(opener);
      const panel = page.element.querySelector("dialog[open]")!;
      assert.ok(panel.contains(document.activeElement));
      const input = panel.querySelector<HTMLInputElement>("#ui-study-name")!;
      assert.equal(input.value, group.querySelector(".ui-button")?.textContent);
      await act(async () => {
        Object.getOwnPropertyDescriptor(browser.HTMLInputElement.prototype, "value")!.set!.call(input, "Editorial");
        input.dispatchEvent(new browser.Event("input", { bubbles: true }) as unknown as Event);
      });
      await click(panel.querySelector(".ui-icon-button"));
      assert.ok(panel.querySelector("footer[role=alert]"));
      await click(panel.querySelector(".ui-button--danger"));
      assert.equal(document.activeElement, opener);
      assert.equal(page.element.querySelector("dialog"), null);
      await click(page.element.querySelector(".ui-filters .ui-add-chip"));
      assert.ok(page.element.querySelector(".ui-filters .ui-chip"));
      await click(page.element.querySelector(".ui-filters .ui-chip__remove"));
      assert.equal(page.element.querySelector(".ui-filters .ui-chip"), null);
      const single = page.element.querySelector(".ui-filters ~ .ui-group")!;
      assert.equal(single.querySelectorAll(".ui-group__head button").length, 1, "one action cannot create a menu");
      assert.ok(single.querySelector(".ui-group__menu .ui-button--danger"));
      await click(single.querySelector(".ui-group__head > button"));
      assert.ok(single.querySelector("[hidden]"));
      assert.equal(page.element.querySelectorAll(".ui-doc__choice, .ui-doc__option").length, 0);
      assert.ok(page.element.querySelector(".ui-chart figcaption"));
      // The states a piece has are all there.
      assert.equal(page.element.querySelectorAll(".ui-step").length, 4);
      assert.deepEqual([...page.element.querySelectorAll(".ui-step")].map(step => step.className.replace("ui-step ui-step--", "")), ["working", "done", "failed", "paused"]);
      assert.equal(page.element.querySelectorAll(".ui-notice").length, 5);
      assert.equal(page.element.querySelector(".ui-notice--error")?.getAttribute("role"), "alert");
      assert.ok(page.element.querySelector('.ui-button[aria-busy="true"][disabled]'), "a button that is working cannot be pressed again");
      assert.ok(page.element.querySelector(".ui-input--invalid input[aria-invalid=true]"));
      assert.ok(page.element.querySelector(".ui-field__error[role=alert]"));
      // Every control with a label is tied to it, and an icon alone has a name.
      for (const label of page.element.querySelectorAll(".ui-doc__piece label.ui-field__label")) assert.ok(page.element.querySelector(`#${label.getAttribute("for")}`), label.textContent ?? "");
      for (const button of page.element.querySelectorAll(".ui-icon-button")) assert.ok(button.getAttribute("aria-label"));
    } finally { await page.close(); }
  });
}

test("the pieces work: an optional field opens, evidence opens with a tap, a switch and a tab change, a property is edited in place", async () => {
  const page = await mount("en-US");
  try {
    const piece = (name: string) => [...page.element.querySelectorAll(".ui-doc__piece")].find(section => section.getAttribute("aria-label") === name)!;
    // "+" chip: the field is not there until it is asked for.
    assert.equal(piece("“+” chip").querySelector("input"), null);
    await click(piece("“+” chip").querySelector(".ui-add-chip"));
    assert.ok(piece("“+” chip").querySelector("input"));
    assert.equal(piece("“+” chip").querySelector(".ui-add-chip"), null);
    // Tag: its evidence is shown under it with a tap, and hidden with another.
    const tag = piece("Tag").querySelector("button.ui-tag--opens")!;
    assert.equal(piece("Tag").querySelector(".ui-evidence"), null);
    await click(tag);
    assert.equal(piece("Tag").querySelector(".ui-evidence q"), null);
    assert.deepEqual([tag.getAttribute("aria-expanded"), piece("Tag").querySelector(".ui-evidence")?.textContent], ["true", "“We sell in Mexico and Colombia.”"]);
    await click(tag);
    assert.equal(piece("Tag").querySelector(".ui-evidence"), null);
    // Attach: a quiet button until a file is chosen; then its name, a way to take it out, and the note under it.
    const attach = piece("Attach"), chooser = attach.querySelector("input[type=file]") as unknown as HTMLInputElement;
    assert.deepEqual([chooser.hidden, attach.querySelector(".ui-attach__file"), attach.querySelector(".ui-field__hint")], [true, null, null]);
    assert.deepEqual([...attach.querySelectorAll(".ui-attach__row > button")].map(button => button.textContent), ["Attach a file", "Send card"]);
    Object.defineProperty(chooser, "files", { configurable: true, value: [{ name: "synthetic-survey.csv" }] });
    await act(async () => { chooser.dispatchEvent(new browser.Event("change", { bubbles: true }) as unknown as Event); });
    assert.equal(attach.querySelector(".ui-attach__name")?.textContent, "synthetic-survey.csv");
    assert.equal(attach.querySelector(".ui-field__hint")?.textContent, "CSV, up to 5,000 rows.");
    assert.deepEqual([...attach.querySelectorAll(".ui-attach__row > button")].map(button => button.textContent), ["Send card"]);
    Object.defineProperty(chooser, "files", { configurable: true, value: [] });
    await click(attach.querySelector("button[aria-label='Remove · synthetic-survey.csv']"));
    assert.deepEqual([attach.querySelector(".ui-attach__file"), attach.querySelector(".ui-field__hint")], [null, null]);
    assert.ok([...attach.querySelectorAll("button")].some(button => button.textContent === "Attach a file"));
    // Switch.
    const toggle = piece("Switch").querySelector("input[role=switch]") as unknown as HTMLInputElement;
    assert.equal(toggle.checked, true);
    await click(toggle);
    assert.equal(toggle.checked, false);
    // Tabs: one is selected, and it names the panel it shows.
    const tabs = [...piece("Tabs").querySelectorAll("[role=tab]")];
    assert.deepEqual(tabs.map(tab => [tab.getAttribute("aria-selected"), tab.getAttribute("aria-controls")]), [["true", "ui-doc-panel"], ["false", "ui-doc-panel"]]);
    await click(tabs[1]);
    assert.deepEqual(tabs.map(tab => tab.getAttribute("aria-selected")), ["false", "true"]);
    assert.ok(page.element.querySelector("#ui-doc-panel"));
    // Property: edited in place, then back to its value.
    const sheet = piece("Sheet, section and properties");
    assert.equal(sheet.querySelector(".ui-property--editing"), null);
    await click(sheet.querySelector('.ui-property .ui-icon-button[aria-label="Edit"]'));
    assert.ok(sheet.querySelector(".ui-property--editing input"));
    await click([...sheet.querySelectorAll(".ui-property--editing .ui-button")].find(button => button.textContent === "Save"));
    assert.equal(sheet.querySelector(".ui-property--editing"), null);
  } finally { await page.close(); }
});

test("the period shortcuts and comparison use inclusive local calendar dates across month and leap boundaries", async () => {
  const { shortcut, referencePeriod } = await import("../components/ui/UiPeriod");
  const first = "2023-01-01", today = "2024-03-01";
  const last = shortcut("lastMonth", today, first);
  assert.deepEqual(last, {from:"2024-02-01",to:"2024-02-29"});
  assert.deepEqual(referencePeriod(last,"previous"), {from:"2024-01-03",to:"2024-01-31"});
  assert.deepEqual(referencePeriod(last,"year"), {from:"2023-02-01",to:"2023-02-28"});
  assert.deepEqual(shortcut("week",today,first), {from:"2024-02-24",to:today});
  assert.deepEqual(shortcut("thisQuarter",today,first), {from:"2024-01-01",to:today});
  assert.equal(referencePeriod(last,"none"),null);
  assert.deepEqual(referencePeriod(last,"custom",last),last);
});

test("the library provides a sortable table, editable fields, and a keyboard command", async () => {
  const page=await mount("en-US");
  try {
    const section=page.element.querySelector("[data-library]")!;
    assert.ok(section.querySelector("textarea"));
    assert.ok(section.querySelector("[role=combobox]"));
    assert.ok(section.querySelector("[role=radio]"));
    const count=section.querySelector("th:last-child")!;
    await click(count.querySelector("button"));
    assert.equal(count.getAttribute("aria-sort"),"descending");
    await click(count.querySelector("button"));
    assert.equal(count.getAttribute("aria-sort"),"ascending");
    assert.equal(section.querySelector("tbody td:last-child")?.textContent,"67");
    assert.ok(section.textContent?.includes("⌘K"));
  } finally { await page.close(); }
});

test("the topic dashboard preserves repeated filters, custom comparisons and calendar boundaries", async () => {
  const { dashboardParams, readSelection, selectionParams } = await import("../components/signal-v2/topic-filters");
  const query = new URLSearchParams("desde=2024-03-01&hasta=2024-03-02&red=Web&red=News&pais=MX&pais=CA&idioma=es&autor=A%26B&paso=1");
  const current = readSelection(query, "2026-12-13");
  assert.equal(dashboardParams(current).get("inicioRef"), "2024-02-28");
  assert.equal(dashboardParams(current).get("finRef"), "2024-02-29");
  assert.deepEqual(readSelection(selectionParams(current), "2026-12-13"), current);
  assert.equal(dashboardParams({ ...current, comparison: "none" }).has("inicioRef"), false);
  const custom = { ...current, comparison: "custom" as const, custom: { from: "2023-01-01", to: "2023-01-10" } };
  assert.deepEqual(readSelection(selectionParams(custom), "2026-12-13"), custom);
});

test("the actual dashboard requests one overview, honors a shared group and clears it on denial", async () => {
  const { TopicDashboardPage } = await import("../components/signal-v2/TopicDashboardPage");
  const saved = globalThis.fetch;
  const calls:URL[] = [];
  const name={en:"Delivery",es:"Entrega"}, current={mentions:3,interactions:10,networks:[{name:"Web",value:3,daily:[]}],share:1,daily:[]};
  const topic={key:"t"+"a".repeat(32),name,description:{en:"Synthetic description",es:"Descripción ficticia"},current,previous:null};
  const group={name,key:"g"+"a".repeat(32),topics:[topic],current,previous:null};
  const other={...group,key:"g"+"b".repeat(32),topics:[{...topic,key:"t"+"b".repeat(32)}]};
  const payload={last:"2025-12-01",groups:[other,group],current,previous:null,more:false,editable:false,options:{networks:["Web"],countries:[],languages:[]},mentions:[]};
  const element = document.createElement("div");
  document.body.appendChild(element);
  const root=createRoot(element);
  const messages=JSON.parse(readFileSync(path.resolve(SRC,"../messages/en-US.json"),"utf8"));
  const priorWidth=browser.innerWidth,priorPath=browser.location.href;
  try {
    browser.happyDOM.setInnerWidth(1440);
    browser.history.replaceState(null,"","/brands/test/listening/topics?red=Web&comparar=none&grupo="+group.key);
    globalThis.fetch=async url=>{
      calls.push(new URL(String(url),browser.location.href));
      return calls.length>1?Response.json({error:"private-error"},{status:403}):Response.json({...payload,preview:{topic,more:false,mentions:[]}});
    };
    await act(async()=>root.render(createElement(AppRouterContext.Provider,{value:router},createElement(NextIntlClientProvider,
      {locale:"en-US",messages,timeZone:"UTC"} as React.ComponentProps<typeof NextIntlClientProvider>,
      createElement(TopicDashboardPage,{brandName:"Demo",workspaceId:"synthetic",timezone:"UTC",mentionsPath:"/brands/test/listening/mentions"})))));
    assert.equal(calls.length,1);
    assert.equal(calls[0]?.searchParams.get("red"),"Web");
    assert.equal(calls[0]?.searchParams.get("preview"),group.key);
    assert.equal(calls[0]?.searchParams.get("sort"),"engagement");
    assert.equal(calls[0]?.searchParams.get("auto"),"1");
    assert.match(element.textContent??"",/Data through Dec 1/u);
    assert.match(element.querySelector("[data-detail] a")?.getAttribute("href")??"",/hasta=2025-12-01/u);
    assert.match(element.textContent??"",/Synthetic description/u);
    assert.equal(element.querySelector('[aria-haspopup="menu"]'),null);
    assert.equal(element.querySelector("[data-detail] a")?.getAttribute("href")?.includes("red=Web"),true);
    await act(async()=>{
      browser.history.replaceState(null,"","?red=News&desde=2025-12-10&hasta=2025-12-11");
      browser.dispatchEvent(new browser.PopStateEvent("popstate"));
    });
    assert.equal(calls.length,2);
    assert.equal(calls[1]?.searchParams.has("auto"),false);
    assert.equal(calls[1]?.searchParams.get("hasta"),"2025-12-11");
    assert.ok(element.querySelector('[role="alert"]'));
    assert.doesNotMatch(element.textContent??"",/private-error|Synthetic description/u);
  } finally {
    await act(async()=>root.unmount());element.remove();
    globalThis.fetch=saved;browser.happyDOM.setInnerWidth(priorWidth);browser.history.replaceState(null,"",priorPath);
  }
});

test("evidence actions only target an editable excerpt and never follow its source link", async () => {
  const { UiEvidence } = await import("../components/ui/UiAnalytics");
  const element = document.createElement("div");
  document.body.appendChild(element);
  const root = createRoot(element);
  const messages = JSON.parse(readFileSync(path.resolve(SRC, "../messages/en-US.json"), "utf8"));
  const editKey = "m" + "a".repeat(32);
  const otherKey = "m" + "b".repeat(32);
  const edits: string[] = [];
  const draw = async (editable: boolean) => {
    const quote = { text: "Example", url: "https://example.invalid/", published: "2026-12-12", platform: "Web", author: null, interactions: 2 };
    const props: React.ComponentProps<typeof UiEvidence> = {
      data: { editable, more: false, mentions: [quote, { ...quote, editKey }, { ...quote, editKey:otherKey }] },
      sort: "recent", timezone: "UTC", href: "/ui", change() {}, total:3, offset:0, changePage() {}, canMove: true,
      correct(action, item) { edits.push(action + "-" + item.editKey); },
    };
    await act(async () => root.render(createElement(AppRouterContext.Provider, { value: router },
      createElement(NextIntlClientProvider, { locale: "en-US", messages, timeZone: "UTC" } as React.ComponentProps<typeof NextIntlClientProvider>,
        createElement(UiEvidence, props)))));
  };
  try {
    const menus = () => element.querySelectorAll("[data-excerpt-menu] button");
    await draw(true);
    assert.equal(menus().length, 2);
    assert.equal(element.querySelector("a button"), null);
    assert.ok(!element.innerHTML.includes(editKey));
    assert.deepEqual(edits, []);
    const select = async (index:number, label:string) => {
      await click(menus()[index]);
      const option = [...document.querySelectorAll('[role="menuitem"]')].find(el=>el.textContent===label);
      await click(option);
    };
    await select(1,"Move mention");
    assert.deepEqual(edits, ["move-"+otherKey]);
    await select(0,"Remove from topic");
    assert.deepEqual(edits, ["move-"+otherKey,"remove-"+editKey]);
    await draw(false);
    assert.equal(menus().length, 0);
  } finally {
    await act(async () => root.unmount());
    element.remove();
  }
});

test("period separators are stable across Node ICU and browser locale data", async () => {
  const { formatPeriod } = await import("../components/ui/UiPeriod");
  const september={from:"2026-09-01",to:"2026-09-30"};
  assert.equal(formatPeriod(september,"es-MX"),"1–30 sep 2026");
  assert.equal(formatPeriod(september,"en-US"),"Sep 1–30, 2026");
  for(const locale of ["es-MX","en-US"]) {
    const text=formatPeriod({from:"2026-11-02",to:"2026-12-01"},locale);
    assert.doesNotMatch(text,/[^\S ]/u);
    assert.match(text,/2026/u);
  }
});

import { measureMomentum, momentumCaption } from "../components/ui/momentum";

test("the leading networks appear once and compare their own shares in both periods", async () => {
  const { UiLeadingNetwork } = await import("../components/ui/UiAnalytics");
  const { renderToStaticMarkup } = await import("react-dom/server");
  Object.assign(globalThis, { React });
  const volume = (n: number, x: number) => ({
    mentions: n, interactions: 0, daily: [], share: 1,
    networks: [{ name: "x", value: x, daily: [] }, { name: "web", value: n - x, daily: [] }]
      .sort((a, b) => b.value - a.value)
  });
  for (const locale of ["es-MX","en-US"]) {
    const messages = JSON.parse(readFileSync(path.resolve("messages", locale + ".json"),"utf8"));
    const render = (previous: ReturnType<typeof volume> | null) => renderToStaticMarkup(
      <NextIntlClientProvider messages={messages} locale={locale} timeZone="UTC">
        <UiLeadingNetwork data={{current:volume(1000,741),previous}} period="2026" />
      </NextIntlClientProvider>);
    const html = render(volume(1000,150));
    assert.equal(html.match(/ui-source-icon/gu)?.length,2);
    const text = html.replace(/<svg[\s\S]*?<\/svg>/gu,"").replace(/<[^>]*>/gu,"");
    assert.equal(text.split("X").length,2);
    assert.match(text,/59[.,]1/u);
    assert.doesNotMatch(render(volume(0,0)),/59[.,]1/u);
    assert.doesNotMatch(render(null),/—/u);
  }
});

test("momentum compares growth factors and uses the median of eligible topics, including zero",()=>{
 const pair=(name:string,n:number,b:number,rate:number)=>({name,current:{mentions:n,interactions:n*rate},previous:{mentions:b,interactions:0}});
 const total=pair("",200,100,0);
 const m=measureMomentum(total,[pair("a",80,20,3),pair("b",30,20,1),pair("c",21,20,0),pair("d",19,21,900),pair("e",100,19,900)]);
 assert.deepEqual(m.smallIndices,[3,4]);
 const missing={...pair("f",100,30,2),previous:null};
 const threshold=measureMomentum(total,[pair("a",20,20,0),pair("b",19,20,0),missing]);
 assert.deepEqual(threshold.smallIndices,[1,2],"a zero median does not turn eligible topics into small ones");
 assert.deepEqual(measureMomentum({...total,previous:null},[missing]).smallIndices,[]);
 const many=Array.from({length:49},(_,i)=>pair("Topic "+i,i<27?19:20,20,2));
 const scale=measureMomentum(total,many);
 assert.deepEqual(scale.smallIndices.map(i=>many[i]!.name),many.slice(0,27).map(x=>x.name));
 assert.equal(scale.points.length,22);
 assert.deepEqual(m.points.map(p=>p.resonance),[3,1,0]);
 assert.equal(m.points[0]!.growth,2);
 assert.equal(momentumCaption(m.points[0]!,"en-US"),"×2 · +200%");
 const even=measureMomentum(total,[pair("a",20,20,3),pair("b",20,20,1)]);
 assert.equal(even.points[1]!.resonance,.5);
 assert.equal(measureMomentum({...total,previous:null},[total]).available,false);
 assert.equal(measureMomentum(total,[total]).available,false);
});

test("listening keeps only civil dates across modules, including leap days and all-time bounds",async()=>{
  const {lastMonthThrough,listeningPeriod,defaultListeningRange}=await import("./navigation/listening-period");
  const {requestedPeriod}=await import("../components/signal-v2/topic-filters");
  const {listeningLabel}=await import("../components/ui/UiPeriod");
  assert.deepEqual(lastMonthThrough("2024-03-01"),{start:"2024-02-01",end:"2024-03-01"});
  const month=lastMonthThrough("2026-11-29");
  assert.equal(defaultListeningRange({mention:"older"},"2026-11-29"),null);
  assert.deepEqual(defaultListeningRange({},"2026-11-29"),month);
  assert.deepEqual(defaultListeningRange({view:"all_conversations"},"2026-11-29"),month);
  assert.deepEqual(month,{start:"2026-10-31",end:"2026-11-29"});
  for(const query of ["desde=2026-10-31&hasta=2026-11-29&topico=x","date_from=2026-10-31&date_to=2026-11-29&country=AA","start=2026-10-31&end=2026-11-29&cursor=x"]){
    const p=new URLSearchParams(query);
    assert.deepEqual(listeningPeriod(p,"2026-12-01"),month);
    assert.match(listeningLabel(requestedPeriod(p)!,"es-MX","30 días"),/^30 días · 31 oct.*29 nov/u);
    assert.match(listeningLabel(requestedPeriod(p)!,"en-US","30 days"),/^30 days · Oct 31/u);
  }
  assert.deepEqual(listeningPeriod(new URLSearchParams("start=2020-01-01&end=2026-11-29"),month.end),{...month,start:"2020-01-01"});
});

test("the current study stays open through approval and publication preparation", async () => {
  const {canOpenStudyReview}=await import("./data/admin-report-states");
  for (const status of ["needs_review","approved_by_im","approved_by_kam"] as const) assert.ok(canOpenStudyReview(status));
  for (const status of ["running","failed","cancelled",null] as const) assert.ok(!canOpenStudyReview(status));
});

for (const locale of ["es-MX","en-US"]) test(locale + ": visible brand labels use the navigation glossary", () => {
  const d = JSON.parse(readFileSync(path.resolve(SRC, "../messages",locale + ".json"),"utf8"));
  const {settings, reports, corpusSummary} = d.AdminWorkspace;
  assert.equal(reports.title,d.App.nav.brand["deliverables-manage"]);
  const copy = (data:unknown):string => typeof data === "string" ? data :
    data && typeof data === "object" ? Object.values(data).map(copy).join("\n") : "";
  assert.doesNotMatch(copy([settings,reports,corpusSummary.openSignal,d.SignalV2.workspaceTopics.workspaceTimezone,
    d.SignalV2.search.placeholder,d.SignalV2.mentions.native.allContent,d.BrandOs.form.slug]),
    /workspace|^slug$|compatibility corpora|corpora? de compatibilidad|report key|primary[- ]brand coverage|cobertura primary|llm-processing|server-owned|gobernada|governed population|corridas en review|buscar en signal|search in signal|monitoreo y tópicos|monitoring and topics/imu);
});

test("team sections never construct private children or pass them through hydration for a client", async () => {
  const {UiTeamOnly} = await import("../components/ui/UiProcess");
  let reads=0;
  const client=UiTeamOnly({audience:"client",label:"Team only",children:()=>{
    reads++;
    return <span>{JSON.stringify({cost:7,prompt:"private",run_id:"private"})}</span>;
  }});
  assert.equal(reads,0);
  assert.equal(JSON.stringify(client),"null");
  assert.equal(previewMarkup(client),"");
});

test("an agent's message is read for paragraphs, lists and bold, and for nothing else", async () => {
  const { renderToStaticMarkup } = await import("react-dom/server");
  const said = "I read the brand as a chain.\n\n**What I proposed**\n- **Industry:** Retail.\n- Competitors: One, Two\n\nSee <b>this</b> [link](https://example.test) and ![x](y).\n# Not a heading";
  const html = renderToStaticMarkup(<UiMessage author="agent" name="Noisia">{said}</UiMessage>);
  assert.match(html, /<span class="ui-message__paragraph">I read the brand as a chain\.<\/span>/u);
  assert.match(html, /<span class="ui-message__paragraph"><strong>What I proposed<\/strong><\/span>/u);
  assert.match(html, /<ul class="ui-message__list"><li><strong>Industry:<\/strong> Retail\.<\/li><li>Competitors: One, Two<\/li><\/ul>/u);
  assert.equal(html.includes("**") || html.includes("- "), false, "no mark is left showing");
  // Markup, links, images and headings a model writes stay text: nothing of its own is drawn.
  assert.match(html, /&lt;b&gt;this&lt;\/b&gt; \[link\]\(https:\/\/example\.test\) and !\[x\]\(y\)\.\n# Not a heading/u);
  assert.equal(/<(a|img|h[1-6]|b)[ >]/u.test(html), false);
  // What a person said is shown exactly as written.
  const person = renderToStaticMarkup(<UiMessage author="person">{"**mine** - not a list"}</UiMessage>);
  assert.match(person, />\*\*mine\*\* - not a list</u);
});

test("UiTable keeps summary cells on each row and only marks continuation rows", () => {
  const window = new Window();
  const doc = window.document;
  doc.body.innerHTML = previewMarkup(<UiTable label="Spaces"
    columns={[{label:"Space"}, {label:"Version", detail:true, flexible:true}, {label:"State", summary:true}]}
    rows={[{key:"a", onOpen:()=>{}, cells:["A", "V1", "Ready"]},
      {key:"b", continuation:true, cells:["B", "V2", "Reading"]}]}/>);
  assert.equal(doc.querySelectorAll("tbody tr[data-continuation]").length, 1);
  assert.equal(doc.querySelector("tr[data-continuation] th")?.textContent, "B");
  assert.deepEqual(Array.from(doc.querySelectorAll("td[data-summary] div"), cell => cell.textContent), ["Ready","Reading"]);
  assert.equal(doc.querySelectorAll("td[data-flexible]").length, 2);
  assert.equal(doc.querySelectorAll("td[data-detail]").length, 1);
  assert.equal(doc.querySelector("td[data-detail] div")?.textContent, "V1");
  return window.happyDOM.close();
});

test("UiPage preserves each content measure and leaves the default index full width", () => {
  const window = new Window();
  const doc = window.document;
  for (const measure of [undefined, "form", "settings", "review", "conversation"] as const) {
    doc.body.innerHTML = previewMarkup(<UiPage title="Page" measure={measure}>Body</UiPage>);
    assert.equal(doc.querySelector("[data-ui-page]")?.getAttribute("data-measure"), measure ?? null);
  }
  return window.happyDOM.close();
});

test("both languages name draft and retired brands and team states", () => {
  for (const locale of ["es-MX", "en-US"]) {
    const translations = JSON.parse(readFileSync(path.resolve(SRC, `../messages/${locale}.json`), "utf8"));
    for (const key of ["draft","retired"]) {
      assert.ok(translations.Brands.filters[key]?.trim());
      assert.ok(translations.Team.status[key]?.trim());
    }
  }
});

test("all conversations stays on the unavailable mentions page if the calendar is rebuilding", async () => {
  const {initialListeningCalendar}=await import("./navigation/listening-period");
  for(const code of ["workspace_topics_rebuilding","workspace_mentions_scope_changed"]){
    const unavailable=async()=>{throw Object.assign(new Error(),{code,status:503});};
    assert.deepEqual(await initialListeningCalendar("mentions","all_conversations",unavailable),
      {calendar:null,mentionsUnavailable:true});
    assert.deepEqual(await initialListeningCalendar("mentions",undefined,unavailable),
      {calendar:null,mentionsUnavailable:false});
    await assert.rejects(initialListeningCalendar("monitoring","all_conversations",unavailable));
  }
  const dates={date_from:"2026-11-01",date_to:"2026-12-15"};
  assert.deepEqual(await initialListeningCalendar("mentions","all_conversations",async()=>dates),
    {calendar:dates,mentionsUnavailable:false});
  await assert.rejects(initialListeningCalendar("mentions","all_conversations",async()=>{throw Error("unrelated");}));
});

test("the shared title no longer needs either legacy title line", () => {
  for (const file of ["workspace-shell.css", "signal-v2/signal-v2.css"]) {
    assert.equal(/workspace-header__title-line|signal-v2-title-line/.test(readFileSync(path.join(SRC,"app",file),"utf8")),false);
  }
});

test("the calendar starts on Monday in es-MX and Sunday in en-US", async () => {
  const {UiPeriodCalendar} = await import("../components/ui/UiPeriod");
  for (const [locale, day] of [["es-MX","lunes"],["en-US","Sunday"]] as const) {
    const date = new Date(2026,10,1);
    const markup = previewMarkup(<NextIntlClientProvider locale={locale} timeZone="UTC" messages={{}}>
      <UiPeriodCalendar phone range={{from:date}} month={date} setMonth={()=>{}} onSelect={()=>{}}/>
    </NextIntlClientProvider>);
    assert.equal(markup.match(/<th\b[^>]*aria-label="([^"]+)"/)?.[1],day);
  }
});

test("period actions stay at the bottom of a scrolling picker", async () => {
  const {UiPeriodActions} = await import("../components/ui/UiPeriod");
  const html = previewMarkup(<UiPeriodActions inset>Apply</UiPeriodActions>);
  assert.match(html, /tw:sticky/);
  assert.match(html, /tw:bottom-0/);
});

test("current finding rows remain highlighted without styling ordinary buttons as rows", async () => {
  const { UiButton } = await import("../components/ui/UiButton");
  const doc = new Window().document;
  doc.body.innerHTML = previewMarkup(<><UiButton row aria-current="true">One</UiButton>
    <UiButton aria-current="true">Two</UiButton></>);
  const [row, button] = doc.querySelectorAll("button");
  const current = "tw:aria-[current=true]:bg-secondary";
  assert.equal(row?.classList.contains(current), true);
  assert.equal(button?.classList.contains(current), false);
});

test("a long directory links the row heading and uses the page for vertical scrolling", () => {
  const doc = new Window().document;
  const rows = Array.from({ length: 40 }, (_, i) => ({
    key: String(i), href: "/clients/org-" + i, cells: ["Client " + i, i],
  }));
  doc.body.innerHTML = previewMarkup(<UiTable label="Clients"
    columns={[{ label: "Client" }, { label: "Brands", numeric: true }]} rows={rows} />);
  assert.equal(doc.querySelectorAll("tbody th a").length, 40);
  assert.equal(doc.querySelector("tbody th a")?.getAttribute("href"), "/clients/org-0");
  assert.equal(doc.querySelector("tbody th a")?.textContent, "Client 0");
  assert.equal(doc.querySelectorAll("td[data-numeric=true]").length, 40);
  assert.equal(doc.querySelector("table")?.parentElement?.getAttribute("data-ui-scroll"), "x");
});

test("the reading list switches to its detail panel at the shared detail breakpoint", () => {
  const hook = readFileSync(path.join(UI, "useUiIndexSelection.ts"), "utf8");
  assert.match(hook, /tokens\.breakpoint\.detail/);
  const css = readFileSync(path.join(UI, "ui.css"), "utf8");
  assert.ok(css.split("@media (min-width: " + uiTokens.breakpoint.detail + ")")
    .slice(1).some(block => block.split("@media")[0]!.includes(".ui-reading-list")));
});

test("all desktop detail media queries follow token changes, including ranges", async () => {
  const build = path.resolve(SRC, "../../../packages/ui-tokens/build.mjs");
  const { detailMedia } = await import(build) as {detailMedia: (css:string, tokens:typeof uiTokens) => string};
  const css = readFileSync(path.join(UI, "ui.css"), "utf8");
  assert.equal(detailMedia(css, uiTokens), css, "regenerate Studio breakpoints");
  const changed = detailMedia(css, {...uiTokens, breakpoint:{...uiTokens.breakpoint,detail:"1501px"}});
  assert.ok(changed.includes("@media (min-width: 1501px)"));
  assert.ok(!changed.split("\n").some(line=>line.includes("@media") && line.includes(uiTokens.breakpoint.detail)));
});

test("the main task precedes its context in keyboard and reading order", async () => {
  const { UiSplit, UiFormGrid } = await import("../components/ui/UiSheet");
  const doc = new Window().document;
  doc.body.innerHTML = previewMarkup(<UiSplit shown="both" aside="Progress"
    main={<UiFormGrid cards>Searches</UiFormGrid>} />);
  const split = doc.querySelector(".ui-split");
  assert.equal(split?.firstElementChild?.textContent, "Searches");
  assert.equal(split?.querySelectorAll(".ui-form-grid--cards").length, 1);
  assert.equal(split?.textContent, "SearchesProgress");
});

test("a segmented field exposes every translated choice and preserves the stored value", async () => {
  const { UiSelectField } = await import("../components/ui/primitives/inputs");
  const doc = new Window().document;
  doc.body.innerHTML = previewMarkup(<UiSelectField segmented label="Edition language" value="en-US"
    options={[{ value: "es-MX", label: "Español" }, { value: "en-US", label: "English" }]} />);
  assert.equal(doc.querySelectorAll('[role=radio]').length, 2);
  assert.equal(doc.querySelector('[role=radio][aria-checked=true]')?.textContent, "English");
  assert.equal(doc.querySelector('[role=radiogroup]')?.getAttribute("aria-label"), "Edition language");
  assert.equal(doc.querySelector('[role=combobox]'), null);
});

test("the gallery preserves complete metadata on compact table cells", async () => {
  const { UiTableText } = await import("../components/ui");
  const value = "A long author name that will not fit in a metadata column";
  const doc = new Window().document;
  doc.body.innerHTML = previewMarkup(<UiTableText value={value} />);
  assert.equal(doc.querySelector("[title]")?.getAttribute("title"), value);
  assert.equal(doc.body.textContent, value);
  assert.match(readFileSync(path.join(UI, "UiGallery.tsx"), "utf8"), /<UiTableText /);
});
