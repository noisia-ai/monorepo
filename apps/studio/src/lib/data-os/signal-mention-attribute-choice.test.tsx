import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import React, { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";

import { setSignalMentionAttributeParamsV1, signalAttributeFilterShownV1, signalCountryChoiceV1, signalFocusChoiceV1,
  signalMentionCountryChoicesV1, signalMentionCountryGroupsV1 } from "../../components/signal-v2/signal-mention-attribute-choice";
import esMessages from "../../../messages/es-MX.json";
import enMessages from "../../../messages/en-US.json";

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

test("while the page reads a choice, the control keeps the choice and says it is being applied", async () => {
  const shown = signalAttributeFilterShownV1;
  // The page is reading what was just chosen: the control shows it, not what the page was read with.
  assert.deepEqual(shown({ reading: true, picked: { country: "MX" }, country: "", focus: "default" }), { applying: true, country: "MX", focus: "default" });
  assert.deepEqual(shown({ reading: true, picked: { focus: "passing" }, country: "MX", focus: "default" }), { applying: true, country: "MX", focus: "passing" });
  // Choosing "all countries" is a choice too: the empty value is kept, not replaced by the old one.
  assert.deepEqual(shown({ reading: true, picked: { country: "" }, country: "MX", focus: "all" }), { applying: true, country: "", focus: "all" });
  // The page reads for another reason (its dates): nothing was chosen here, nothing is said.
  assert.deepEqual(shown({ reading: true, picked: null, country: "MX", focus: "default" }), { applying: false, country: "MX", focus: "default" });
  // The reading ended, or the page never started it: what the page was read with is the truth.
  assert.deepEqual(shown({ reading: false, picked: { country: "BR" }, country: "MX", focus: "default" }), { applying: false, country: "MX", focus: "default" });

  const source = await readFile(new URL("../../components/signal-v2/SignalMentionAttributeFilters.tsx", import.meta.url), "utf8");
  assert.match(source, /const choose = \(choice: \{ country\?: string; focus\?: string \}\) => \{ setPicked\(choice\); onChange\(choice\); \};/u);
  assert.match(source, /useEffect\(\(\) => \{ if \(!disabled && picked\) setPicked\(null\); \}, \[disabled, picked\]\);/u);
  assert.match(source, /\{shown\.applying \? <small role="status">\{t\("applying"\)\}<\/small> : null\}/u);
  assert.match(esMessages.SignalV2.attributeFilters.applying, /Aplicando el filtro.*cerca de un minuto/u);
  assert.match(enMessages.SignalV2.attributeFilters.applying, /Applying the filter.*about a minute/u);
});

test("the brand's own markets are offered first, and only the ones the map places mentions in", async () => {
  const available = ["US", "MX", "ES", "CO", "BR", ""];
  // In the brand's order, not the map's; a market with no mentions placed is not offered.
  assert.deepEqual(signalMentionCountryGroupsV1(available, "", ["MX", "BR", "CL"]), { brand: ["MX", "BR"], rest: ["US", "ES", "CO", "none"] });
  // The country already chosen stays in its own control, in the group it belongs to.
  assert.deepEqual(signalMentionCountryGroupsV1(["US"], "CL", ["MX", "CL"]), { brand: ["CL"], rest: ["US"] });
  assert.deepEqual(signalMentionCountryGroupsV1(["US"], "AR", ["MX"]), { brand: [], rest: ["US", "AR"] });
  // A brand without markets, or with none placed, has one list as before.
  assert.deepEqual(signalMentionCountryGroupsV1(available, "", []), { brand: [], rest: signalMentionCountryChoicesV1(available, "") });

  const source = await readFile(new URL("../../components/signal-v2/SignalMentionAttributeFilters.tsx", import.meta.url), "utf8");
  assert.match(source, /\{countries\.brand\.length \? <><optgroup label=\{t\("brandMarkets"\)\}>\{countries\.brand\.map\(option\)\}<\/optgroup>/u);
  assert.match(source, /<optgroup label=\{t\("otherCountries"\)\}>\{countries\.rest\.map\(option\)\}<\/optgroup><\/> : countries\.rest\.map\(option\)\}/u);
  const route = await readFile(new URL("../../app/api/data-os/signal/[workspaceId]/mentions/attributes/route.ts", import.meta.url), "utf8");
  // The route asks the database layer and writes no statement of its own: the markets come inside the options, read
  // where the reader's right to the workspace is checked.
  assert.equal(/pool\.query|SELECT /u.test(route), false);
  assert.match(source, /Array\.isArray\(options\?\.brand_countries\) \? options\.brand_countries : \[\]/u);
  assert.equal(typeof esMessages.SignalV2.attributeFilters.brandMarkets, "string");
  assert.equal(typeof enMessages.SignalV2.attributeFilters.otherCountries, "string");
});

test("the line under the filters says what the chosen relevance leaves out, and how to see it", async () => {
  const { signalFocusNoteKeyV1 } = await import("../../components/signal-v2/signal-mention-attribute-choice");
  const ready = { category_focus_asked: true, current: true };
  // A brand never asked says so first; one being brought up to date says that; both whatever was chosen.
  assert.equal(signalFocusNoteKeyV1({ category_focus_asked: false, current: true }, "undetermined"), "focusNotAsked");
  assert.equal(signalFocusNoteKeyV1({ category_focus_asked: true, current: false }, "undetermined"), "behind");
  // «Undetermined» alone shows what names the category and was not judged yet, not every unjudged mention: it says so.
  assert.equal(signalFocusNoteKeyV1(ready, "undetermined"), "focusUndeterminedHelp");
  for (const focus of ["default", "all", "about", "passing", "other_sense"]) assert.equal(signalFocusNoteKeyV1(ready, focus), "focusDefaultHelp");
  for (const messages of [esMessages, enMessages]) {
    const texts = messages.SignalV2.attributeFilters as unknown as Record<string, string> & { focus: Record<string, string> };
    // Each line names the choice that shows everything by the words of that choice, so a person finds it in the list.
    for (const key of ["focusDefaultHelp", "focusUndeterminedHelp", "focusNotAsked"]) assert.ok(texts[key]!.includes(texts.focus.all!), key);
    assert.ok(texts.focusUndeterminedHelp!.includes(texts.focus.undetermined!));
  }
  // By default the comments that do not name the category are left out, and the line no longer says all are shown.
  assert.match(esMessages.SignalV2.attributeFilters.focusDefaultHelp, /comentarios que no la nombran/u);
  assert.doesNotMatch(esMessages.SignalV2.attributeFilters.focusNotAsked, /todas las menciones cuentan como sin determinar y se muestran/u);
  // A brand never asked shows what names the category, and all of it when it has no category terms to name it by:
  // no brand is left with an empty view by default, and the line covers both.
  assert.match(esMessages.SignalV2.attributeFilters.focusNotAsked, /Se muestran las que nombran la categoría; si la marca aún no tiene términos de categoría, se muestran todas/u);
  assert.match(enMessages.SignalV2.attributeFilters.focusNotAsked, /if the brand has no category terms yet, all of them are/u);
  const source = await readFile(new URL("../../components/signal-v2/SignalMentionAttributeFilters.tsx", import.meta.url), "utf8");
  assert.match(source, /t\(signalFocusNoteKeyV1\(options, shown\.focus\)\)/u);
});

test("a list inside a filter pill takes the pill's look instead of the browser's own box", async () => {
  const css = await readFile(new URL("../../app/signal-v2/signal-v2.css", import.meta.url), "utf8");
  const rule = /\.signal-v2-filter select \{([^}]*)\}/u.exec(css)?.[1] ?? "";
  // The pill draws the border and the background; the list shows its text in the pill's type and colour.
  for (const declared of ["border: 0", "background: transparent", "color: inherit", "font: inherit"]) assert.ok(rule.includes(declared), declared);
  // A reader who moves with the keyboard still sees where they are.
  assert.match(css, /\.signal-v2-filter select:focus-visible \{ outline: 2px solid #005bd3; outline-offset: 1px; \}/u);
  // The three lists a client reads are inside such a pill: country and relevance here, content on the topics page.
  const filters = await readFile(new URL("../../components/signal-v2/SignalMentionAttributeFilters.tsx", import.meta.url), "utf8");
  assert.equal((filters.match(/<label className="signal-v2-filter"><span>\{t\("(?:countryLabel|focusLabel)"\)\}<\/span>\s*<select/gu) ?? []).length, 2);
  const topics = await readFile(new URL("../../components/signal-v2/SignalV2WorkspaceTopics.tsx", import.meta.url), "utf8");
  assert.match(topics, /<label className="signal-v2-filter">[\s\S]{0,200}<select/u);
});
