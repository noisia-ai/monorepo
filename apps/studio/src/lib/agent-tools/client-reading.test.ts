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
    "prompt:",
    "spent_micro_usd",
    "passes",
    "Noisia cost",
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
    "Noisia budget",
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

test("published prices and public brief links reach the recipient", async () => {
  const {clientReading}=await import("./client-reading");
  for(const text of [
    "El costo percibido del combo de $149 encaja en el presupuesto.",
    "Budget checks and discovery passes cost $12.50. Estimate the price of caps.",
    "Presupuesto de campaña: MXN 50,000. https://example.org/brief?producto=combo",
    "La muestra de producto ganó cobertura en medios.",
    "El consumo de combos de $149 aumentó.",
  ]) assert.deepEqual(clientReading({text,steps:[]}),{text,steps:[]},text);
});

test("metered amounts, prompts and run references are not published prices",async()=>{
  const {clientReading}=await import("./client-reading");
  for(const text of ["USD 0.47 de consumo","tope de 200","tope de USD 200","run_id: test-873","id de corrida abc",
    "Noisia spent $10","consumo de Noisia $1.50","kappa: 0.83","cobertura: 30%","analizadas 270","120 procesadas","system prompt: hola"])
    assert.equal(clientReading({text,steps:[]}),null,text);
});

test("the brief uses a fixed localized answer only for absent fields in this turn",async()=>{
  const {briefReading}=await import("./client-reading");
  for (const [locale,expected] of [["en-US","The shared revision does not include that information."],
    ["es-MX","La revisión compartida no incluye ese dato."]] as const) {
    const missing=JSON.parse(readFileSync("messages/"+locale+".json","utf8")).StudyExample.chat.briefMissing;
    const answers={company:"Public company",decision:"prompt: privado"};
    for(const choice of [undefined,{turn:"old",field:"company"},{turn:"current",field:"toString"}])
      assert.deepEqual(briefReading(answers,"current",choice,missing),{text:expected,steps:[]});
    assert.deepEqual(briefReading(answers,"current",{turn:"current",field:"company"},missing),{text:"Public company",steps:[]});
    assert.equal(briefReading(answers,"current",{turn:"current",field:"decision"},missing),null);
  }
});

for (const text of [
  "I spent $20 on this combo", "The spend 149 pesos was too much", "gasto de 300 al mes",
  "el consumo de 2 litros al día", "Los prompts de ChatGPT fallan",
  "cobertura de 5G", "cobertura 5G en mi zona", "coverage 4G is poor", "42 muestras de agua",
  "5 caps of coffee", "cost 149", "budget 500", "cost 149 · budget 500 · combo familiar",
  "12 muestras analizadas en el laboratorio", "5 samples of coffee", "Prompts for recipes"
]) test("V2 · public corpus wording · "+text,async()=>{
  const {clientReading}=await import("./client-reading");
  assert.deepEqual(clientReading({text,steps:[]}),{text,steps:[]});
});
for (const text of [
  "prompt: instrucciones", "System prompt goes here", "presupuesto de la corrida 220",
  "Noisia usage 20", "spent_micro_usd=2000", "coverage 39%", "muestra = 200",
  "caps: 4", "analizadas: 4", "processed = 90", "cobertura interna 17", "cap de 200",
  "internal sample 42", "Noisia spend $149", "cost_micro_usd: 149"
]) test("V2 · private field · "+text,async()=>{
  const {clientReading}=await import("./client-reading");
  assert.equal(clientReading({text,steps:[]}),null);
});

for(const text of [
  "Coverage: 4G only", "cobertura de 80% en mi colonia", "tope de 500 pesos",
  "cap 5 stars", "embudo 5 pasos", "funnel 4 steps", "ceiling 3 metres", "kappa 3 en la etiqueta",
  "My list\n5 caps\n1 jacket", "En el museo\nID\nMuseo de historia"
])test("V3 · a public quote stays intact · "+text.replaceAll("\n","/"),async()=>{
  const {clientReading}=await import("./client-reading");
  assert.deepEqual(clientReading({text,steps:[]}),{text,steps:[]});
});
for (const text of ["Coverage: 42%", "cobertura de 80% · marca", "cost_micro_usd=91",
  "internal cap 8 for a run","tope de Noisia 500 pesos","funnel interno 5 pasos","run_id:privado"])
  test("V3 · protect complete fields and qualified usage · "+text,async()=>{
    const {publishedCopy}=await import("./client-reading");
    assert.equal(publishedCopy(text),false,text);
  });

for(const text of [
  "tope automático de USD 15", "tope 15 USD", "tope de 15 USD", "tope 10 MXN",
  "tope automatico de 15", "ingesta automática · tope de 15.25 USD · diario",
  "muestra de 300 menciones", "Usamos una muestra de 300 publicaciones.", "muestra de 300 comentarios",
  "Se analizaron 300 de 5000", "Se procesaron 300 de 5000", "Se clasificaron 300 de 5000",
  "sample of 300 mentions", "A sample of 300 posts."
])test("902 · no operational limits, sample counts or processed totals · "+text,async()=>{
  const {clientReading,briefReading}=await import("./client-reading");
  assert.equal(clientReading({text,steps:[]}),null);
  assert.equal(briefReading({decision:text},"turn",{turn:"turn",field:"decision"},"missing"),null);
});
