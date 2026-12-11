import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import React, { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";

// The components are compiled with the classic JSX runtime under the test loader, so they read React from the global.
Object.assign(globalThis, { React });
const { RouteLoadingStatus } = await import("../../components/workspace/RouteLoadingStatus");

for (const locale of ["es-MX", "en-US"]) test(`${locale}: the cold route skeleton says it is loading, as a status`, async () => {
  const messages = JSON.parse(await readFile(new URL(`../../../messages/${locale}.json`, import.meta.url), "utf8"));
  const html = renderToStaticMarkup(createElement(NextIntlClientProvider,
    { locale, messages, timeZone: "UTC" } as React.ComponentProps<typeof NextIntlClientProvider>, createElement(RouteLoadingStatus)));
  assert.match(html, /^<p class="app-route-bootstrap__status" role="status">/);
  // A page that passes a minute says so and offers to try again; it is never called empty.
  assert.ok(html.includes(locale === "es-MX" ? "Está tardando más de lo normal." : "This is taking longer than usual."));
  assert.match(html, new RegExp(`<button type="button">${locale === "es-MX" ? "Volver a intentar" : "Try again"}</button>`));
  assert.doesNotMatch(html, /Sin datos|No data/i);
  assert.ok(html.includes(locale === "es-MX" ? "Cargando. Si hay muchos datos puede tardar hasta un minuto." : "Loading. With a lot of data it can take up to a minute."));
});

test("the line is part of the root skeleton and waits before it shows, so a quick page never flashes text", async () => {
  const loading = await readFile(new URL("../../app/loading.tsx", import.meta.url), "utf8");
  assert.match(loading, /<main><span \/><strong \/><i \/><RouteLoadingStatus \/><\/main>/);
  const css = await readFile(new URL("../../app/workspace-shell.css", import.meta.url), "utf8");
  const rule = css.slice(css.indexOf(".app-route-bootstrap__body main .app-route-bootstrap__status {"));
  assert.match(rule.slice(0, rule.indexOf("}")), /background: none;[\s\S]*opacity: 0;[\s\S]*animation: app-route-bootstrap-status 0\.2s ease-out 2s forwards;/);
  assert.match(css, /@keyframes app-route-bootstrap-status \{ to \{ opacity: 1; \} \}/);
  assert.match(css, /\.app-route-bootstrap__status--late \{ margin-top: 4px; animation-delay: 60s; \}/);
});
