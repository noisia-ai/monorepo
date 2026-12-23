import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import React, { act } from "react";
import { Window } from "happy-dom";
import { NextIntlClientProvider } from "next-intl";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";

const browser = new Window({ url: "https://studio.example.test/brands/synthetic/briefs/one" });
Object.assign(globalThis, { window: browser, self: browser, document: browser.document, navigator: browser.navigator,
  Element:browser.Element,Node:browser.Node,requestAnimationFrame:browser.requestAnimationFrame.bind(browser),cancelAnimationFrame:browser.cancelAnimationFrame.bind(browser),
  ResizeObserver:browser.ResizeObserver,getComputedStyle:browser.getComputedStyle.bind(browser),HTMLElement: browser.HTMLElement, React, IS_REACT_ACT_ENVIRONMENT: true });
// React decides how it listens to typing when its DOM code is first loaded: it is loaded after the page exists, or a
// typed character would never reach a field.
const { createRoot } = await import("react-dom/client");
const { BriefEditor } = await import("../../components/engagements/BriefEditor");
const { BRIEF_TEMPLATES } = await import("./brief-templates");

const template = BRIEF_TEMPLATES[0]!;
// Three text answers the agent proposed. The third has no quote behind it.
const [first, second, third] = template.sections.flatMap((section) => section.fields).filter((field) => field.kind === "text");
const router = { back() {}, forward() {}, prefetch: async () => {}, push() {}, refresh() {}, replace() {} } as never;
type Sent = { answers: Record<string, string | string[]>; field_sources: Record<string, { by: string; verified?: boolean }> };

async function mount(locale: "en-US" | "es-MX", status = 200) {
  assert.ok(first && second && third);
  const messages = JSON.parse(await readFile(new URL(`../../../messages/${locale}.json`, import.meta.url), "utf8"));
  const sent: Sent[] = [];
  let answer = status;
  globalThis.fetch = (async (_url: string, init: { body: string }) => {
    sent.push(JSON.parse(init.body));
    return answer === 200 ? Response.json({ data: { revision: sent.length + 1, title: "Synthetic brief" } }) : Response.json({}, { status: answer });
  }) as never;
  const element = document.createElement("div");
  document.body.appendChild(element);
  const root = createRoot(element);
  // A text the screen asks for and the language does not have fails the test instead of showing a key.
  await act(async () => root.render(
    <AppRouterContext.Provider value={router}>
      <NextIntlClientProvider locale={locale} messages={messages} onError={(error) => { throw error; }} timeZone="UTC">
        <BriefEditor template={template} revision={1} approvedRevision={null} brandId="brand" engagementId="one" status="draft" title="Synthetic brief"
          answers={{ [first.key]: "First answer", [second.key]: "Second answer", [third.key]: "Unbacked answer" }}
          fieldSources={{ [first.key]: { by: "agent", quote: "a quote" }, [second.key]: { by: "agent", verified: true },
            [third.key]: { by: "agent", verified: false } }} />
      </NextIntlClientProvider>
    </AppRouterContext.Provider>));
  const press = async (found: Element | null | undefined) => {
    assert.ok(found);
    await act(async () => { found.dispatchEvent(new browser.MouseEvent("click", { bubbles: true, cancelable: true }) as unknown as Event); });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 10)); });
  };
  const button = (text: string) => [...element.querySelectorAll("button")].find((item) => item.textContent === text);
  return { button, element, messages, press, sent, t: messages.Engagements.editor, answers: (next: number) => { answer = next; },
    unmount: async () => { await act(async () => root.unmount()); element.remove(); } };
}

for (const locale of ["en-US", "es-MX"] as const) {
  test(`${locale}: accepting together takes only the proposals a quote backs`, async () => {
    const page = await mount(locale);
    try {
      const together = page.t.acceptVerified.replace("{n}", "2");
      assert.ok(page.element.textContent?.includes(page.t.agentUnverified));
      await page.press(page.button(together));
      assert.equal(page.sent.length, 1);
      const sources = page.sent[0]!.field_sources;
      assert.deepEqual([sources[first!.key]!.by, sources[second!.key]!.by], ["human", "human"]);
      // The unbacked proposal is still the agent's, still unverified, and still asks for a person's call.
      assert.deepEqual(sources[third!.key], { by: "agent", verified: false });
      assert.equal(page.sent[0]!.answers[third!.key], "Unbacked answer");
      assert.equal(page.button(together), undefined);
      assert.ok(page.button(page.t.accept));
    } finally { await page.unmount(); }
  });

  test(`${locale}: a section can be left without saving, also after the server refuses it`, async () => {
    const page = await mount(locale, 409);
    try {
      const pencil = [...page.element.querySelectorAll("button")].find((item) => item.getAttribute("aria-label")?.startsWith(page.t.editSection + " · "
        + page.messages.Briefs.fields[first!.key].label));
      await page.press(pencil);
      // The field is found by what it holds: other controls of the section have inputs of their own.
      const box = [...page.element.querySelectorAll("textarea, input")].find((item) =>
        (item as unknown as { value: string }).value === "First answer") as unknown as { value: string } & Element;
      assert.ok(box);
      await act(async () => {
        const proto = box.tagName === "TEXTAREA" ? browser.HTMLTextAreaElement.prototype : browser.HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(box, "Typed and not wanted");
        box.dispatchEvent(new browser.Event("input", { bubbles: true }) as unknown as Event);
      });
      await page.press(page.button(page.t.closeSection));
      // Refused: the section stays open with what was typed, and says why.
      assert.equal(page.sent.length, 1);
      assert.ok(page.element.textContent?.includes(page.t.conflict));
      assert.ok(page.button(page.t.closeSection));
      await page.press(page.button(page.t.cancel));
      // Cancelled: the section is closed, the saved answer and its proposal are back, and nothing else was sent.
      assert.equal(page.button(page.t.closeSection), undefined);
      assert.equal(page.element.querySelectorAll("input,textarea").length, 0);
      assert.ok(page.element.textContent?.includes("First answer"));
      assert.ok(!page.element.textContent?.includes("Typed and not wanted"));
      assert.equal(page.sent.length, 1);
      assert.ok(page.button(page.t.acceptVerified.replace("{n}", "2")));
      // Someone else saved, so the page still has to be reloaded: that notice stays.
      assert.ok(page.element.textContent?.includes(page.t.conflict));
    } finally { await page.unmount(); }
  });
}

test("a delayed refresh cannot discard unsent composer text", async () => {
  const { recoverBriefRefresh } = await import("../../components/engagements/BriefConversation");
  const here = "https://studio.example.test/brands/demo/briefs/one";
  let count = 0;
  const location = { href: here, reload: () => { count++; } };
  recoverBriefRefresh(here, location, "draft");
  recoverBriefRefresh(here, location, " ");
  recoverBriefRefresh(here + "?other", location, "");
  assert.equal(count, 0);
  recoverBriefRefresh(here, location, "");
  assert.equal(count, 1);
});

for (const locale of ["en-US","es-MX"] as const) test(locale + ": approval explains a rejected search term",async()=>{
  const page=await mount(locale,422);
  try{
    await page.press(page.button(page.messages.Engagements.chat.approve));
    assert.equal(page.sent.length,1);
    assert.match(page.element.textContent??"",locale==="en-US"?/keywords.*Instagram/i:/palabras clave.*Instagram/i);
  }finally{await page.unmount();}
});

test("the draft follows the server's approval priority even with prefilled answers", async () => {
  const { BriefConversation } = await import("../../components/engagements/BriefConversation");
  const messages = JSON.parse(await readFile(new URL("../../../messages/es-MX.json", import.meta.url), "utf8"));
  const element = document.createElement("div");
  const root = createRoot(element);
  assert.ok(first);
  const one = {...template,sections:[{key:template.sections[0]!.key,fields:[first]}]};
  try {
    for (const filled of [false,true]) {
      await act(async () => root.render(
        <AppRouterContext.Provider value={router}>
          <NextIntlClientProvider locale="es-MX" messages={messages} timeZone="UTC">
            <BriefConversation readyToApprove={filled} initial={[]} actions={null} subtitle="" template={one} revision={1}
              approvedRevision={null} brandId="brand" engagementId="one" status="draft" title="Brief"
              answers={{[first.key]:"Respuesta"}} fieldSources={{}} />
          </NextIntlClientProvider>
        </AppRouterContext.Provider>));
      const primary = Array.from(element.querySelectorAll(".ui-button--primary"), b=>b.textContent);
      assert.deepEqual(primary, [messages.Engagements.chat[filled ? "approve" : "send"]]);
    }
  } finally { await act(async () => root.unmount()); }
});
