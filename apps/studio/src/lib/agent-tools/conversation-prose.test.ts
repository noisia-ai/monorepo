import test from "node:test";
import assert from "node:assert/strict";
import {teamProse,readerProse,visibleProse} from "./conversation-prose";

test("no unverified amount, quote or claim ever reaches a reader",()=>{
  for(const line of ["El 95% lo pidió","Dos de cada tres.","La mitad.","«una cita inventada»","There were ８ cases.",
    "Here is the published finding. Ratings rose","Here is the published finding.\n\"More\"","La mayoría discrepa.","κ=1"]){
    assert.equal(readerProse(line,"es-MX","study"),"Te muestro el hallazgo publicado.");
    assert.equal(readerProse(line,"en-US","questions"),"Here is the result for your selected filters.");
  }
  const line="Encontré el apartado que responde a tu pregunta. ¿Quieres que revisemos otro apartado?";
  assert.equal(readerProse(line,"en-US","study"),line);
});
test("keep ordinary prose and drop billing, controls and structured output",()=>{
  for(const line of ["USD 30","＄30","5 dólares","{\"name\":\"estudio__publicar\"}","an\u0000swer","https://example.test/details"])
    assert.equal(teamProse(line),undefined);
  assert.equal(teamProse(" ¿Qué mercado te interesa? "),"¿Qué mercado te interesa?");
});

test("only whole published statements can be selected for an answer",()=>{
  const excerpt="A verified statement · Delivery dates matter to people collecting their orders.";
  const line=excerpt.split(" · ")[1]!;
  assert.equal(readerProse(line,"en-US","study",excerpt),line);
  for(const claim of [line.slice(0,25),line+" Everyone agreed.",line+" 8%"])assert.notEqual(readerProse(claim,"en-US","study",excerpt),claim);
});

test("filtering unsafe answers respects both application and question locales",()=>{
  for(const locale of ["es","es-MX"])
    assert.equal(readerProse("Sin verificar: 97%",locale,"questions"),"Aquí tienes el resultado con los filtros que elegiste.");
  for(const locale of ["en","en-US"])
    assert.equal(readerProse("Unverified 97%",locale,"questions"),"Here is the result for your selected filters.");
});

test("never display an amount paraphrased in a provider reply",()=>{
  for(const t of ["The estimate is 0.03 dollars","La estimación es de 0.0312","cuesta 0.03","Gasto estimado 0,03", "The price is 0.03", "The estimate is 0.03"])
    assert.equal(teamProse(t),undefined);
  assert.equal(teamProse("El promedio es 0.03."),"El promedio es 0.03.");
});

test("price, cost and budget stay ordinary topics without an amount",()=>{
  for(const line of ["El precio es el principal freno.","Las menciones sobre precio subieron 20 % en marzo.",
    "El costo de la vida aparece en 3 de cada 10 menciones.","Price is the main barrier for families.",
    "¿Quieres comparar el presupuesto familiar con la conversación de la competencia?","La tarifa del servicio genera quejas."])
    assert.equal(teamProse(line),line);
  for(const line of ["El tope es 0.30","Monto: 0,25","spend 1.20","0.0312 de costo","Presupuesto restante 2.5"])
    assert.equal(teamProse(line),undefined);
});

test("a full account of a turn is shown; only a runaway reply is cut by length", async () => {
  const { TEAM_PROSE_MAX } = await import("./conversation-prose");
  const sentence = "I wrote the decision and the scope from your notes. ";
  // The closings that were dropped measured 2,457 and 2,481 characters.
  const closing = sentence.repeat(49).trim();
  assert.ok(closing.length > 2400 && closing.length < 2600);
  assert.equal(teamProse(closing), closing);
  const filler = (length: number) => "So it goes. ".repeat(600).slice(0, length - 1) + ".";
  assert.equal(teamProse(filler(TEAM_PROSE_MAX)), filler(TEAM_PROSE_MAX));
  assert.equal(teamProse(filler(TEAM_PROSE_MAX + 1)), undefined);
  // Length is the only rule that moved: a long reply with a link or an amount is still dropped whole.
  assert.equal(teamProse(closing + " See https://example.test/page"), undefined);
  assert.equal(teamProse(closing + " The estimate is 2.25."), undefined);
});

test("shared study display rules keep subject vocabulary but reject identifiable operations",()=>{
  for(const line of ["cost","costo","presupuesto","budget","tope","cap","estimado","procesado","processed","precio",
    "Internal budget","Tope operativo","Cobertura","Muestra","Precio 2x1","Cost of 2x1"])
    assert.equal(teamProse(line),line);
  for(const line of ["USD 0.40","Opus","sample of 500","28,000 processed","run id","tope 0.30","cap 10.25","cost 12.50",
    "tamaño de muestra","cobertura interna","κ","model_id","@handle","https://example.invalid","API key","tokens",
    "６ MXN","micro_usd","Anthropic","7f4d3037-fd33-447a-93d7-ddf8010414ae"])
    assert.equal(visibleProse(line),false,line);
});

test("team chat keeps handles, providers, comparisons and ordinary id references",()=>{
  for(const text of ["Encontré la cuenta @cuenta_ficticia en Instagram y TikTok.",
    "Propongo conectar SentiOne para la escucha.","El viaje (voyage) de la marca",
    "Los menores de 18 años (<18) quedan fuera.","Revisa el id de la consulta"])
    assert.equal(teamProse(text),text);
});
