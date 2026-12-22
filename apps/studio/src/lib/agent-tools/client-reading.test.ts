import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import React, { createElement as h } from "react";
import { NextIntlClientProvider } from "next-intl";
import { StudyConversation } from "../../components/StudyConversation";
import { readerProse } from "./conversation-prose";

Object.assign(globalThis, { React });
const ui = () => JSON.parse(readFileSync("messages/en-US.json", "utf8"));

test("a client waiting for the team never receives a continuation or financial detail", async () => {
  const { clientReading } = await import("./client-reading");
  assert.deepEqual(clientReading({ paused: true, continuation: "secret", writing: "private" }), { waiting: true });
  assert.deepEqual(
    clientReading({
      text: "Delivery improved",
      page: 2,
      steps: ["leer"],
      revision: 24,
      prose: "prompt: a secret",
      cards: [],
      link: "link",
    }),
    { text: "Delivery improved", page: 2, steps: [] },
  );
});

test("client projection fails closed for every internal signal in published or brief copy", async () => {
  const { clientReading } = await import("./client-reading");
  for (const token of [
    "sample_size",
    "muestra",
    "embudo",
    "funnel",
    "κ",
    "layer_stability",
    "internal_coverage",
    "cobertura interna",
    "total analizado",
    "processed mentions",
    "cut.answered",
    "cut.mentions",
    "share_of_corpus",
    "discovery",
    "query_bias",
    "checks",
    "prompt",
    "spent_micro_usd",
    "passes",
    "cost",
    "estimate",
    "estimación",
    "estimada",
    "estimaciones",
    "presupuesto",
    "ceiling",
    "límite de gasto",
    "token count",
    "run_ids",
    "cap_micro_usd",
    "budget",
    "tope",
    "run_id",
    "runId",
    "id de corrida",
  ]) {
    assert.equal(clientReading({ text: "Delivery improved · " + token + " 170", steps: [] }), null, token);
  }
  assert.doesNotMatch(readerProse("Private run_id 12", "en-US", "study", "Delivery improved"), /run_id/);
});

test("stories and a shared brief offer the same read-only conversation", async () => {
  const html = renderToStaticMarkup(
    h(NextIntlClientProvider, {
      locale: "en-US",
      messages: ui(),
      timeZone: "UTC",
      children: h(StudyConversation, { team: false, brief: true, ask: async () => null, onResult: async () => {} }),
    }),
  );
  assert.match(html, /Ask about this brief/);
  assert.doesNotMatch(html, /Continue|Attach survey|type="file"/);
});
