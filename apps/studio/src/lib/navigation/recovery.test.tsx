import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { StudioRecovery } from "../../components/StudioRecovery";

Object.assign(globalThis, { React });
for (const locale of ["es-MX", "en-US"]) {
  test(locale + " denied users can return home or change accounts", () => {
    const html = renderToStaticMarkup(<StudioRecovery locale={locale} state="denied" />);
    assert.match(html, /<img [^>]*alt="Noisia"/);
    assert.match(html, /href="\/"/);
    assert.match(html, /href="\/api\/auth\/logout"/);
    assert.match(html, locale === "es-MX" ? /Cambiar de cuenta/ : /Switch accounts/);
  });
}
