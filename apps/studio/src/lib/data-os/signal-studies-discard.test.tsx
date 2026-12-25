import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { Window } from "happy-dom";
import { NextIntlClientProvider } from "next-intl";

const browser = new Window({ url: "https://studio.example.test/brands/synthetic/settings/topics" });
Object.assign(globalThis, { window: browser, self: browser, document: browser.document, navigator: browser.navigator,
  Element: browser.Element, Node: browser.Node, getComputedStyle: browser.getComputedStyle.bind(browser),
  ResizeObserver: browser.ResizeObserver, MutationObserver: browser.MutationObserver, HTMLElement: browser.HTMLElement, React, IS_REACT_ACT_ENVIRONMENT: true });
const { Studies } = await import("../../components/brands/Studies");
const { studyCanDiscardV1, studyControlBodyV1 } = await import("./signal-study-api");

const study = (id: string, status: string, more: Record<string, unknown>) => ({ id, name: `Estudio ${id}`, status, step: "created", spent_micro_usd: 110000,
  cap_micro_usd: 20000000, created_at: "2026-12-11T10:00:00.000Z", error_code: status === "failed" ? "study_run_failed" : null, methodology_key: "triggers_barriers",
  output: null, can_continue: null, can_cancel: false, can_discard: false, quote: null, ...more });

test("the row offers to set aside only the studies the server says can be, and acts on that study alone", async () => {
  assert.equal(studyCanDiscardV1({ can_discard: true }), true);
  // A list from a server that does not say it yet, or says no, offers nothing.
  assert.equal(studyCanDiscardV1({}), false);
  assert.equal(studyCanDiscardV1({ can_discard: false }), false);
  assert.equal(studyCanDiscardV1({ can_discard: null }), false);
  assert.deepEqual(studyControlBodyV1("discard"), { action: "discard" });

  const messages = JSON.parse(await readFile(new URL("../../../messages/es-MX.json", import.meta.url), "utf8"));
  let studies = [study("failed-retry", "failed", { can_continue: "retry", can_discard: true }), study("stopped", "canceled", { can_discard: true }),
    study("done", "completed", {}), study("old-server", "failed", { can_discard: undefined })];
  const sent: Array<{ url: string; body: Record<string, unknown> }> = [];
  let lists = 0;
  globalThis.fetch = (async (url: string, init?: { method?: string; body?: string }) => {
    if (init?.method === "POST") {
      sent.push({ url, body: JSON.parse(init.body ?? "{}") as Record<string, unknown> });
      // Set aside, the study no longer comes in the list.
      studies = studies.filter(item => !url.endsWith(`/${item.id}`));
      return Response.json({ contract_version: "signal-study-discarded-v1", study_id: url.split("/").pop(), discarded: true });
    }
    lists += 1;
    return Response.json({ contract_version: "signal-studies-v1", workspace_id: "00000000-0000-4000-8000-000000000003", can_edit: true, can_run: true, studies,
      promotions: [], last_completed: null });
  }) as never;
  const element = document.createElement("div");
  document.body.appendChild(element);
  const root = createRoot(element);
  await act(async () => {
    root.render(<NextIntlClientProvider locale="es-MX" messages={messages} timeZone="UTC">
      <Studies workspaceId="00000000-0000-4000-8000-000000000003" />
    </NextIntlClientProvider>);
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  const rows = () => [...element.querySelectorAll("tbody tr")] as unknown as Array<{ textContent: string | null; querySelectorAll(selector: string): Iterable<{ textContent: string | null; click(): void }> }>;
  const buttonsOf = (name: string) => [...rows().find(row => row.textContent?.includes(name))!.querySelectorAll("button")].map(button => button.textContent);
  // A failed study that can be tried again offers both; a canceled one only to be set aside; the rest do not offer it.
  assert.deepEqual(buttonsOf("Estudio failed-retry").filter(text => text === "Reintentar" || text === "Descartar"), ["Reintentar", "Descartar"]);
  assert.ok(buttonsOf("Estudio stopped").includes("Descartar"));
  assert.ok(!buttonsOf("Estudio done").includes("Descartar"));
  assert.ok(!buttonsOf("Estudio old-server").includes("Descartar"));
  // The screen says what setting aside does, so nobody takes it for deleting.
  assert.match(element.textContent ?? "", /No borra nada/u);
  const before = lists;
  const discard = [...rows().find(row => row.textContent?.includes("Estudio stopped"))!.querySelectorAll("button")].find(button => button.textContent === "Descartar")!;
  await act(async () => { discard.click(); await new Promise((resolve) => setTimeout(resolve, 20)); });
  assert.equal(sent.length, 1);
  assert.match(sent[0]!.url, /\/studies\/stopped$/u);
  assert.equal(sent[0]!.body.action, "discard");
  assert.equal(typeof sent[0]!.body.idempotency_key, "string");
  // The list is read again, and the study is gone from it; the others stay.
  assert.ok(lists > before);
  assert.equal(rows().some(row => row.textContent?.includes("Estudio stopped")), false);
  assert.equal(rows().some(row => row.textContent?.includes("Estudio failed-retry")), true);
  await act(async () => root.unmount());
  element.remove();
});

test("a reader who may not run studies is not offered to set one aside", async () => {
  const messages = JSON.parse(await readFile(new URL("../../../messages/es-MX.json", import.meta.url), "utf8"));
  globalThis.fetch = (async () => Response.json({ contract_version: "signal-studies-v1", workspace_id: "00000000-0000-4000-8000-000000000004", can_edit: false,
    can_run: false, studies: [study("stopped", "canceled", { can_discard: true })], promotions: [], last_completed: null })) as never;
  const element = document.createElement("div");
  document.body.appendChild(element);
  const root = createRoot(element);
  await act(async () => {
    root.render(<NextIntlClientProvider locale="es-MX" messages={messages} timeZone="UTC">
      <Studies workspaceId="00000000-0000-4000-8000-000000000004" />
    </NextIntlClientProvider>);
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  assert.match(element.textContent ?? "", /Estudio stopped/u);
  assert.equal(([...element.querySelectorAll("button")] as unknown as Array<{ textContent: string | null }>).some(button => button.textContent === "Descartar"), false);
  assert.doesNotMatch(element.textContent ?? "", /No borra nada/u);
  await act(async () => root.unmount());
  element.remove();
});

for (const mode of ["create", "runs"] as const) test("study "+mode+" explains when the plan pauses", async () => {
  const messages = JSON.parse(await readFile(new URL("../../../messages/es-MX.json", import.meta.url), "utf8"));
  const workspaceId = "00000000-0000-4000-8000-000000000003";
  const prior = globalThis.fetch;
  globalThis.fetch = async () => Response.json({ contract_version: "signal-studies-v1", workspace_id: workspaceId,
    can_run: true, guidedEnabled: true, book_available: true, promotions: [], last_completed: null,
    studies: [study("demo", "running", { step: "plan_ready", book: { revision: 1, motives: [] } })] });
  const element = document.createElement("div");
  document.body.appendChild(element);
  const root = createRoot(element);
  try {
    await act(async () => {
      root.render(<NextIntlClientProvider locale="es-MX" messages={messages} timeZone="UTC">
        <Studies mode={mode} workspaceId={workspaceId} />
      </NextIntlClientProvider>);
    });
    if (mode === "runs") {
      assert.match(element.textContent ?? "", /en pausa/i);
      assert.match(element.textContent ?? "", /para continuar/i);
      return;
    }
    const radio = (label: string) => [...element.querySelectorAll('[role="radio"]')].find(el => el.textContent === label);
    assert.equal(radio("Automático")?.getAttribute("aria-checked"), "true");
    assert.match(element.textContent ?? "", /avanza automáticamente/);
    await act(async () => (radio("Revisar un plan propuesto") as HTMLElement).click());
    assert.match(element.textContent ?? "", /pausa/i);
    assert.doesNotMatch(element.textContent ?? "", /avanza automáticamente/);
  } finally {
    await act(async () => root.unmount());
    element.remove();
    globalThis.fetch = prior;
  }
});
