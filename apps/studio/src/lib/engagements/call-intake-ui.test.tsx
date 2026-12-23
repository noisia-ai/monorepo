import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

import { NextIntlClientProvider } from "next-intl";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { BrandOsForm, IndustryFromCall } from "../../components/brands/BrandOsForm";
import { CallIntake } from "../../components/engagements/CallIntake";
import { emptyFirstEngagement, FIRST_ENGAGEMENT_KINDS } from "./first-engagement";

// The components are compiled with the classic JSX runtime here, which looks for React by name.
Object.assign(globalThis, { React });
const router = { back() {}, forward() {}, prefetch: async () => {}, push() {}, refresh() {}, replace() {} } as never;

for (const locale of ["es-MX", "en-US"] as const) {
  const messages = JSON.parse(readFileSync(path.resolve(import.meta.dirname, `../../../messages/${locale}.json`), "utf8"));
  // A text the screen asks for and the language does not have fails the test instead of showing a key.
  const render = (children: React.ReactNode) => renderToStaticMarkup(
    <NextIntlClientProvider locale={locale} messages={messages} onError={(error) => { throw error; }} timeZone="UTC">
      <AppRouterContext.Provider value={router}>{children}</AppRouterContext.Provider>
    </NextIntlClientProvider>);
  const call = messages.Engagements.call;

  test(`${locale}: the team's creation form opens with the first engagement and a place for the call, and asks for no money by itself`, () => {
    const html = render(<BrandOsForm />);
    assert.ok(html.includes(call.title) && html.includes(call.name) && html.includes(call.file) && html.includes(call.usePasted));
    // The block comes before the brand's own fields, which it fills.
    assert.ok(html.indexOf(call.title) < html.indexOf('name="name"'));
    // The list is portalled on demand. Each allowed value must resolve to its translated label on the trigger.
    for (const kind of FIRST_ENGAGEMENT_KINDS) {
      const selected = render(<CallIntake disabled={false} value={emptyFirstEngagement(kind)}
        onBrandFields={() => []} onBusyChange={() => {}} onChange={() => { throw Error("unexpected change"); }} />);
      const trigger = selected.match(/<button[^>]*role="combobox"[^>]*>.*?<\/button>/u)?.[0];
      assert.ok(trigger?.includes(messages.Briefs.templates[kind].title), kind);
    }
    assert.match(html, /<input(?=[^>]*accept="\.pdf,\.txt,\.md,\.vtt,\.srt,application\/pdf,text\/plain")(?=[^>]*type="file")[^>]*>/u);
    // Until a call is kept there is nothing to price, nothing to ask and nothing proposed.
    for (const absent of [call.acceptAll, call.startOver, call.brand, call.brief]) assert.equal(html.includes(absent), false, absent);
    assert.doesNotMatch(html, /type="checkbox"[^>]*checked/u);
  });

  test(`${locale}: an industry the catalog does not have is shown with the closest one, for the person to confirm`, () => {
    const form = messages.BrandOs.form;
    const hinted = render(<IndustryFromCall closest="Technology" onUse={() => {}} said="Centros de datos" />);
    assert.ok(hinted.includes("Centros de datos") && hinted.includes("Technology"));
    assert.match(hinted, new RegExp(`<button[^>]*type="button"[^>]*>${form.industryUseClosest.replace("{closest}", "Technology")}</button>`, "u"));
    // With nothing close, the person still reads what the call said, and is offered no guess.
    const bare = render(<IndustryFromCall closest={null} onUse={() => {}} said="Freidoras de aire" />);
    assert.ok(bare.includes("Freidoras de aire"));
    assert.equal(bare.includes("<button"), false);
  });

  test(`${locale}: a client creating its own brand is not shown the engagement or the call`, () => {
    const html = render(<BrandOsForm clientContext={{ organizationId: "00000000-0000-4000-8000-000000000001", organizationName: "Casa Ejemplo" }} />);
    for (const absent of [call.title, call.file, call.usePasted]) assert.equal(html.includes(absent), false, absent);
    assert.doesNotMatch(html, /type="file"/u);
  });
}
