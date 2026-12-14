import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PathnameContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import { NextIntlClientProvider } from "next-intl";
import { AppSidebar } from "../../components/workspace/AppSidebar";
import { UiPage } from "../../components/ui/primitives/surfaces";
import { UiBrandSection } from "../../components/ui/UiPageTitle";
import { APP_BRAND_SECTIONS, buildAppNavigation } from "./app-navigation";
import es from "../../../messages/es-MX.json";
import en from "../../../messages/en-US.json";

Object.assign(globalThis, { React });

for (const [locale, messages] of [
  ["en-US", en],
  ["es-MX", es],
] as const) {
  const navigation = buildAppNavigation({ role: "noisia_admin", brand: { slug: "demo", name: "Demo" } })!;
  const items = navigation.brand!.items;
  assert.equal(items.length, APP_BRAND_SECTIONS.length);

  function render(path: string) {
    return renderToStaticMarkup(
      <PathnameContext.Provider value={path}>
        <NextIntlClientProvider locale={locale} messages={messages} timeZone="UTC">
          <AppSidebar navigation={navigation} />
          <UiBrandSection navigation={navigation} pathname={path}>
            <UiPage title="Detail" subtitle="Explanation">
              {null}
            </UiPage>
          </UiBrandSection>
        </NextIntlClientProvider>
      </PathnameContext.Provider>,
    );
  }

  for (const item of items)
    test(locale + " " + item.href + " uses the exact menu label as its heading", () => {
      const html = render(item.href);
      const active = html.match(/<a\b[^>]*aria-current="page"[^>]*>(.*?)<\/a>/su)?.[1];
      assert.ok(active);
      const label = active.replace(/<[^>]*>/gu, "").trim();
      assert.equal(label, renderToStaticMarkup(<>{messages.App.nav.brand[item.key]}</>));
      assert.deepEqual(
        Array.from(html.matchAll(/<h1\b[^>]*>(.*?)<\/h1>/gsu), (m) => m[1]),
        [label],
      );
    });

  test(locale + " a nested brief keeps its own title", () => {
    assert.match(render("/brands/demo/briefs/example"), /<h1[^>]*>Detail<\/h1>/u);
  });
}
