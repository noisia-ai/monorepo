import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import React, { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { NextIntlClientProvider } from "next-intl";

// The components are compiled with the classic JSX runtime under the test loader, so they read React from the global.
Object.assign(globalThis, { React });
const { RouteLoadingStatus } = await import("../../components/workspace/RouteLoadingStatus");

for (const locale of ["es-MX", "en-US"]) test(`${locale}: loading keeps the bars out of the skeleton`, async () => {
  const messages = JSON.parse(await readFile(new URL(`../../../messages/${locale}.json`, import.meta.url), "utf8"));
  for (const section of ["topics","mentions","study","monitoring",undefined] as const) {
    const html = renderToStaticMarkup(createElement(AppRouterContext.Provider,
      { value: {} as React.ContextType<typeof AppRouterContext> },
      createElement(NextIntlClientProvider,
        { locale, messages, timeZone: "UTC" } as React.ComponentProps<typeof NextIntlClientProvider>,
        createElement(RouteLoadingStatus, { section }))));
    assert.match(html, /role="status"/);
    assert.match(html, /aria-busy="true"/);
    assert.doesNotMatch(html, /<header|<nav|<aside|minuto|minute|Sin datos|No data/i);
    assert.ok(html.includes(section ? messages.App.pending[section] : messages.App.loading));
  }
});
