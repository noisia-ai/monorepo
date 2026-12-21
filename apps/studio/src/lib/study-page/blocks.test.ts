import assert from "node:assert/strict";
import test from "node:test";
import React, { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { UiStudySlide } from "../../components/ui/UiStudySlide";
import { assertClientSafe } from "../study-spec/privacy";
import { components } from "../study-spec/components";
import { libraryPage } from "./samples";
import { chartPoster } from "./poster";
import en from "../../../messages/en-US.json";
import es from "../../../messages/es-MX.json";
Object.assign(globalThis,{React});

test("the browser receives a resolved library without private evidence", () => {
  assertClientSafe(JSON.parse(JSON.stringify(libraryPage)));
  assert.deepEqual(libraryPage.slides.map(s => s.blocks[0]!.component), Object.keys(components));
});
for (const mode of ["present","read","print"] as const) for (const locale of ["en-US","es-MX"] as const) {
  test(mode+" · "+locale+" · every study component", () => {
    for (const [index,slide] of libraryPage.slides.entries()) {
      const provider = {
        messages:locale === "es-MX" ? es : en, locale, timeZone:"UTC",
        children: createElement(UiStudySlide,{slide,index,total:libraryPage.slides.length,mode,theme:libraryPage.theme,
          poster:mode === "print" ? chartPoster : undefined}),
      };
      const html = renderToStaticMarkup(createElement(NextIntlClientProvider, provider));
      assertClientSafe(html);
      assert.ok(html.includes('data-component="'+slide.blocks[0]!.component+'"'));
      assert.doesNotMatch(html,/StudyPage\.|UiSystem\.|<script/i);
      if (slide.blocks[0]!.component === "free" && mode !== "print") {
        assert.match(html,/sandbox=""/);
        assert.ok(html.includes(locale === "es-MX" ? "Nota del estudio" : "Study note"));
      }
      if (mode === "print" && components[slide.blocks[0]!.component].preset) assert.match(html,/<svg /);
    }
  });
}
