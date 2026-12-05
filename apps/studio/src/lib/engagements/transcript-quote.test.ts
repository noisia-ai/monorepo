import assert from "node:assert/strict";
import test from "node:test";

import { QUOTE_SPAN_MAX, quoteChecker } from "./transcript-quote";

// An invented call about a bakery chain, written the way a recorder writes a real one: a time and a name at each
// turn, lines cut anywhere, people cutting each other off and repeating words. Nobody and nothing in it is real.
const small = Array.from({ length: 40 }, (_, index) => [
  `${String(10 + index).padStart(2, "0")}:05 Lucía R.: y en la sucursal ${index + 1} vimos lo mismo con el pan dulce de la tarde`,
  `${String(10 + index).padStart(2, "0")}:40 Mateo G.: sí lo anoto para revisarlo con el equipo de tiendas`
].join("\n")).join("\n");
const call = [
  "Llamada de arranque",
  "Meeting started: Mar 3, 2026, 10:00:00 AM",
  "00:00 Lucía R.: Hola Mateo cómo estás",
  "00:02 Mateo G.: Bien, bien.",
  "00:10 Lucía R.: te cuento que la cadena quiere entender por qué",
  "la gente dejó de comprar pan dulce entre",
  "00:18 Mateo G.: Okay.",
  "00:19 Lucía R.: semana y sólo llega el domingo, eso es lo que",
  "más les preocupa hasta hasta diciembre",
  "00:40 Mateo G.: Y qué mercados les importan",
  "00:44 Lucía R.: Sobre todo Puebla y Querétaro, y después quieren ver",
  "00:51 Mateo G.: No, eso ya lo vimos el año pasado.",
  "00:55 Lucía R.: Monterrey porque ahí abren en marzo",
  "01:10 Mateo G.: Ajá",
  "01:11 Lucía R.: el entregable lo quieren en una presentación corta",
  "01:20 Mateo G.: Perfecto pero cuántas láminas quieren ver ahí",
  "01:26 Lucía R.: máximo diez láminas y el detalle en un anexo",
  "01:40 Lucía R.: y la fecha buena es el quince de abril",
  small,
  "55:00 Lucía R.: y para cerrar, la competencia que más les duele es la panadería de la esquina",
  "55:10 Mateo G.: listo, gracias"
].join("\n");
const backed = quoteChecker(call, 20);

test("a passage copied as it is said is backed, whatever its case, spaces and punctuation", () => {
  assert.equal(backed("la competencia que más les duele es la panadería de la esquina"), true);
  assert.equal(backed("La competencia que más les duele   es la panadería de la esquina."), true);
  // A line cut by the recorder in the middle of a sentence is one sentence.
  assert.equal(backed("la cadena quiere entender por qué la gente dejó de comprar pan dulce"), true);
  // Two turns in a row of the same person, with only the time and the name between them.
  assert.equal(backed("máximo diez láminas y el detalle en un anexo y la fecha buena es el quince de abril"), true);
  // A couple of words can be found in any call.
  assert.equal(backed("pan dulce"), false);
});

test("a sentence that runs across the other person's word of assent is backed", () => {
  assert.equal(backed("la gente dejó de comprar pan dulce entre semana y sólo llega el domingo"), true);
  assert.equal(backed("ahí abren en marzo el entregable lo quieren en una presentación corta"), true);
  // Copied with the interruption in it, it is backed too: that is what the recorder wrote.
  assert.equal(backed("pan dulce entre Okay. semana y sólo llega el domingo"), true);
});

test("a sentence does not run across what the other person said with content of their own", () => {
  // "No, eso ya lo vimos" is an answer, not a word of assent.
  assert.equal(backed("y después quieren ver Monterrey porque ahí abren en marzo"), false);
  // Six words are not an interjection, even if they start with one.
  assert.equal(backed("en una presentación corta máximo diez láminas y el detalle"), false);
});

test("a word said twice in a row counts once, on the call and in the passage", () => {
  assert.equal(backed("eso es lo que más les preocupa hasta diciembre"), true);
  assert.equal(backed("eso es lo que más les preocupa hasta hasta diciembre"), true);
  assert.equal(backed("eso es lo que que más les preocupa hasta diciembre"), true);
});

test("parts joined by an ellipsis are backed when each is in the call, in order and close together", () => {
  assert.equal(backed("Sobre todo Puebla y Querétaro... Monterrey porque ahí abren en marzo"), true);
  assert.equal(backed("Sobre todo Puebla y Querétaro… Monterrey porque ahí abren en marzo"), true);
  assert.equal(backed("la cadena quiere entender por qué [...] sólo llega el domingo ... la fecha buena es el quince de abril"), true);
  // An ellipsis at an end separates nothing.
  assert.equal(backed("...máximo diez láminas y el detalle en un anexo..."), true);
});

test("parts out of order, too short, too far apart or never said are not backed", () => {
  assert.equal(backed("Monterrey porque ahí abren en marzo... Sobre todo Puebla y Querétaro"), false);
  // "el domingo" is on the call, and is too short to back anything by itself.
  assert.equal(backed("la cadena quiere entender por qué... el domingo"), false);
  // The first minute and the last one are both real; together they are a sentence nobody said.
  assert.equal(backed("la cadena quiere entender por qué... la competencia que más les duele es la panadería de la esquina"), false);
  assert.ok(call.indexOf("la competencia que más") - call.indexOf("la cadena quiere") > QUOTE_SPAN_MAX);
  // One real part does not carry an invented one.
  assert.equal(backed("la cadena quiere entender por qué... la gente prefiere el pan de caja del supermercado"), false);
  assert.equal(backed("la cadena quiere abrir cien sucursales en el norte del país"), false);
  // Words of the call put in another order are not what was said.
  assert.equal(backed("pan dulce dejó de comprar la gente entre semana"), false);
});

test("a call written with names and no times is read the same way", () => {
  const plain = [
    "Lucía Ramos: te cuento que la cadena quiere entender por qué la gente dejó de comprar pan dulce entre",
    "Mateo: Sí, claro.",
    "Lucía Ramos: semana y sólo llega el domingo",
    "Entonces: esto no es un turno de nadie, es una frase con dos puntos que dijo ella misma",
    "Mateo: ¿Y el presupuesto?",
    "Lucía Ramos: de eso no hablamos todavía"
  ].join("\n");
  const said = quoteChecker(plain, 20);
  assert.equal(said("la gente dejó de comprar pan dulce entre semana y sólo llega el domingo"), true);
  assert.equal(said("es una frase con dos puntos que dijo ella misma"), true);
  // A question is content: the sentence does not run across it.
  assert.equal(said("que dijo ella misma de eso no hablamos todavía"), false);
});

test("a caption file is read without its cue numbers and its times", () => {
  const captions = "1\n00:00:01.000 --> 00:00:04.000\nla cadena quiere entender por qué la gente\n\n2\n00:00:04.000 --> 00:00:07.500\ndejó de comprar pan dulce entre semana";
  assert.equal(quoteChecker(captions, 20)("por qué la gente dejó de comprar pan dulce"), true);
  // A number said on the call is not a cue number.
  assert.equal(quoteChecker("abrimos\n12\nsucursales nuevas este año en el norte", 20)("abrimos sucursales nuevas este año"), false);
});
