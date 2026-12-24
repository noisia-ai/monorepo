import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { Window } from "happy-dom";
import { NextIntlClientProvider } from "next-intl";

const browser = new Window({ url: "https://studio.example.test/sources" });
Object.assign(globalThis, {
  window: browser,
  self: browser,
  document: browser.document,
  HTMLElement: browser.HTMLElement,
  Element: browser.Element, Node: browser.Node, MutationObserver: browser.MutationObserver,
  getComputedStyle: browser.getComputedStyle.bind(browser), requestAnimationFrame: browser.requestAnimationFrame.bind(browser),
  cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser),
  React,
  IS_REACT_ACT_ENVIRONMENT: true,
});
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
const { AcquisitionPlanManager } = await import("../src/components/admin/AcquisitionPlanManager");
const router = { back() {}, forward() {}, refresh() {}, hmrRefresh() {}, push() {}, replace() {}, prefetch() {} };
const messages = JSON.parse(await readFile(new URL("../messages/es-MX.json", import.meta.url), "utf8"));
const digest = "sha256:" + "a".repeat(64);
const draft = { version: 2, draft_revision: 3, draft_digest: digest };

for (const scenario of ["open", "discard", "retry", "briefError", "briefVersion", "conflict", "reader", "publish"]) {
  test("Búsquedas · " + scenario, async (t) => {
    const sent: Array<Record<string, unknown>> = [];
    let pending = scenario !== "conflict";
    let briefReads = 0;
    const keys: (string | null)[] = [];
    t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit = {}) => {
      if (init.method === "POST") {
        const command = JSON.parse(String(init.body));
        sent.push(command);
        if (command.action === "discard") {
          keys.push(new Headers(init.headers).get("Idempotency-Key"));
          if (scenario === "retry" && keys.length === 1) throw Error("lost response");
          pending = false;
          return Response.json({ status: "discarded" });
        }
        return Response.json({ error: "acquisition_plan_reconcile_rejected", message: "private details" }, { status: 409 });
      }
      if (url.endsWith("/sources")) return Response.json({ sources: [] });
      if (url.includes("/imports")) return Response.json({ imports: [], summary: { slots: [], totals: {} } });
      if (url.endsWith("/brief")) briefReads++;
      if (url.endsWith("/brief") && (scenario === "briefError" || scenario === "briefVersion"))
        return Response.json({error:scenario === "briefVersion" ? "draft_cas_conflict" : "acquisition_brief_unavailable",
          message:"private details"}, {status:409});
      if (url.endsWith("/brief")) return Response.json({
        status: "stale", revision_token: "old", timezone: "UTC", blockers: [],
        values: { objective: "Objetivo guardado", purpose: "", countries: ["MX"], languages: ["es"] },
        knowledge_context: { available: false, source_count: 0, included: false },
        options: { countries: [{ code: "MX" }], languages: [{ key: "es", label: "Español" }], construction_modes: ["exploratory"] },
      });
      return Response.json({ state: "stale", slots: [], reference_candidates: [], draft_plan: pending ? draft : null,
        current_plan: { version: 1 }, readiness: { blockers: [], ready_to_promote: scenario === "publish" } });
    });
    const host = document.body.appendChild(document.createElement("div"));
    const root = createRoot(host);
    const button = (label: string) => Array.from(document.querySelectorAll("button")).find(b => b.textContent?.trim() === label);
    const click = async (label: string) => {
      const target = button(label);
      assert.ok(target, label);
      await act(async () => target.click());
    };
    try {
      await act(async () => root.render(
        <NextIntlClientProvider messages={messages} locale="es-MX" timeZone="UTC">
          <AppRouterContext.Provider value={router}>
            <AcquisitionPlanManager workspaceId="synthetic" timezone="UTC" surface="searches"
              canProcess={scenario !== "reader"}
              searchLinks={{ imports: "/imports", briefs: "/briefs", connectors: false }}/>
          </AppRouterContext.Provider>
        </NextIntlClientProvider>,
      ));
      if (scenario === "open") {
        await click("Editar búsquedas");
        assert.deepEqual(sent, [], "opening a draft must not reconcile it");
        assert.equal(document.querySelector<HTMLInputElement>('[name="objective"]')?.value, "Objetivo guardado");
      } else if (scenario === "briefError" || scenario === "briefVersion") {
        assert.equal(briefReads,1);
        assert.match(host.textContent ?? "", scenario === "briefError" ? /[Rr]evisa el brief/ : /[Aa]ctualiza la página/);
        assert.doesNotMatch(host.textContent ?? "", /private details|draft_cas_conflict|acquisition_brief_unavailable/);
      } else if (scenario === "conflict") {
        await click("Configurar búsquedas");
        assert.equal(sent.length, 1);
        assert.match(host.textContent ?? "", /[Aa]ctualiza la página/);
        assert.doesNotMatch(host.textContent ?? "", /private details/);
      } else if (scenario === "reader") {
        assert.equal(briefReads, 0);
        assert.ok(!button("Publicar") && !button("Descartar"));
      } else if (scenario === "publish") {
        await click("Publicar");
        assert.ok(document.querySelector('[name="evidence"]'));
      } else {
        assert.ok(button("Publicar")?.disabled);
        await click("Descartar");
        assert.equal(sent.length, 0);
        await click("Descartar borrador");
        if (scenario === "retry") {
          await click("Descartar borrador");
          assert.ok(keys[0]);
          assert.deepEqual(keys, [keys[0], keys[0]]);
          assert.deepEqual(sent[1], sent[0]);
        }
        assert.equal(sent.length,scenario === "retry" ? 2 : 1);
        assert.deepEqual(sent.slice(0,1), [{ action: "discard", expected_draft_version: 2, expected_draft_revision: 3, expected_draft_digest: digest }]);
        assert.equal(button("Descartar"), undefined);
      }
    } finally {
      await act(async () => root.unmount());
      host.remove();
    }
  });
}
