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
  assert.equal(items.length, APP_BRAND_SECTIONS.length - 1);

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

for (const [locale, messages] of [["en-US", en], ["es-MX", es]] as const) {
  for (const role of ["client_admin", "client_viewer", "analyst", "noisia_admin"]) {
    test(locale + " sidebar and serialized navigation for " + role, () => {
      const navigation = buildAppNavigation({ role, brand: { slug: "demo", name: "Demo" } })!;
      const html = renderToStaticMarkup(
        <PathnameContext.Provider value="/brands/demo/listening">
          <NextIntlClientProvider locale={locale} messages={messages} timeZone="UTC">
            <AppSidebar navigation={navigation} />
          </NextIntlClientProvider>
        </PathnameContext.Provider>,
      );
      const items = navigation.brand!.items;
      if (role.startsWith("client")) {
        assert.deepEqual(items.map(item => item.key), [...(role==="client_admin"?["briefs"]:[]), "knowledge", "knowledge-topics", "knowledge-mentions", "deliverables"]);
        assert.ok(items.every(item => !item.group));
        assert.doesNotMatch(html + JSON.stringify(navigation), /processing|excluded|\/settings|\/manage|sources|Procesamiento|excluidas/iu);
      } else {
        assert.equal(new Set(items.map(item => item.group ?? item.key)).size, role==="analyst"?5:6);
        assert.match(html, /sources\/searches/u);
        assert.match(html, /listening\/mentions/u);
        assert.doesNotMatch(html, /sources\/processing|settings\/people/u);
      }
      assert.doesNotMatch(html, /studies\/manage/u);
    });
  }
}
