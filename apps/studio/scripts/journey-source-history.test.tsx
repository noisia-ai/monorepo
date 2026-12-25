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
  React,
  IS_REACT_ACT_ENVIRONMENT: true,
});
const { SourceDiscovery } = await import("../src/components/admin/SourceDiscovery");
for (const locale of ["en-US", "es-MX"])
  test("Sources shows dated changes and restores the selected version · " + locale, async (t) => {
    const messages = JSON.parse(await readFile(new URL("../messages/" + locale + ".json", import.meta.url), "utf8"));
    const changedAt = "2026-12-18T04:15:00Z";
    const zone = "America/Mexico_City";
    const view = {
      revision: "approved",
      windows: [{ from: "2026-11-10", until: "2026-12-10" }],
      review: [],
      daily: [],
      captures: [{network:"tiktok",term:"Alba",from:"2026-11-10",until:"2026-12-10",
        requested:11,received:103,fresh:82,duplicates:21,language:"es",matches:73}],
      runs: [],
      continueGrant: null,
      channels: [
        {
          network: "tiktok",
          recipe: "Synthetic",
          connected: true,
          pending: [],
          versions: [
            { terms: ["Nube"], reason: "brief" },
            { terms: ["Nube", "#alba"], reason: "cooccurrence 8/1", added: ["#alba"], changedAt },
          ],
        },
      ],
    };
    const sent: unknown[] = [];
    t.mock.method(globalThis, "fetch", async (_url: unknown, init: RequestInit) => {
      if (init.method === "POST") sent.push(JSON.parse(String(init.body)));
      return Response.json(view);
    });
    const host = document.createElement("div");
    const root = createRoot(host);
    try {
      await act(async () =>
        root.render(
          <NextIntlClientProvider messages={messages} locale={locale} timeZone={zone}>
            <SourceDiscovery workspace="synthetic" timezone={zone} />
          </NextIntlClientProvider>,
        ),
      );
      const text = host.textContent ?? "";
      assert.ok(text.includes("Nube · #alba"));
      assert.ok(text.includes("8/1"));
      assert.ok(text.includes(locale==="es-MX"
        ? "11 solicitudes · 103 recibidos · 82 nuevos · 21 duplicados · 73 en español"
        : "11 requests · 103 received · 82 new · 21 duplicates · 73 in Spanish"));
      assert.doesNotMatch(text,/USD|\$/);
      assert.ok(text.includes(locale === "es-MX" ? "Se agregó #alba" : "Added #alba"));
      assert.ok(
        text.includes(
          new Intl.DateTimeFormat(locale, { timeZone: zone, dateStyle: "medium", timeStyle: "short" }).format(
            new Date(changedAt),
          ),
        ),
      );
      assert.doesNotMatch(text, /\$|USD/i);
      const restore = Array.from(host.querySelectorAll("button")).find(
        (b) => b.textContent === messages.SourceDiscovery.restore,
      );
      assert.ok(restore);
      await act(async () => restore.click());
      assert.deepEqual(sent, [{ revision: "approved", action: "revert", network: "tiktok", version: 2, target: 1 }]);
    } finally {
      await act(async () => root.unmount());
    }
  });

for (const locale of ["es-MX","en-US"]) {
  test("Sources distinguishes a blocking draft from a preserved edit in "+locale,async()=>{
    const copy=JSON.parse(await readFile(new URL(`../messages/${locale}.json`,import.meta.url),"utf8")).SourceDiscovery;
    assert.match(copy.draftBlocked,locale==="es-MX"?/publica.*descarta/i:/publish.*discard/i);
    assert.match(copy.draftPreserved,locale==="es-MX"?/sin publicar/i:/unpublished/i);
  });
}

for (const locale of ["en-US", "es-MX"]) {
  test("Sources explains every requested network, including zero mentions · " + locale, async t => {
    const messages = JSON.parse(await readFile(new URL("../messages/" + locale + ".json", import.meta.url), "utf8"));
    const channels = Object.entries({
      tiktok: "recover", instagram: "empty", maps: "failed", x: "received",
      facebook: "partial", news: "backup", youtube: "retry",
    }).map(([network, progress]) => ({
      network, progress, incomplete:progress==="partial"?{from:"2025-03-02",until:"2025-03-09"}:null, recipe: "private-provider", connected: true, pending: [],
      versions: [{ terms: ["Synthetic"], reason: "brief" }],
    }));
    const view = { channels, windows: [{ from: "2026-11-10", until: "2026-12-10" }],
      runs: [], daily: [{ network: "x", count: 12, day: "2026-11-21" }], review: [], continueGrant: null };
    t.mock.method(globalThis, "fetch", async () => Response.json(view));
    const host = document.createElement("div");
    const root = createRoot(host);
    try {
      await act(async () => root.render(
        <NextIntlClientProvider messages={messages} locale={locale} timeZone="UTC">
          <SourceDiscovery workspace="synthetic" timezone="UTC" />
        </NextIntlClientProvider>
      ));
      const text = host.textContent ?? "";
      assert.match(text, locale === "es-MX" ? /12 menciones/ : /12 new mentions/);
      assert.doesNotMatch(text, /private-provider|USD|\$|micro_usd|runId/iu);
      for (const c of channels) assert.ok(text.includes(messages.SourceDiscovery.progress[c.progress]), c.network);
      assert.match(text,/2025/,"the incomplete interval must be visible even for daily work");
    } finally {
      await act(async () => root.unmount());
    }
  });
}
