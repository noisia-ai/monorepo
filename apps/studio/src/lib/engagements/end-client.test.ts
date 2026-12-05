import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

import { currentBriefTemplate } from "./brief";
import { briefLines, briefToBrandOsRequest, parseBrandOsProposal, selectFromBrandOsProposal } from "./brief-to-brand-os";
import { END_CLIENT_FIELD, endClientIn, endClientOfBrief, keepsEndClient, mentionsEndClient, namesEndClient } from "./end-client";
import { parseIntakeProposal, transcriptToIntakeRequest } from "./transcript-to-intake";

// Three invented calls. No company, brand or person in them is real.
const study = currentBriefTemplate("brand_study")!;
const labels = { field: (key: string) => key, option: (_field: string, option: string) => option };

test("the agent is told that the organization is who hires Noisia, and where the end client is kept", () => {
  const request = transcriptToIntakeRequest({ kindTitle: "Brand study", labels, template: study, transcript: "x" });
  assert.match(request.system, /`organization_name` \(the company that hires Noisia for this work\)/u);
  assert.match(request.system, /never the end client/u);
  assert.match(request.system, /the agency is `organization_name` and its client's brand is `brand_name`/u);
  assert.ok(keepsEndClient(study));
  assert.ok(request.system.includes(`start the brief's \`${END_CLIENT_FIELD}\` with a line that reads "Cliente final (confidencial): "`));
  // A brief with nowhere to keep it is not told to write it anywhere; the rest stands.
  const report = currentBriefTemplate("brand_report")!;
  assert.equal(keepsEndClient(report), false);
  const other = transcriptToIntakeRequest({ kindTitle: "Brand report", labels, template: report, transcript: "x" }).system;
  assert.equal(other.includes("Cliente final (confidencial)"), false);
  assert.match(other, /never the end client/u);
});

test("the end client is read from its line, whatever comes after it", () => {
  assert.equal(endClientIn("Cliente final (confidencial): Horno Azul. No mencionar precios."), "Horno Azul");
  assert.equal(endClientIn("  cliente final ( Confidencial ) : Horno Azul, vía Faro Consultores\nNo mencionar precios."), "Horno Azul");
  assert.equal(endClientIn("End client (confidential): Blue Oven"), "Blue Oven");
  assert.equal(endClientIn("No mencionar precios. El cliente final prefiere no aparecer."), null);
  assert.equal(endClientIn(["pdf"]), null);
  assert.equal(endClientIn(undefined), null);
  assert.equal(namesEndClient("Horno Azul", "Horno Azul S.A. de C.V."), true);
  assert.equal(namesEndClient("Grupo Horno Azul", "Horno Azul"), true);
  assert.equal(namesEndClient("Faro Consultores", "Horno Azul"), false);
  assert.equal(namesEndClient("", "Horno Azul"), false);
});

test("a consultancy asks for a study of a category for its client: the consultancy is the organization", () => {
  const call = [
    "00:00 Irene P.: Te cuento. En Faro Consultores llevamos un diagnóstico para un cliente y queremos sumarle la conversación digital",
    "00:15 Bruno S.: Quién es el cliente final",
    "00:18 Irene P.: el cliente final es Horno Azul, pero eso no puede salir en ningún documento",
    "00:30 Bruno S.: Y qué quieren entender",
    "00:33 Irene P.: qué se dice de las panaderías de barrio en tres ciudades, es la categoría completa, no una marca"
  ].join("\n");
  const careful = parseIntakeProposal({
    brand: [
      { field: "organization_name", text: "Faro Consultores", quote: "En Faro Consultores llevamos un diagnóstico para un cliente" },
      { field: "brand_name", text: "Panaderías de barrio", quote: "qué se dice de las panaderías de barrio en tres ciudades" }
    ],
    brief: [
      { field: "company", text: "Faro Consultores", quote: "En Faro Consultores llevamos un diagnóstico para un cliente" },
      { field: "study_subject", options: ["whole_category"], quote: "es la categoría completa, no una marca" },
      { field: "sensitive_topics", text: "Cliente final (confidencial): Horno Azul. No puede salir en ningún documento.", quote: "el cliente final es Horno Azul, pero eso no puede salir en ningún documento" }
    ]
  }, { template: study, transcript: call });
  assert.deepEqual(careful.brand.map((item) => [item.field, item.verified]), [["organization_name", true], ["brand_name", true]]);
  assert.deepEqual(careful.brief.map((item) => [item.field, item.verified]), [["company", true], ["study_subject", true], ["sensitive_topics", true]]);

  // The same reading with the better known company put where the one that hires goes: its passage is real, and it still cannot be accepted.
  const careless = parseIntakeProposal({
    brand: [{ field: "organization_name", text: "Horno Azul", quote: "el cliente final es Horno Azul, pero eso no puede salir en ningún documento" }],
    brief: [
      { field: "company", text: "Horno Azul", quote: "el cliente final es Horno Azul, pero eso no puede salir en ningún documento" },
      { field: "sensitive_topics", text: "Cliente final (confidencial): Horno Azul.", quote: "el cliente final es Horno Azul, pero eso no puede salir en ningún documento" }
    ]
  }, { template: study, transcript: call });
  assert.deepEqual(careless.brand.map((item) => [item.field, item.verified, item.end_client ?? null]), [["organization_name", false, true]]);
  assert.deepEqual(careless.brief.map((item) => [item.field, item.verified, item.end_client ?? null]),
    [["company", false, true], ["sensitive_topics", true, null]]);
});

test("an agency asks for a study of its client's brand: the agency is the organization and the brand is its client's", () => {
  const call = [
    "00:00 Irene P.: En Agencia Lumbre llevamos la cuenta de Horno Azul y queremos un estudio de su marca de pan dulce, Concha Fina",
    "00:20 Bruno S.: Entonces el estudio es sobre Concha Fina",
    "00:23 Irene P.: sí, sobre Concha Fina frente a sus competidores, y el cliente final es Horno Azul"
  ].join("\n");
  const proposal = parseIntakeProposal({
    brand: [
      { field: "organization_name", text: "Agencia Lumbre", quote: "En Agencia Lumbre llevamos la cuenta de Horno Azul" },
      { field: "brand_name", text: "Concha Fina", quote: "queremos un estudio de su marca de pan dulce, Concha Fina" }
    ],
    brief: [
      { field: "company", text: "Agencia Lumbre", quote: "En Agencia Lumbre llevamos la cuenta de Horno Azul" },
      { field: "brand_subject", text: "Concha Fina", quote: "queremos un estudio de su marca de pan dulce, Concha Fina" },
      { field: "sensitive_topics", text: "Cliente final (confidencial): Horno Azul.", quote: "sobre Concha Fina frente a sus competidores, y el cliente final es Horno Azul" }
    ]
  }, { template: study, transcript: call });
  // The brand of the study belongs to the end client, and that is right: the subject may be anyone's.
  assert.deepEqual(proposal.brand.map((item) => [item.field, item.verified]), [["organization_name", true], ["brand_name", true]]);
  assert.equal(proposal.brief.every((item) => item.verified), true);
});

test("a brand that hires Noisia itself: one owner, no end client, nothing held back", () => {
  const call = "00:00 Irene P.: En Horno Azul queremos entender por qué bajó la venta de Concha Fina, nuestro pan dulce\n00:12 Bruno S.: Perfecto";
  const proposal = parseIntakeProposal({
    brand: [
      { field: "organization_name", text: "Horno Azul", quote: "En Horno Azul queremos entender por qué bajó la venta de Concha Fina" },
      { field: "brand_name", text: "Concha Fina", quote: "por qué bajó la venta de Concha Fina, nuestro pan dulce" }
    ],
    brief: [{ field: "company", text: "Horno Azul", quote: "En Horno Azul queremos entender por qué bajó la venta de Concha Fina" }]
  }, { template: study, transcript: call });
  assert.deepEqual([...proposal.brand, ...proposal.brief].map((item) => [item.field, item.verified, item.end_client ?? null]),
    [["organization_name", true, null], ["brand_name", true, null], ["company", true, null]]);
});

// From here on: the brief is approved and the agent proposes the brand's setup from it.
const categoryBrief = briefLines(study, {
  company: "Faro Consultores",
  brand_subject: "Panaderías de barrio",
  business_question: "¿Qué empuja a la gente a comprar en panaderías de barrio y qué la frena?",
  competitors: "Horno Azul, La Espiga y Trigo Vivo, como jugadores de la categoría",
  sensitive_topics: "Cliente final (confidencial): Horno Azul.\nNo mencionar precios de proveedores."
}, labels);

test("the end client of a brief is found in its lines, and a text that mentions it is told apart from one that does not", () => {
  // A line break inside an answer becomes " / ": the line is found at the start, or after one.
  assert.equal(endClientOfBrief(categoryBrief), "Horno Azul");
  assert.equal(endClientOfBrief(briefLines(study, { sensitive_topics: "No mencionar precios.\nCliente final (confidencial): Horno Azul" }, labels)), "Horno Azul");
  assert.equal(endClientOfBrief(briefLines(study, { sensitive_topics: "No mencionar precios." }, labels)), null);
  assert.equal(mentionsEndClient("Menciones que comparan a Horno Azul con otras panaderías.", "Horno Azul"), true);
  assert.equal(mentionsEndClient("horno  azul", "Horno Azul S.A."), true);
  assert.equal(mentionsEndClient("Un horno de leña pintado de azul", "Horno Azul"), false);
  assert.equal(mentionsEndClient("Pan de barrio", "Horno Azul"), false);
});

test("the agent is told to follow the brief about the end client, and not to make it the category or the brand", () => {
  const request = briefToBrandOsRequest({ brandName: "Panaderías de barrio", kindTitle: "Brand study", lines: categoryBrief });
  assert.match(request.system, /`Cliente final \(confidencial\): Name` or `End client \(confidential\): Name`/u);
  assert.match(request.system, /propose it like the others/u);
  assert.match(request.system, /do not make it the category, and do not treat it as the brand of this setup unless it is the one named after `Brand:`/u);
  // Context is not taken away from the listening: nothing tells the agent to leave the company out.
  assert.doesNotMatch(request.system, /Never write its name/u);
});

test("a study of a category for a confidential end client: what names it can be applied, and is marked", () => {
  const competitors = "Horno Azul, La Espiga y Trigo Vivo, como jugadores de la categoría";
  const question = "¿Qué empuja a la gente a comprar en panaderías de barrio y qué la frena?";
  const proposal = parseBrandOsProposal({
    category: { value: "Panaderías de barrio", source_field: "brand_subject", quote: "Panaderías de barrio" },
    lexicon_terms: [
      { term: "panadería de barrio", source_field: "brand_subject", quote: "Panaderías de barrio" },
      { term: "Horno Azul", source_field: "competitors", quote: competitors },
      { term: "La Espiga", source_field: "competitors", quote: competitors }
    ],
    topics: [
      { key: "price", name: "Precio", definition: "Menciones del precio del pan en panaderías de barrio.", source_field: "business_question", quote: question },
      { key: "leader", name: "El líder", definition: "Menciones que comparan a Horno Azul con las demás panaderías.", source_field: "competitors", quote: competitors }
    ],
    questions: [{
      key: "stance", text: "¿La mención habla a favor o en contra de comprar en panaderías de barrio?", scope: "all", source_field: "business_question", quote: question,
      options: [{ key: "for", definition: "A favor." }, { key: "against", definition: "En contra, o prefiere a Horno Azul." }]
    }]
  }, categoryBrief, { name: "Panaderías de barrio" });

  assert.deepEqual([proposal.category?.verified, proposal.category?.end_client ?? null], [true, null]);
  assert.deepEqual(proposal.lexicon_terms.map((item) => [item.term, item.verified, item.end_client ?? null]),
    [["panadería de barrio", true, null], ["Horno Azul", true, true], ["La Espiga", true, null]]);
  assert.deepEqual(proposal.topics.map((item) => [item.key, item.verified, item.end_client ?? null]), [["price", true, null], ["leader", true, true]]);
  // An option that names it marks the question.
  assert.deepEqual(proposal.questions.map((item) => [item.key, item.verified, item.end_client ?? null]), [["stance", true, true]]);
  // The end client is listened to and analysed like any other player: what the person ticks is applied.
  const accepted = selectFromBrandOsProposal(proposal, { category: true, lexicon_terms: ["Horno Azul", "La Espiga"], topics: ["price", "leader"], questions: ["stance"] });
  assert.deepEqual([accepted.lexicon_terms, accepted.topics.map((topic) => topic.key), accepted.questions.length], [["Horno Azul", "La Espiga"], ["price", "leader"], 1]);

  // A key names it as well as a text does: where a topic has no name yet, its key is what the screen shows.
  const keyed = parseBrandOsProposal({
    lexicon_terms: [],
    topics: [{ key: "horno_azul_vs_others", name: "El líder", definition: "Menciones que comparan al líder con los demás.", source_field: "competitors", quote: competitors }],
    questions: [{
      key: "preference", text: "¿A quién prefiere la mención?", scope: "all", source_field: "competitors", quote: competitors,
      options: [{ key: "horno_azul", definition: "Al líder." }, { key: "others", definition: "A otra panadería." }]
    }]
  }, categoryBrief, { name: "Panaderías de barrio" });
  assert.deepEqual([keyed.topics[0]?.end_client ?? null, keyed.questions[0]?.end_client ?? null], [true, true]);

  // The mark does not make up for a quote that is not in the brief: that one still cannot be applied.
  const unbacked = parseBrandOsProposal({
    lexicon_terms: [{ term: "Horno Azul", source_field: "competitors", quote: "Horno Azul es el líder indiscutible del mercado" }], topics: [], questions: []
  }, categoryBrief, { name: "Panaderías de barrio" });
  assert.deepEqual(unbacked.lexicon_terms.map((item) => [item.verified, item.end_client ?? null]), [[false, true]]);
});

test("an agency's study of its client's brand: the company behind it is marked only when it has another name than the brand", () => {
  const subject = "Concha Fina, el pan dulce de Horno Azul";
  const brief = briefLines(study, { company: "Agencia Lumbre", brand_subject: subject, sensitive_topics: "Cliente final (confidencial): Horno Azul." }, labels);
  const proposal = parseBrandOsProposal({
    lexicon_terms: [
      { term: "Concha Fina", source_field: "brand_subject", quote: subject },
      { term: "Horno Azul", source_field: "brand_subject", quote: subject }
    ], topics: [], questions: []
  }, brief, { name: "Concha Fina" });
  assert.deepEqual(proposal.lexicon_terms.map((item) => [item.term, item.verified, item.end_client ?? null]), [["Concha Fina", true, null], ["Horno Azul", true, true]]);

  // When the brand of the study is named like the company, the end client is the subject: there is nothing to mark.
  const same = parseBrandOsProposal({
    lexicon_terms: [{ term: "Horno Azul", source_field: "brand_subject", quote: subject }], topics: [], questions: []
  }, brief, { name: "Horno Azul" });
  assert.deepEqual(same.lexicon_terms.map((item) => [item.term, item.verified, item.end_client ?? null]), [["Horno Azul", true, null]]);
});

test("a brief with no end client is read as before", () => {
  const brief = briefLines(study, { company: "Horno Azul", brand_subject: "Concha Fina, el pan dulce de Horno Azul", sensitive_topics: "No mencionar precios." }, labels);
  const proposal = parseBrandOsProposal({
    lexicon_terms: [{ term: "Horno Azul", source_field: "company", quote: "Horno Azul" }], topics: [], questions: []
  }, brief, { name: "Concha Fina" });
  assert.deepEqual(proposal.lexicon_terms.map((item) => [item.verified, item.end_client ?? null]), [[true, null]]);
});

for (const locale of ["es-MX", "en-US"] as const) {
  test(`${locale}: both screens have the words for a proposal that names the end client`, () => {
    const messages = JSON.parse(readFileSync(path.resolve(import.meta.dirname, `../../../messages/${locale}.json`), "utf8")).Engagements;
    assert.ok(messages.call.isEndClient.length > 20 && messages.call.isEndClient !== messages.call.unverified);
    // The mark is a notice next to a proposal that can be applied, not a refusal.
    assert.ok(messages.proposal.namesEndClient.length > 20 && !/No se puede|cannot/u.test(messages.proposal.namesEndClient));
  });
}
