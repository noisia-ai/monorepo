import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import React, { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";

import { setSignalMentionAttributeParamsV1, signalCountryChoiceV1, signalFocusChoiceV1,
  signalMentionCountryChoicesV1 } from "../../components/signal-v2/signal-mention-attribute-choice";

// The components are compiled with the classic JSX runtime under the test loader, so they read React from the global.
Object.assign(globalThis, { React });
const { SignalMentionAttributeFilters } = await import("../../components/signal-v2/SignalMentionAttributeFilters");
const { nativeWorkspaceNavigationQueryV1 } = await import("../../components/signal-v2/SignalV2BrandMonitoring");

test("a page's filters are read back as the choice its controls and its address show", () => {
  assert.equal(signalCountryChoiceV1(undefined), ""); assert.equal(signalCountryChoiceV1({}), "");
  assert.equal(signalCountryChoiceV1({ countries: ["MX"] }), "MX"); assert.equal(signalCountryChoiceV1({ countries: [""] }), "none");
  assert.equal(signalFocusChoiceV1({ category_focus: ["about", "undetermined"] }), "default");
  assert.equal(signalFocusChoiceV1({ category_focus: ["undetermined", "about"] }), "default");
  assert.equal(signalFocusChoiceV1({ category_focus: ["passing"] }), "passing");
  // A page that left nothing out, and a brand that cannot be filtered, read as «everything».
  assert.equal(signalFocusChoiceV1({}), "all"); assert.equal(signalFocusChoiceV1(undefined), "all");
});

test("every other reading of a page carries the same two filters, and a new choice replaces the old one", () => {
  const text = (filters: Parameters<typeof setSignalMentionAttributeParamsV1>[1], choice?: { country?: string; focus?: string }) =>
    setSignalMentionAttributeParamsV1(new URLSearchParams("view=all_conversations"), filters, choice).toString();
  assert.equal(text({ category_focus: ["about", "undetermined"] }), "view=all_conversations", "the default is the absence of both");
  assert.equal(text({ countries: ["MX"], category_focus: ["about", "undetermined"] }), "view=all_conversations&country=MX");
  assert.equal(text({ countries: [""], category_focus: ["passing"] }), "view=all_conversations&country=none&focus=passing");
  assert.equal(text({}), "view=all_conversations&focus=all");
  // The person chooses one thing; the other stays as the page was read.
  assert.equal(text({ countries: ["MX"], category_focus: ["passing"] }, { focus: "default" }), "view=all_conversations&country=MX");
  assert.equal(text({ countries: ["MX"], category_focus: ["about", "undetermined"] }, { country: "" }), "view=all_conversations");
  assert.equal(text({ category_focus: ["about", "undetermined"] }, { country: "CL", focus: "all" }), "view=all_conversations&country=CL&focus=all");
  // A stale value already in the address does not survive.
  assert.equal(setSignalMentionAttributeParamsV1(new URLSearchParams("country=MX&focus=all"), { category_focus: ["about", "undetermined"] }).toString(), "");
});

test("the filters go with the person to the modules that can filter by them", () => {
  const filters = { date_from: "2026-09-01", date_to: "2026-09-30", conversation_segment: "conversation" as const, countries: ["MX"], category_focus: ["passing"] };
  for (const target of ["monitoring", "topics", "mentions"] as const)
    assert.equal(nativeWorkspaceNavigationQueryV1(filters, target).toString(), "date_from=2026-09-01&date_to=2026-09-30&conversation_segment=conversation&country=MX&focus=passing");
  assert.equal(nativeWorkspaceNavigationQueryV1(undefined, "topics").toString(), "");
});

test("the country filter lists the countries of the map, then «no country», and never loses the one chosen", () => {
  assert.deepEqual(signalMentionCountryChoicesV1(["MX", "", "ES"], ""), ["MX", "ES", "none"]);
  assert.deepEqual(signalMentionCountryChoicesV1([], "CL"), ["CL"]);
  assert.deepEqual(signalMentionCountryChoicesV1(["MX"], "none"), ["MX", "none"]);
});

for (const locale of ["es-MX", "en-US"]) test(`${locale}: before its options arrive the control shows what was chosen, or nothing`, async () => {
  const messages = JSON.parse(await readFile(new URL(`../../../messages/${locale}.json`, import.meta.url), "utf8"));
  const html = (country: string, focus: string) => renderToStaticMarkup(createElement(NextIntlClientProvider,
    { locale, messages, timeZone: "UTC" } as React.ComponentProps<typeof NextIntlClientProvider>,
    createElement(SignalMentionAttributeFilters, { workspaceId: "00000000-0000-4000-8000-000000000001", country, focus, onChange: () => undefined })));
  // Nothing chosen and nothing known yet about what is kept for the brand: no control, so a brand without a map never sees one.
  assert.equal(html("", "default"), ""); assert.equal(html("", "all"), "");
  const chosen = html("none", "passing");
  assert.ok(chosen.includes(locale === "es-MX" ? "Sin país" : "No country"));
  assert.ok(chosen.includes(locale === "es-MX" ? "Sólo lo de paso" : "Only in passing"));
  assert.deepEqual(Object.keys(messages.SignalV2.attributeFilters.focus).sort(), ["about", "all", "default", "other_sense", "passing", "undetermined"]);
});
