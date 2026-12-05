import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

import { createTranslator } from "next-intl";

import { currentBriefTemplate } from "./brief";
import { parseIntakeProposal } from "./transcript-to-intake";
import { callWords, optionsNotInQuote, unsaidNames } from "./transcript-value";

// An invented call about a bakery chain. Nobody and nothing in it is real.
const call = [
  "Meeting participants: Lucía Ramos, Mateo Gil",
  "00:00 Lucía R.: Hola Mateo, te cuento. La cadena Pan Dorado quiere entender por qué la gente dejó de comprar pan dulce entre semana",
  "00:20 Mateo G.: Y quién lleva el proyecto de su lado",
  "00:24 Lucía R.: lo lleva Sofía, de mercadotecnia, y lo vamos a entregar nosotros a finales de abril",
  "00:40 Mateo G.: Y el entregable cómo lo quieren",
  "00:44 Lucía R.: entrégame un reporte en Word, no más de seis hojas, y todo lo demás en un anexo",
  "01:00 Mateo G.: Qué periodo vemos",
  "01:03 Lucía R.: los últimos doce meses, y sobre todo lo que se dice en redes y en las reseñas de las sucursales"
].join("\n");
const said = callWords(call);
const template = currentBriefTemplate("brand_study")!;

test("a name that is nowhere in the call is found, and one that was said is not", () => {
  // The first word of a sentence has a capital anyway; a name in the middle of it does not need one to be found.
  assert.deepEqual(unsaidNames("Entregar a finales de abril con Sofía.", said), []);
  assert.deepEqual(unsaidNames("Sofía (Horno Azul) entrega a finales de abril.", said), ["Horno", "Azul"]);
  // The word that opens a sentence is never looked at; the ones after it are, one by one. The list of participants counts as said.
  assert.deepEqual(unsaidNames("Lucía Ramos lo entrega. Mateo Gil lo revisa.", said), []);
  assert.deepEqual(unsaidNames("Carla Ruiz lo entrega.", said), ["Ruiz"]);
  // A verb that opens a sentence right before a name is a verb, not part of the name.
  assert.deepEqual(unsaidNames("Analizar Pan Dorado para entender la caída de ventas.", said), []);
  assert.deepEqual(unsaidNames("- Analizar Pan Dorado\n- Revisar con Northwind", said), ["Northwind"]);
  // Singular or plural, with or without its accent, it is the same word; one or two letters are not looked at.
  assert.deepEqual(unsaidNames("Las Sucursales de Pan Dorado en EE. UU., según Sofia.", said), []);
  // A new line starts a sentence, with or without spaces before its first word; so does the mark of a list.
  assert.deepEqual(unsaidNames("Entender las ventas\nEntrega a finales de abril", said), []);
  assert.deepEqual(unsaidNames("Entender las ventas\n   \tEntrega a finales de abril", said), []);
  assert.deepEqual(unsaidNames("• Entrega a finales de abril\n- Entrega con Sofía\n  * Entrega en Word", said), []);
  // A name is still a name at the start of a line, and a dash in the middle of one opens nothing.
  assert.deepEqual(unsaidNames("Entender las ventas\nCarla Ruiz lo entrega.", said), ["Ruiz"]);
  assert.deepEqual(unsaidNames("Entender las ventas\nLucía Ramos lo entrega.", said), []);
  assert.deepEqual(unsaidNames("lo entrega Sofía - Northwind lo revisa", said), ["Northwind"]);
  // English gives a capital to languages, months and days whether or not anybody said them. An invented name stays a name.
  assert.deepEqual(unsaidNames("The report is in Spanish and is due in March, on a Friday.", said), []);
  assert.deepEqual(unsaidNames("The report is in Spanish, for Northwind, and is due in March.", said), ["Northwind"]);
  assert.deepEqual(unsaidNames("Entrega en Marzo, en Español y en Português.", said), []);
  // A name that starts with a number is read whole, on the call and in the value.
  const numbered = callWords("fuimos a 7Eleven y a 100Montaditos, y después a la tienda Eleven de la esquina, 30 minutos");
  assert.deepEqual(unsaidNames("Compran en 7Eleven y en 100Montaditos.", numbered), []);
  assert.deepEqual(unsaidNames("Compran en 7Eleven.", callWords("fuimos a la tienda Eleven de la esquina")), ["7Eleven"]);
  // A number by itself is not a word, and a word with a number in front and no capital is not a name.
  assert.deepEqual(unsaidNames("Entregan en 30 días con 7eleven.", said), []);
  // The item of a list is a name wherever it stands.
  assert.deepEqual(unsaidNames("Trigo", said), []);
  assert.deepEqual(unsaidNames("Trigo", said, { everyWord: true }), ["Trigo"]);
  assert.deepEqual(unsaidNames("Pan Dorado", said, { everyWord: true }), []);
});

test("an option that names a thing is looked for in the passage; one that is a judgement is not", () => {
  const word = "entrégame un reporte en Word, no más de seis hojas, y todo lo demás en un anexo";
  assert.deepEqual(optionsNotInQuote("study_formats", ["pdf"], word), ["pdf"]);
  assert.deepEqual(optionsNotInQuote("study_formats", ["live_presentation", "pdf"], "primero nos lo presentan y después mandan el PDF"), []);
  assert.deepEqual(optionsNotInQuote("study_formats", ["pptx"], "las láminas editables, por favor"), []);
  assert.deepEqual(optionsNotInQuote("period", ["last_12_months"], "los últimos doce meses"), []);
  // People ask for several files: the plural of a format is the format.
  assert.deepEqual(optionsNotInQuote("study_formats", ["pdf"], "Mándanos los PDFs al terminar el estudio"), []);
  assert.deepEqual(optionsNotInQuote("study_formats", ["pptx"], "Please send the PPTs after the study is finished"), []);
  assert.deepEqual(optionsNotInQuote("study_formats", ["live_presentation"], "queremos dos reuniones para verlo con el equipo"), []);
  // A word that only starts like one is another word.
  assert.deepEqual(optionsNotInQuote("study_formats", ["pdf"], "lo subimos al pdfmaker de siempre"), ["pdf"]);
  // "30" is not "3".
  assert.deepEqual(optionsNotInQuote("period", ["last_3_months"], "del 30 de marzo en adelante"), ["last_3_months"]);
  assert.deepEqual(optionsNotInQuote("conversation_places", ["social", "reviews", "forums"], "lo que se dice en redes y en las reseñas"), ["forums"]);
  // No word in a passage settles these: they are for the person to read.
  assert.deepEqual(optionsNotInQuote("study_subject", ["whole_category"], word), []);
  assert.deepEqual(optionsNotInQuote("commercial_terms", ["paid"], word), []);
  assert.deepEqual(optionsNotInQuote("period", ["other"], word), []);
});

test("a value whose passage is in the call is not backed when it adds a name or an option the passage does not have", () => {
  const proposal = parseIntakeProposal({
    brand: [
      { field: "organization_name", text: "Pan Dorado", quote: "La cadena Pan Dorado quiere entender por qué la gente dejó de comprar pan dulce" },
      { field: "brand_name", text: "Horno Azul", quote: "La cadena Pan Dorado quiere entender por qué la gente dejó de comprar pan dulce" },
      { field: "competitors", items: ["Pan Dorado", "La Espiga"], quote: "La cadena Pan Dorado quiere entender por qué la gente dejó de comprar pan dulce" },
      { field: "description", text: "Pan Dorado es una cadena de panaderías con sucursales.", quote: "x" }
    ],
    brief: [
      // The format the call asked for is not among the options, and the agent picked one anyway.
      { field: "study_formats", options: ["pdf"], quote: "entrégame un reporte en Word, no más de seis hojas, y todo lo demás en un anexo" },
      // The dates are real; the company the person is said to work for was never named.
      { field: "owner_delivery_date", text: "Lucía Ramos (Horno Azul) entrega a finales de abril.", quote: "lo vamos a entregar nosotros a finales de abril" },
      // A correct value with a name that was said.
      { field: "result_users", text: "Lo lleva Sofía, de mercadotecnia.", quote: "lo lleva Sofía, de mercadotecnia" },
      { field: "period", options: ["last_12_months"], quote: "los últimos doce meses" },
      { field: "conversation_places", options: ["social", "reviews"], quote: "sobre todo lo que se dice en redes y en las reseñas de las sucursales" },
      { field: "study_subject", options: ["my_brand"], quote: "La cadena Pan Dorado quiere entender por qué la gente dejó de comprar pan dulce" }
    ]
  }, { template, transcript: call });

  assert.deepEqual(proposal.brand.map((item) => [item.field, item.verified, item.unsaid ?? null]), [
    ["organization_name", true, null], ["brand_name", false, ["Horno", "Azul"]], ["competitors", false, ["Espiga"]],
    // The passage is not in the call: that is said first, and nothing else is looked at.
    ["description", false, null]
  ]);
  assert.deepEqual(proposal.brief.map((item) => [item.field, item.verified, item.unsaid ?? item.unquoted ?? null]), [
    ["study_formats", false, ["pdf"]], ["owner_delivery_date", false, ["Horno", "Azul"]],
    ["result_users", true, null], ["period", true, null], ["conversation_places", true, null], ["study_subject", true, null]
  ]);
});

for (const locale of ["es-MX", "en-US"] as const) {
  test(`${locale}: the reason a value cannot be accepted is said with the names or the options`, () => {
    const messages = JSON.parse(readFileSync(path.resolve(import.meta.dirname, `../../../messages/${locale}.json`), "utf8"));
    const t = createTranslator({ locale, messages, namespace: "Engagements.call" });
    assert.ok(t("nameNotSaid", { count: 2, names: "Horno, Azul" }).includes("Horno, Azul"));
    assert.ok(t("optionNotInQuote", { count: 1, options: "PDF" }).includes("PDF"));
    assert.notEqual(t("nameNotSaid", { count: 1, names: "x" }), t("unverified"));
    assert.ok(t("isEndClient").length > 20 && t("isEndClient") !== t("unverified"));
  });
}
