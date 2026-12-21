import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import test from "node:test";
import { Window } from "happy-dom";
import React, { act } from "react";
import { NextIntlClientProvider } from "next-intl";

const browser = new Window({ url: "https://studio.example.test/go/brand/demo/brand-os" });
Object.assign(globalThis, {
  document: browser.document, window: browser, self: browser, navigator: browser.navigator,
  Element: browser.Element, Node: browser.Node, MutationObserver: browser.MutationObserver,
  HTMLButtonElement: browser.HTMLButtonElement, ShadowRoot: browser.ShadowRoot,
  getComputedStyle: browser.getComputedStyle.bind(browser), requestAnimationFrame: browser.requestAnimationFrame.bind(browser),
  cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser), ResizeObserver: browser.ResizeObserver,
  FormData: browser.FormData, HTMLElement: browser.HTMLElement, React, IS_REACT_ACT_ENVIRONMENT: true
});
const { createRoot } = await import("react-dom/client");
const { AppRouterContext } = createRequire(import.meta.url)("next/dist/shared/lib/app-router-context.shared-runtime");
const { BrandEditForm } = await import("../components/brands/BrandEditForm");
const messages = JSON.parse(await readFile(new URL("../../messages/es-MX.json", import.meta.url), "utf8"));
const styles = document.createElement("style");
styles.textContent = await readFile(new URL("../components/ui/ui.css", import.meta.url), "utf8");
document.head.appendChild(styles);
const brand = { id: "demo", organizationId: "org", name: "Demo", slug: "demo", displayName: null, industry: null,
  industrySub: null, countries: ["MX"], description: null, brandSeedHandles: [], status: "active", timezone: "UTC" };

for (const mode of ["pointer", "keyboard", "client", "rejected"] as const) {
  test(`editing Brand OS settles without unmounting and submits the chosen status (${mode})`, async t => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    t.after(async () => { await act(async () => root.unmount()); host.remove(); });
    const destinations: string[] = [];
    const router = { push: (path: string) => destinations.push(path), refresh() {} };
    const requests: Record<string, unknown>[] = [];
    let answer!: (response: Response) => void;
    t.mock.method(globalThis, "fetch", (url: string, init: RequestInit) => {
      assert.equal(url, "/api/brands/demo");
      assert.equal(init.method, "PATCH");
      requests.push(JSON.parse(String(init.body)));
      return new Promise<Response>(resolve => { answer = resolve; });
    });
    await act(async () => root.render(<AppRouterContext.Provider value={router}>
      <NextIntlClientProvider locale="es-MX" messages={messages} timeZone="UTC">
        <BrandEditForm brand={brand} organizations={[{ id: "org", name: "Org" }]}
          clientContext={mode === "client" ? { workspaceSlug: "demo", organizationName: "Org" } : undefined} />
      </NextIntlClientProvider>
    </AppRouterContext.Provider>));
    const submit = host.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    const status = host.querySelector<HTMLInputElement>('input[name="status"]');
    if (mode === "client") {
      assert.equal(status, null);
      const countries = host.querySelector<HTMLInputElement>('input[name="countries"]')!;
      assert.equal(countries.value, "MX");
      const search = countries.parentElement!.querySelector<HTMLInputElement>('[role="combobox"]')!;
      await act(async () => search.focus());
      const global = host.querySelector<HTMLElement>('[role="option"]')!;
      assert.equal(global.textContent, "Global");
      await act(async () => global.click());
      assert.equal(countries.value, "");
      assert.ok(search.placeholder.includes("Global"));
    }
    if (mode === "pointer" || mode === "keyboard") {
      assert.ok(status);
      const trigger = status.closest(".ui-field")!.querySelector<HTMLButtonElement>('button[role="combobox"]')!;
      await act(async () => trigger.click());
      if (mode === "pointer") {
        const popup = browser.document.querySelector('[role="listbox"]')!;
        assert.ok(popup, "a pointer opens the list of states");
        const option = [...document.querySelectorAll<HTMLElement>('[role="option"]')]
          .find(el => el.textContent?.includes(messages.BrandEdit.archived))!;
        const label = option.querySelector<HTMLElement>("span") ?? option;
        for (const type of ["pointerdown", "pointerup", "click"]) {
          await act(async () => {
            label.dispatchEvent(new browser.PointerEvent(type, { bubbles: true, cancelable: true }) as unknown as Event);
          });
        }
      } else {
        for (const key of ["End", "Enter"]) await act(async () => {
          const current = document.activeElement;
          assert.equal(current?.getAttribute("role"), "option");
          for (const type of ["keydown","keyup"]) current!.dispatchEvent(new browser.KeyboardEvent(type, { key, code:key, bubbles: true, cancelable: true }) as unknown as Event);
        });
      }
      assert.equal(status.value, "archived");
      assert.ok(trigger.textContent?.includes(messages.BrandEdit.archived));
    }
    await act(async () => {
      host.querySelector("form")!.dispatchEvent(new browser.Event("submit", { bubbles: true, cancelable: true }) as unknown as Event);
    });
    assert.equal(requests.length, 1);
    assert.deepEqual(requests[0]!.countries, mode === "client" ? [] : ["MX"]);
    assert.equal(requests[0]!.status, mode === "client" ? undefined : mode === "rejected" ? "active" : "archived");
    assert.ok(submit.disabled && submit.textContent?.includes(messages.BrandEdit.saving));
    await act(async () => answer(Response.json({ data: {} }, { status: mode === "rejected" ? 403 : 200 })));
    assert.equal(submit.disabled, false);
    assert.ok(submit.textContent?.includes(messages.BrandEdit.save));
    assert.deepEqual(destinations, mode === "rejected" ? [] :
      [mode === "client" ? "/signal/demo/manage/brand-os" : "/go/brand/demo"]);
  });
}

test("the brand profile says things once and explains its two odd fields", async t => {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  t.after(async () => { await act(async () => root.unmount()); host.remove(); });
  const router = { push() {}, refresh() {} };
  await act(async () => root.render(<AppRouterContext.Provider value={router as never}>
    <NextIntlClientProvider locale="es-MX" messages={messages} timeZone="UTC">
      <BrandEditForm brand={brand} organizations={[{ id: "org", name: "Org" }]} />
    </NextIntlClientProvider>
  </AppRouterContext.Provider>));
  const text = host.textContent ?? "";
  // The page is already called the brand's profile: its first block does not say it again, nor "edit".
  assert.ok(!text.includes(messages.BrandOs.form.identityEyebrow));
  assert.ok(!text.includes("Editar identidad"));
  assert.ok(text.includes(messages.BrandEdit.formTitle));
  assert.equal(messages.BrandEdit.relationsEyebrow, undefined);
  // The visible name says when to fill it in; the address says what it is and what changing it does.
  const hintOf = (name: string) => host.querySelector(`input[name="${name}"]`)!.closest(".ui-field")!.textContent ?? "";
  assert.ok(hintOf("display_name").includes(messages.BrandEdit.displayNameHint));
  assert.ok(hintOf("slug").includes("Los enlaces de esta marca usan /brands/demo."));
});

test("a field keeps its own height beside a taller neighbour", async () => {
  const css = await readFile(new URL("../components/ui/ui.css", import.meta.url), "utf8");
  assert.match(css, /\.ui-field \{[^}]*align-content: start;[^}]*\}/u);
});
