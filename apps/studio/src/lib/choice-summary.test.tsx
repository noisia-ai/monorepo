import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { UiSelectMany } from "../components/ui/UiChoice";

Object.assign(globalThis, { React });
test("collapsed selections keep the submitted values and describe all hidden chips", () => {
  const labels = ["Coffee", "Tea", "Milk", "Fruit juice"];
  const html = renderToStaticMarkup(
    <UiSelectMany
      compact
      name="industry_sub"
      values={labels}
      options={labels.map(value => ({ value, label: value }))}
      words={{ remove: label => "Remove " + label, custom: label => label, empty: "Empty" }}
      onChange={() => {}}
    />,
  );
  assert.match(html, />\+3</);
  assert.match(html, /title="Tea, Milk, Fruit juice"/);
  assert.match(html, /name="industry_sub" value="Coffee,Tea,Milk,Fruit juice"/);
  assert.equal((html.match(/class="ui-chip__remove"/g) ?? []).length, 1);
});

import { NextIntlClientProvider } from "next-intl";
import { UiBrandTabs } from "../components/ui/UiProcess";
import { buildAppNavigation } from "./navigation/app-navigation";
import messages from "../../messages/es-MX.json";

test("the team's settings list has one current style link and a compact selector", () => {
  const brand = { slug: "demo", name: "Demo" };
  for (const role of ["analyst", "client_viewer"]) {
    const navigation = buildAppNavigation({ role, brand })!;
    const html = renderToStaticMarkup(
      <NextIntlClientProvider locale="es-MX" timeZone="UTC" messages={messages}>
        <UiBrandTabs navigation={navigation} active="brand-settings" pathname="/brands/demo/settings/studies"
          select={() => {}} />
      </NextIntlClientProvider>
    );
    if (role === "client_viewer") assert.equal(html, "");
    else {
      assert.match(html, /role="combobox"/);
      assert.equal((html.match(/aria-current="page"/g) ?? []).length, 1);
      assert.match(html, /<a [^>]*href="\/brands\/demo\/settings\/studies"[^>]*>Estilo de estudios<\/a>/);
    }
  }
});
