import assert from "node:assert/strict";
import test from "node:test";

import { currentBriefTemplate } from "./brief";
import { END_CLIENT_FIELD, endClientIn, keepsEndClient, namesEndClient } from "./end-client";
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
