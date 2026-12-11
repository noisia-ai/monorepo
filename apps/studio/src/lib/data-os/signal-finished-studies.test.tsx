import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import React, { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";

// The components are compiled with the classic JSX runtime under the test loader, so they read React from the global.
Object.assign(globalThis, { React });
const { SignalFinishedStudies, signalFinishedStudiesV1, signalStudyMotiveLeanV1 } = await import("../../components/signal-v2/SignalFinishedStudies");

test("only finished studies are offered to a reader of the deliverables, in the order they came", () => {
  const studies = [{ id: "c", status: "running" }, { id: "b", status: "completed" }, { id: "x", status: "failed" },
    { id: "q", status: "queued" }, { id: "a", status: "completed" }, { id: "z", status: "canceled" }];
  assert.deepEqual(signalFinishedStudiesV1(studies).map(study => study.id), ["b", "a"]);
  assert.deepEqual(signalFinishedStudiesV1([]), []);
});

test("a motive leans to the signal the study counted more of, and to neither on a tie or without signal", () => {
  assert.equal(signalStudyMotiveLeanV1({ mentions_with_trigger_signal: 3, mentions_with_barrier_signal: 1 }), "trigger");
  assert.equal(signalStudyMotiveLeanV1({ mentions_with_trigger_signal: 1, mentions_with_barrier_signal: 3 }), "barrier");
  assert.equal(signalStudyMotiveLeanV1({ mentions_with_trigger_signal: 2, mentions_with_barrier_signal: 2 }), null);
  assert.equal(signalStudyMotiveLeanV1({ mentions_with_trigger_signal: 0, mentions_with_barrier_signal: 0 }), null);
});

for (const locale of ["es-MX", "en-US"]) test(`${locale}: before the studies arrive the section says it is loading`, async () => {
  const messages = JSON.parse(await readFile(new URL(`../../../messages/${locale}.json`, import.meta.url), "utf8"));
  const html = renderToStaticMarkup(createElement(NextIntlClientProvider,
    { locale, messages, timeZone: "UTC" } as React.ComponentProps<typeof NextIntlClientProvider>,
    createElement(SignalFinishedStudies, { workspaceId: "00000000-0000-4000-8000-000000000001" })));
  assert.match(html, /aria-busy="true"/);
  assert.ok(html.includes(locale === "es-MX" ? "Cargando los estudios" : "Loading the studies"));
});

test("the section shows what a study found and none of the counts of the cut it was read from", async () => {
  const source = await readFile(new URL("../../components/signal-v2/SignalFinishedStudies.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(source, /kappa|corpus_mentions|share_of_directed|about_the_subject|with_a_motive|cap_micro_usd|spent_micro_usd/);
  // A quote is read as a person reads it: the entities a provider left in the post become their characters.
  assert.match(source, /\{signalDisplayTextV1\(item\.quote\)\}/);
  assert.doesNotMatch(source, /\{item\.quote\} </);
  for (const locale of ["es-MX", "en-US"]) {
    const messages = JSON.parse(await readFile(new URL(`../../../messages/${locale}.json`, import.meta.url), "utf8"));
    assert.deepEqual(Object.keys(messages.SignalV2.finishedStudies).sort(),
      ["directional", "empty", "help", "lean", "loading", "loadingStudy", "title", "unavailable"]);
    assert.deepEqual(Object.keys(messages.SignalV2.finishedStudies.lean).sort(), ["barrier", "trigger"]);
  }
});
